"""Phone alert sending, called on a schedule (cron-job.org) or by a Supabase webhook."""

from __future__ import annotations

import hmac
import logging

import httpx
from fastapi import APIRouter, Header, Request, status
from pydantic import BaseModel

from app.core.config import Settings
from app.core.errors import AppError
from app.notifications.dispatcher import dispatch_due_pushes
from app.notifications.push_sender import WebPushSender
from app.notifications.queue import SupabasePushQueue

logger = logging.getLogger("vendraloop.push")

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class PushDispatchResponse(BaseModel):
    """How many phone alerts this call handled."""

    claimed: int
    sent: int
    skipped: int
    retried: int
    failed: int
    removed_subscriptions: int


def _secret_matches(settings: Settings, given: str | None) -> bool:
    """Constant-time check of the shared dispatch secret."""
    expected = settings.push_dispatch_secret
    return bool(expected and given) and hmac.compare_digest(expected.encode(), (given or "").encode())


@router.post("/push/dispatch", response_model=PushDispatchResponse)
async def dispatch_push_notifications(
    request: Request,
    x_dispatch_secret: str | None = Header(default=None),
) -> PushDispatchResponse:
    """Send the phone alerts that are due. Needs the `X-Dispatch-Secret` header.

    Safe to call often and from two places at once: the database hands each
    alert to one caller only. Notifications are already saved before this runs,
    so when push is not set up the app's alert list still works.
    """
    settings: Settings = request.app.state.settings
    if not settings.is_push_configured:
        raise AppError(
            code="PUSH_NOT_CONFIGURED",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Phone alerts are not set up on the server yet.",
            message_ms="Makluman telefon belum disediakan di pelayan.",
        )
    if not _secret_matches(settings, x_dispatch_secret):
        raise AppError(
            code="UNAUTHORIZED",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Not allowed.",
            message_ms="Tidak dibenarkan.",
        )

    sender = WebPushSender(
        vapid_private_key=settings.vapid_private_key,
        vapid_subject=settings.vapid_subject,
    )
    try:
        summary = await dispatch_due_pushes(SupabasePushQueue(settings), sender)
    except httpx.HTTPError as exc:
        logger.warning(
            "push_dispatch_unavailable",
            extra={"extra_fields": {"error_type": type(exc).__name__}},
        )
        raise AppError(
            code="PUSH_QUEUE_UNAVAILABLE",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Could not reach the database. Phone alerts will be tried again.",
            message_ms="Tidak dapat menghubungi pangkalan data. Makluman telefon akan dicuba semula.",
        ) from exc
    return PushDispatchResponse(**summary.__dict__)
