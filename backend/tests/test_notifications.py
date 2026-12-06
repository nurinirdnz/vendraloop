"""Checks for the notification engine: the migration's rules and the phone alert sender.

The migration's behaviour (no duplicates, escalation, resolve on refill, owner
isolation, quiet hours, retries) was run against PostgreSQL 16 when it was
written; these checks read the SQL file so they run in CI without a database.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.notifications import dispatcher as dispatcher_module
from app.notifications.dispatcher import DispatchSummary, dispatch_due_pushes
from app.notifications.push_sender import (
    PushMessage,
    PushSubscription,
    SendResult,
    classify_push_status,
    is_allowed_push_endpoint,
)
from app.notifications.queue import DuePush, PushOutcome

REPO_ROOT = Path(__file__).resolve().parents[2]
NOTIFICATIONS_SQL = REPO_ROOT / "supabase" / "migrations" / "202612050006_notifications.sql"
SLOT_STATUS_TS = REPO_ROOT / "apps" / "web" / "src" / "features" / "machines" / "slotStatus.ts"


def _sql() -> str:
    """Return the notifications migration's SQL."""
    return NOTIFICATIONS_SQL.read_text(encoding="utf-8")


# --- Migration rules -------------------------------------------------------------


def test_owners_cannot_create_notifications_only_read_mark_and_dismiss() -> None:
    """Only database triggers create notifications; the app cannot fake one."""
    sql = _sql()
    assert "REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;" in sql
    assert "GRANT SELECT, DELETE ON public.notifications TO authenticated;" in sql
    assert "GRANT UPDATE (is_read) ON public.notifications TO authenticated;" in sql
    assert not re.search(r"GRANT [^;]*INSERT[^;]* ON public\.notifications TO authenticated", sql)
    assert not re.search(r"CREATE POLICY[^;]*ON public\.notifications\s+FOR INSERT", sql)


def test_engine_and_queue_functions_are_not_callable_by_app_users() -> None:
    """The engine runs from triggers; the queue only from the backend's service role."""
    sql = _sql()
    for function in ("create_notification", "resolve_notification", "claim_push_notifications", "finish_push_notification"):
        assert re.search(rf"REVOKE ALL ON FUNCTION public\.{function}\([^)]*\)\s+FROM PUBLIC, anon, authenticated;", sql), function
    granted = re.findall(r"GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO (\w+);", sql)
    assert sorted(granted) == [
        ("claim_push_notifications", "service_role"),
        ("finish_push_notification", "service_role"),
        ("save_push_subscription", "authenticated"),
    ]


def test_duplicates_are_blocked_by_one_open_notification_per_event() -> None:
    """A retried save or a repeated stock check cannot add a second open alert."""
    sql = _sql()
    assert "ON public.notifications(owner_id, dedup_key) WHERE resolved_at IS NULL;" in sql
    assert "ON CONFLICT (owner_id, dedup_key) WHERE resolved_at IS NULL DO NOTHING;" in sql


def test_low_stock_rule_matches_the_app() -> None:
    """The database's Low rule must stay the same as the Machines page badge."""
    ts_ratio = re.search(r"LOW_STOCK_RATIO = ([0-9.]+);", SLOT_STATUS_TS.read_text(encoding="utf-8"))
    sql_ratio = re.search(r"p_stock::NUMERIC / p_capacity <= ([0-9.]+)", _sql())
    assert ts_ratio and sql_ratio
    assert float(ts_ratio.group(1)) == float(sql_ratio.group(1))


def test_definer_functions_fix_their_search_path() -> None:
    """Every SECURITY DEFINER function must not trust the caller's search path."""
    sql = _sql()
    definers = re.findall(r"^SECURITY DEFINER$", sql, flags=re.MULTILINE)
    safe = re.findall(r"^SECURITY DEFINER\r?\nSET search_path = ''$", sql, flags=re.MULTILINE)
    assert len(definers) >= 10
    assert len(safe) == len(definers)


def test_customer_note_and_phone_never_go_into_alert_text() -> None:
    """Phone alerts can show on a locked screen, so customer details stay out."""
    report_trigger = _sql().split("CREATE OR REPLACE FUNCTION public.notify_customer_report()")[1].split("$$;")[0]
    assert "NEW.note" not in report_trigger
    assert "NEW.phone" not in report_trigger


def test_the_migration_only_adds() -> None:
    """No existing data is dropped or rewritten."""
    sql = _sql().upper()
    for risky in ("DROP TABLE", "TRUNCATE", "DELETE FROM PUBLIC.MACHINES", "ALTER TABLE PUBLIC.MACHINES", "DROP COLUMN"):
        assert risky not in sql, risky


# --- Phone alert sender -------------------------------------------------------------


@pytest.mark.parametrize(
    ("endpoint", "allowed"),
    [
        ("https://fcm.googleapis.com/fcm/send/abc", True),
        ("https://updates.push.services.mozilla.com/wpush/v2/abc", True),
        ("https://web.push.apple.com/QGx", True),
        ("https://wns2-sg2p.notify.windows.com/w/?token=x", True),
        ("http://fcm.googleapis.com/fcm/send/abc", False),
        ("https://169.254.169.254/latest", False),
        ("https://localhost:8000/x", False),
        ("https://fcm.googleapis.com.evil.example/x", False),
        ("not a url", False),
    ],
)
def test_only_known_push_services_are_contacted(endpoint: str, allowed: bool) -> None:
    """The server never posts to an address a user made up."""
    assert is_allowed_push_endpoint(endpoint) is allowed


@pytest.mark.parametrize(
    ("status_code", "result"),
    [(404, SendResult.GONE), (410, SendResult.GONE), (429, SendResult.RETRY), (503, SendResult.RETRY),
     (None, SendResult.RETRY), (400, SendResult.REJECTED), (403, SendResult.REJECTED)],
)
def test_push_service_answers_are_sorted(status_code: int | None, result: SendResult) -> None:
    """Gone browsers are removed, busy services retried, bad requests given up."""
    assert classify_push_status(status_code) is result


class FakeQueue:
    """In-memory PushQueue recording what the dispatcher did."""

    def __init__(self, due: list[DuePush], subscriptions: dict[str, list[PushSubscription]]) -> None:
        self.due = due
        self.subscriptions = subscriptions
        self.finished: dict[str, PushOutcome] = {}
        self.deleted: list[str] = []
        self.working: list[str] = []

    async def claim(self, limit: int) -> list[DuePush]:
        batch, self.due = self.due[:limit], self.due[limit:]
        return batch

    async def subscriptions_for(self, owner_id: str) -> list[PushSubscription]:
        return [s for s in self.subscriptions.get(owner_id, []) if s.id not in self.deleted]

    async def delete_subscription(self, subscription_id: str) -> None:
        self.deleted.append(subscription_id)

    async def mark_subscription_working(self, subscription_id: str) -> None:
        self.working.append(subscription_id)

    async def finish(self, notification_id: str, outcome: PushOutcome) -> None:
        self.finished[notification_id] = outcome


class FakeSender:
    """Answers per subscription id; records each message sent."""

    def __init__(self, answers: dict[str, SendResult]) -> None:
        self.answers = answers
        self.sent: list[tuple[str, PushMessage]] = []

    async def send(self, subscription: PushSubscription, message: PushMessage) -> SendResult:
        self.sent.append((subscription.id, message))
        return self.answers[subscription.id]


def _push(push_id: str, owner: str = "owner-a") -> DuePush:
    return DuePush(id=push_id, owner_id=owner, severity="critical", title="Sold out: Milo",
                   body="UiTM Library, slot A1", action_url="/machines#machine-1")


def _sub(sub_id: str, host: str = "fcm.googleapis.com") -> PushSubscription:
    return PushSubscription(id=sub_id, endpoint=f"https://{host}/fcm/send/{sub_id}", p256dh="k" * 87, auth="a" * 22)


@pytest.mark.anyio
async def test_alert_goes_to_every_phone_and_gone_phones_are_removed() -> None:
    """Two phones: one gets it, one expired (410) is deleted. Outcome: sent."""
    queue = FakeQueue([_push("n1")], {"owner-a": [_sub("phone"), _sub("old-laptop")]})
    sender = FakeSender({"phone": SendResult.SENT, "old-laptop": SendResult.GONE})

    summary = await dispatch_due_pushes(queue, sender)

    assert queue.finished == {"n1": "sent"}
    assert queue.deleted == ["old-laptop"]
    assert queue.working == ["phone"]
    assert summary.sent == 1 and summary.removed_subscriptions == 1
    assert sender.sent[0][1].url == "/machines#machine-1"


@pytest.mark.anyio
async def test_busy_push_service_is_retried_and_no_phone_is_skipped() -> None:
    """A 503 asks the database to retry later; an owner with no phone is skipped."""
    queue = FakeQueue([_push("n1"), _push("n2", owner="owner-b")], {"owner-a": [_sub("phone")]})
    sender = FakeSender({"phone": SendResult.RETRY})

    summary = await dispatch_due_pushes(queue, sender)

    assert queue.finished == {"n1": "retry", "n2": "skipped"}
    assert summary == DispatchSummary(claimed=2, sent=0, skipped=1, retried=1, failed=0, removed_subscriptions=0)


@pytest.mark.anyio
async def test_unknown_push_host_is_never_contacted_and_is_removed() -> None:
    """A subscription pointing at a strange host is deleted without a request."""
    queue = FakeQueue([_push("n1")], {"owner-a": [_sub("bad", host="10.0.0.5")]})
    sender = FakeSender({})

    await dispatch_due_pushes(queue, sender)

    assert sender.sent == []
    assert queue.deleted == ["bad"]
    assert queue.finished == {"n1": "skipped"}


@pytest.mark.anyio
async def test_refused_message_is_marked_failed() -> None:
    """A 400-type refusal is not retried forever."""
    queue = FakeQueue([_push("n1")], {"owner-a": [_sub("phone")]})
    await dispatch_due_pushes(queue, FakeSender({"phone": SendResult.REJECTED}))
    assert queue.finished == {"n1": "failed"}


# --- Dispatch endpoint ----------------------------------------------------------------


def _push_settings(**overrides: str) -> Settings:
    values: dict[str, str] = {
        "app_env": "test",
        "allowed_origins": "http://localhost:5173",
        "supabase_url": "https://example.supabase.co",
        "supabase_service_role_key": "service-key",
        "vapid_private_key": "private-key",
        "vapid_subject": "mailto:team@example.com",
        "push_dispatch_secret": "s3cret-value",
        "model_artifacts_dir": "../ml/artifacts",
    }
    values.update(overrides)
    return Settings(**values)


def test_dispatch_says_not_set_up_when_push_keys_are_missing(client: TestClient) -> None:
    """Without VAPID keys the endpoint answers 503 in both languages; nothing breaks."""
    response = client.post("/api/v1/notifications/push/dispatch", headers={"X-Dispatch-Secret": "x"})
    assert response.status_code == 503
    body = response.json()
    assert body["error"]["code"] == "PUSH_NOT_CONFIGURED"
    assert body["error"]["message_ms"]


@pytest.mark.parametrize("secret", [None, "", "wrong"])
def test_dispatch_needs_the_right_secret(secret: str | None) -> None:
    """Anyone else calling the endpoint is refused before the database is touched."""
    app = create_app(settings_override=_push_settings())
    headers = {} if secret is None else {"X-Dispatch-Secret": secret}
    with TestClient(app, raise_server_exceptions=False) as test_client:
        response = test_client.post("/api/v1/notifications/push/dispatch", headers=headers)
    assert response.status_code == 401


def test_dispatch_runs_a_batch_with_the_right_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    """With the secret the endpoint runs one batch and returns its counts."""

    async def fake_dispatch(queue: object, sender: object) -> DispatchSummary:
        return DispatchSummary(claimed=3, sent=2, skipped=1)

    monkeypatch.setattr("app.api.routes.notifications.dispatch_due_pushes", fake_dispatch)
    app = create_app(settings_override=_push_settings())
    with TestClient(app, raise_server_exceptions=False) as test_client:
        response = test_client.post(
            "/api/v1/notifications/push/dispatch", headers={"X-Dispatch-Secret": "s3cret-value"}
        )
    assert response.status_code == 200
    assert response.json() == {"claimed": 3, "sent": 2, "skipped": 1, "retried": 0, "failed": 0, "removed_subscriptions": 0}


def test_dispatcher_module_keeps_a_sensible_batch_size() -> None:
    """One call handles a bounded batch so a slow push service cannot time out the request."""
    assert 1 <= dispatcher_module.DEFAULT_BATCH_SIZE <= 200


def test_real_sender_encrypts_and_signs_with_a_real_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Runs pywebpush for real (encryption + VAPID signature); only the network call is replaced."""
    import base64

    import requests
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from py_vapid import Vapid01

    from app.notifications.push_sender import WebPushSender

    def b64url(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).decode().rstrip("=")

    server_key = Vapid01()
    server_key.generate_keys()
    private_number = server_key.private_key.private_numbers().private_value.to_bytes(32, "big")
    browser_key = ec.generate_private_key(ec.SECP256R1())
    browser_public = browser_key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    subscription = PushSubscription(
        id="phone",
        endpoint="https://fcm.googleapis.com/fcm/send/abc",
        p256dh=b64url(browser_public),
        auth=b64url(b"0123456789abcdef"),
    )
    captured: dict[str, object] = {}

    class FakeResponse:
        status_code = 201
        text = ""

    def fake_post(url: str, data: bytes, headers: dict[str, str], timeout: int, **_: object) -> FakeResponse:
        captured.update(url=url, data=data, headers=headers)
        return FakeResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    sender = WebPushSender(vapid_private_key=b64url(private_number), vapid_subject="mailto:team@example.com")
    message = PushMessage(notification_id="n1", title="Sold out: Milo", body="UiTM Library", url="/machines", severity="critical")

    result = sender._send_blocking(subscription, message)

    assert result is SendResult.SENT
    assert captured["url"] == subscription.endpoint
    headers = captured["headers"]
    assert isinstance(headers, dict)
    assert headers["Content-Encoding"] == "aes128gcm"
    assert headers["Authorization"].startswith("vapid t=")
    assert headers["Urgency"] == "high"
    assert b"Sold out" not in captured["data"]  # the text is encrypted for the browser only


def test_real_sender_reports_a_gone_browser(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 410 from the push service becomes GONE (the subscription will be deleted)."""
    from pywebpush import WebPushException

    from app.notifications import push_sender

    class Gone:
        status_code = 410

    def raise_gone(**_: object) -> None:
        raise WebPushException("gone", response=Gone())

    monkeypatch.setattr(push_sender, "webpush", raise_gone)
    sender = push_sender.WebPushSender(vapid_private_key="k", vapid_subject="mailto:a@b.c")
    message = PushMessage(notification_id="n1", title="t", body="b", url="/", severity="high")
    assert sender._send_blocking(_sub("old"), message) is SendResult.GONE
