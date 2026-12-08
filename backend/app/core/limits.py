"""Request size and rate limits that protect the single small API server.

Both limits run before routing, so an oversized or too-frequent request is
refused before any parsing, model work or database call.
"""

from __future__ import annotations

import json
import time
from collections import deque
from typing import Awaitable, Callable, MutableMapping

Scope = MutableMapping[str, object]
Message = MutableMapping[str, object]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

# Largest accepted request body, in bytes. An audit file may hold 500,000
# characters, and JSON escaping can roughly double that.
MAX_BODY_BYTES: int = 2 * 1024 * 1024

# Requests one client may send to the heavier POST endpoints per window.
# A 20-machine Fleet page sends about 20 forecast calls per load, so this
# allows roughly 15 page loads a minute before slowing a client down.
RATE_LIMIT_REQUESTS: int = 300
RATE_LIMIT_WINDOW_SECONDS: float = 60.0

# Endpoints that run model, routing or parsing work and accept guest calls.
RATE_LIMITED_PATH_SUFFIXES: tuple[str, ...] = (
    "/decision/recommend",
    "/ops/routes/plan",
    "/ops/ingest/dex",
    "/ops/approvals/evaluate",
)

# Forget clients that have been quiet this long, so memory stays small.
_IDLE_CLIENT_SECONDS: float = 10 * 60.0


async def _send_error(send: Send, status: int, code: str, message: str, message_ms: str) -> None:
    """Send the app's standard bilingual error envelope from middleware."""
    body = json.dumps(
        {"error": {"code": code, "message": message, "message_ms": message_ms, "request_id": "unknown", "details": []}}
    ).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})


def _header(scope: Scope, name: bytes) -> str | None:
    """Return one request header value (lower-case name), or None."""
    headers = scope.get("headers")
    if not isinstance(headers, list):
        return None
    for key, value in headers:
        if key == name:
            return value.decode("latin-1")
    return None


class BodySizeLimitMiddleware:
    """Refuse request bodies larger than `max_bytes` with 413, even when streamed."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        declared = _header(scope, b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > self.max_bytes:
            await _too_large(send)
            return

        received = 0
        refused = False

        async def limited_receive() -> Message:
            nonlocal received, refused
            if refused:
                return {"type": "http.disconnect"}
            message = await receive()
            if message.get("type") == "http.request":
                chunk = message.get("body", b"")
                received += len(chunk) if isinstance(chunk, (bytes, bytearray)) else 0
                if received > self.max_bytes:
                    # Answer 413 now and tell the app the client left, so it stops reading.
                    refused = True
                    await _too_large(send)
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            if refused:
                return  # the 413 reply has already been sent
            await send(message)

        await self.app(scope, limited_receive, guarded_send)


async def _too_large(send: Send) -> None:
    """Send the 413 'file or request too large' envelope."""
    await _send_error(
        send,
        413,
        "REQUEST_TOO_LARGE",
        "This request is too large. Try a smaller file.",
        "Permintaan ini terlalu besar. Cuba fail yang lebih kecil.",
    )


def client_key(scope: Scope) -> str:
    """Identify the caller: the first X-Forwarded-For address set by the host, else the socket peer."""
    forwarded = _header(scope, b"x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    client = scope.get("client")
    if isinstance(client, (tuple, list)) and client:
        return str(client[0])
    return "unknown"


class RateLimitMiddleware:
    """Sliding-window limit per client on the heavier POST endpoints (429 when exceeded).

    In-memory and per process, which matches the single Render instance. It slows
    floods from one address; it is not a substitute for a platform firewall.
    """

    def __init__(
        self,
        app: ASGIApp,
        max_requests: int = RATE_LIMIT_REQUESTS,
        window_seconds: float = RATE_LIMIT_WINDOW_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.app = app
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.clock = clock
        self._hits: dict[str, deque[float]] = {}
        self._last_sweep = clock()

    def _is_limited(self, scope: Scope) -> bool:
        """True for POSTs to the rate-limited endpoints."""
        path = scope.get("path")
        return (
            scope.get("method") == "POST"
            and isinstance(path, str)
            and path.endswith(RATE_LIMITED_PATH_SUFFIXES)
        )

    def _sweep(self, now: float) -> None:
        """Drop clients with no recent requests."""
        if now - self._last_sweep < _IDLE_CLIENT_SECONDS:
            return
        self._last_sweep = now
        stale = [key for key, hits in self._hits.items() if not hits or now - hits[-1] > _IDLE_CLIENT_SECONDS]
        for key in stale:
            del self._hits[key]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope.get("type") != "http" or not self._is_limited(scope):
            await self.app(scope, receive, send)
            return

        now = self.clock()
        self._sweep(now)
        hits = self._hits.setdefault(client_key(scope), deque())
        while hits and now - hits[0] >= self.window_seconds:
            hits.popleft()
        if len(hits) >= self.max_requests:
            await _send_error(
                send,
                429,
                "TOO_MANY_REQUESTS",
                "Too many requests. Please wait a minute and try again.",
                "Terlalu banyak permintaan. Sila tunggu seminit dan cuba lagi.",
            )
            return
        hits.append(now)
        await self.app(scope, receive, send)
