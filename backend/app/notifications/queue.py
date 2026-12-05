"""Reads due phone alerts and saved browsers from Supabase, and records results.

All calls use the server-only service-role key. The queue logic itself lives in
the database (`claim_push_notifications` / `finish_push_notification` in
supabase/migrations/202612050006_notifications.sql).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal, Protocol

import httpx

from app.core.config import Settings
from app.notifications.push_sender import PushSubscription

SUPABASE_TIMEOUT_SECONDS = 10.0

PushOutcome = Literal["sent", "skipped", "failed", "retry"]


@dataclass(frozen=True)
class DuePush:
    """One phone alert the database handed out to send now (text already in the owner's language)."""

    id: str
    owner_id: str
    severity: str
    title: str
    body: str
    action_url: str


class PushQueue(Protocol):
    """Storage used by the dispatcher; a fake one is used in tests."""

    async def claim(self, limit: int) -> list[DuePush]: ...

    async def subscriptions_for(self, owner_id: str) -> list[PushSubscription]: ...

    async def delete_subscription(self, subscription_id: str) -> None: ...

    async def mark_subscription_working(self, subscription_id: str) -> None: ...

    async def finish(self, notification_id: str, outcome: PushOutcome) -> None: ...


class SupabasePushQueue:
    """PushQueue over Supabase REST. Raises `httpx.HTTPError` when Supabase cannot be reached."""

    def __init__(self, settings: Settings) -> None:
        self._base_url = settings.supabase_url.rstrip("/")
        key = settings.supabase_service_role_key
        self._headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    async def _request(
        self, method: str, path: str, *, json_body: dict[str, object] | None = None
    ) -> httpx.Response:
        """Send one REST call and raise on any error status."""
        async with httpx.AsyncClient(timeout=SUPABASE_TIMEOUT_SECONDS) as client:
            response = await client.request(
                method, f"{self._base_url}{path}", headers=self._headers, json=json_body
            )
        response.raise_for_status()
        return response

    async def claim(self, limit: int) -> list[DuePush]:
        """Claim up to `limit` due alerts (marked 'sending' in the database)."""
        response = await self._request(
            "POST", "/rest/v1/rpc/claim_push_notifications", json_body={"p_limit": limit}
        )
        rows: list[dict[str, str]] = response.json() or []
        return [
            DuePush(
                id=row["id"],
                owner_id=row["owner_id"],
                severity=row["severity"],
                title=row["title"],
                body=row["body"],
                action_url=row.get("action_url") or "/notifications",
            )
            for row in rows
        ]

    async def subscriptions_for(self, owner_id: str) -> list[PushSubscription]:
        """List the owner's saved browsers."""
        response = await self._request(
            "GET",
            f"/rest/v1/push_subscriptions?owner_id=eq.{owner_id}&select=id,endpoint,p256dh,auth",
        )
        rows: list[dict[str, str]] = response.json() or []
        return [
            PushSubscription(id=r["id"], endpoint=r["endpoint"], p256dh=r["p256dh"], auth=r["auth"])
            for r in rows
        ]

    async def delete_subscription(self, subscription_id: str) -> None:
        """Forget a browser that unsubscribed or expired."""
        await self._request("DELETE", f"/rest/v1/push_subscriptions?id=eq.{subscription_id}")

    async def mark_subscription_working(self, subscription_id: str) -> None:
        """Record the last successful delivery to this browser."""
        await self._request(
            "PATCH",
            f"/rest/v1/push_subscriptions?id=eq.{subscription_id}",
            json_body={"last_success_at": datetime.now(timezone.utc).isoformat()},
        )

    async def finish(self, notification_id: str, outcome: PushOutcome) -> None:
        """Record the outcome; 'retry' schedules another try in the database."""
        await self._request(
            "POST",
            "/rest/v1/rpc/finish_push_notification",
            json_body={"p_id": notification_id, "p_outcome": outcome},
        )
