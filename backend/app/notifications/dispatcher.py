"""Sends the phone alerts that are due, one batch per call."""

from __future__ import annotations

import logging
from dataclasses import dataclass

import httpx

from app.notifications.push_sender import PushMessage, PushSender, SendResult, is_allowed_push_endpoint
from app.notifications.queue import DuePush, PushOutcome, PushQueue

logger = logging.getLogger("vendraloop.push")

# Most alerts handled in one call; the rest wait for the next call (about a minute).
DEFAULT_BATCH_SIZE = 50


@dataclass
class DispatchSummary:
    """Counts for one dispatch run (returned by the API, safe to show in logs)."""

    claimed: int = 0
    sent: int = 0
    skipped: int = 0
    retried: int = 0
    failed: int = 0
    removed_subscriptions: int = 0


async def dispatch_due_pushes(
    queue: PushQueue, sender: PushSender, *, limit: int = DEFAULT_BATCH_SIZE
) -> DispatchSummary:
    """Claim due alerts and send each to every browser its owner saved.

    One alert's outcome: 'sent' if at least one browser got it; 'retry' if none
    did but a push service was busy (the database waits, then hands it out
    again); 'skipped' if the owner has no working browser; otherwise 'failed'.
    Browsers that are gone (404/410) or on an unknown host are deleted.
    A failure while recording one alert is logged and the batch carries on; the
    database hands that alert out again after 5 minutes.
    Raises `httpx.HTTPError` only if the batch itself cannot be claimed.
    """
    summary = DispatchSummary()
    due = await queue.claim(limit)
    summary.claimed = len(due)

    for push in due:
        try:
            outcome = await _deliver(queue, sender, push, summary)
            await queue.finish(push.id, outcome)
        except httpx.HTTPError as exc:
            logger.warning(
                "push_record_failed",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            continue
        if outcome == "sent":
            summary.sent += 1
        elif outcome == "skipped":
            summary.skipped += 1
        elif outcome == "retry":
            summary.retried += 1
        else:
            summary.failed += 1

    logger.info(
        "push_dispatch_done",
        extra={"extra_fields": {"claimed": summary.claimed, "sent": summary.sent}},
    )
    return summary


async def _deliver(
    queue: PushQueue, sender: PushSender, push: DuePush, summary: DispatchSummary
) -> PushOutcome:
    """Send one alert to all of its owner's browsers and decide the outcome."""
    message = PushMessage(
        notification_id=push.id,
        title=push.title,
        body=push.body,
        url=push.action_url,
        severity=push.severity,
    )
    results: list[SendResult] = []
    for subscription in await queue.subscriptions_for(push.owner_id):
        if not is_allowed_push_endpoint(subscription.endpoint):
            result = SendResult.GONE
        else:
            result = await sender.send(subscription, message)
        if result is SendResult.GONE:
            await queue.delete_subscription(subscription.id)
            summary.removed_subscriptions += 1
        elif result is SendResult.SENT:
            await queue.mark_subscription_working(subscription.id)
        results.append(result)

    if SendResult.SENT in results:
        return "sent"
    if SendResult.RETRY in results:
        return "retry"
    if not results or all(result is SendResult.GONE for result in results):
        return "skipped"
    return "failed"
