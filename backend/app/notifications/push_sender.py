"""Sends one Web Push message to one browser, signed with the server's VAPID key."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from enum import Enum
from typing import Protocol
from urllib.parse import urlparse

from pywebpush import WebPushException, webpush

logger = logging.getLogger("vendraloop.push")

# Push services run by the browser makers. The endpoint comes from the owner's
# browser, so only these hosts are contacted: the server never posts to an
# address a user typed in (no requests into private networks).
ALLOWED_PUSH_HOSTS: tuple[str, ...] = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "push.services.mozilla.com",
    "web.push.apple.com",
)
ALLOWED_PUSH_HOST_SUFFIXES: tuple[str, ...] = (
    ".push.apple.com",
    ".notify.windows.com",
)

# How long (seconds) a push service keeps trying to reach a phone that is off: 12 hours.
PUSH_TIME_TO_LIVE_SECONDS = 12 * 60 * 60
# Push service replies meaning "this subscription is gone for good".
GONE_STATUS_CODES = frozenset({404, 410})
# Replies worth trying again later.
TOO_MANY_REQUESTS_STATUS = 429
SERVER_ERROR_MIN_STATUS = 500


def is_allowed_push_endpoint(endpoint: str) -> bool:
    """Return True only for an https address on a known browser push service."""
    try:
        parsed = urlparse(endpoint)
    except ValueError:
        return False
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host:
        return False
    return host in ALLOWED_PUSH_HOSTS or host.endswith(ALLOWED_PUSH_HOST_SUFFIXES)


@dataclass(frozen=True)
class PushSubscription:
    """One saved browser (row of `push_subscriptions`)."""

    id: str
    endpoint: str
    p256dh: str
    auth: str


@dataclass(frozen=True)
class PushMessage:
    """What the phone shows. `url` is a page inside the app, opened on tap."""

    notification_id: str
    title: str
    body: str
    url: str
    severity: str

    def to_json(self) -> str:
        """Encode for the service worker (apps/web/public/sw.js reads these keys)."""
        return json.dumps(
            {
                "id": self.notification_id,
                "title": self.title,
                "body": self.body,
                "url": self.url,
                "severity": self.severity,
            }
        )


class SendResult(str, Enum):
    """Outcome of sending to one browser."""

    SENT = "sent"
    GONE = "gone"  # unsubscribed or expired: delete the subscription
    RETRY = "retry"  # push service busy or unreachable: try later
    REJECTED = "rejected"  # refused for good (bad keys, blocked host)


class PushSender(Protocol):
    """Anything that can deliver a message to one subscription."""

    async def send(self, subscription: PushSubscription, message: PushMessage) -> SendResult: ...


class WebPushSender:
    """Real sender using `pywebpush` (runs in a worker thread; the library is blocking)."""

    def __init__(self, *, vapid_private_key: str, vapid_subject: str) -> None:
        self._private_key = vapid_private_key
        self._subject = vapid_subject

    async def send(self, subscription: PushSubscription, message: PushMessage) -> SendResult:
        """Send `message` to `subscription` and classify the push service's answer."""
        if not is_allowed_push_endpoint(subscription.endpoint):
            return SendResult.REJECTED
        return await asyncio.to_thread(self._send_blocking, subscription, message)

    def _send_blocking(self, subscription: PushSubscription, message: PushMessage) -> SendResult:
        """Blocking send; never raises, never logs the endpoint or keys."""
        try:
            webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                },
                data=message.to_json(),
                vapid_private_key=self._private_key,
                vapid_claims={"sub": self._subject},
                ttl=PUSH_TIME_TO_LIVE_SECONDS,
                headers={"Urgency": "high" if message.severity == "critical" else "normal"},
                timeout=10,
            )
            return SendResult.SENT
        except WebPushException as exc:
            status_code = exc.response.status_code if exc.response is not None else None
            return classify_push_status(status_code)
        except Exception as exc:  # noqa: BLE001 - network or key errors; reported without details
            logger.warning(
                "push_send_failed",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return SendResult.RETRY


def classify_push_status(status_code: int | None) -> SendResult:
    """Turn a push service error status into what to do next."""
    if status_code is None:
        return SendResult.RETRY
    if status_code in GONE_STATUS_CODES:
        return SendResult.GONE
    if status_code == TOO_MANY_REQUESTS_STATUS or status_code >= SERVER_ERROR_MIN_STATUS:
        return SendResult.RETRY
    return SendResult.REJECTED
