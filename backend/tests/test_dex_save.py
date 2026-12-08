"""Tests for saving an audit file to one of the owner's own machines."""

from __future__ import annotations

from typing import Callable
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import register_exception_handlers

OWNER_MACHINE_ID = "0d6b7a54-2c3e-4f1a-8b9d-5e7f6a1c2b30"

# Two slots (101, 102) and a cooling fault; the owner's machine only has slot 101.
TWO_SLOT_DEX = (
    "ID1*VM-08*SANDEN-VRS40*0412*Hospital Shah Alam Main Lobby\n"
    "PA1*101*450*SKU-ICED-COFFEE*20\n"
    "PA2*120*54000*8\n"
    "PA1*102*350*SKU-MINERAL*20\n"
    "PA2*40*14000*5\n"
    "EA2*EC1*4*11*COMPRESSOR_TEMP_DRIFT*1\n"
)


def _build_app(handler: Callable[[httpx.Request], httpx.Response], monkeypatch: pytest.MonkeyPatch) -> FastAPI:
    """Ops router with Supabase auth and PostgREST answered by `handler`."""
    from app.api.routes.ops import router as ops_router

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda *args, **kwargs: real_async_client(transport=transport))

    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(ops_router, prefix="/api/v1")
    app.state.settings = Settings(
        app_env="test",
        supabase_url="https://example.supabase.co",
        supabase_service_role_key="test-service-role-key",
    )
    app.state.auth_http_client = real_async_client(transport=transport)
    return app


def _save(app: FastAPI, machine_id: str | None) -> httpx.Response:
    body: dict[str, object] = {"filename": "audit.dex", "raw_content": TWO_SLOT_DEX, "persist": True}
    if machine_id is not None:
        body["machine_id"] = machine_id
    with TestClient(app) as client:
        return client.post(
            "/api/v1/ops/ingest/dex",
            headers={"Authorization": "Bearer valid.owner.jwt"},
            json=body,
        )


@pytest.mark.parametrize(
    ("legal_status", "legal_payload", "expected_status", "expected_code"),
    [
        (200, False, 403, "LEGAL_ACCEPTANCE_REQUIRED"),
        (200, {"allowed": True}, 503, "LEGAL_STATUS_UNAVAILABLE"),
        (503, None, 503, "LEGAL_STATUS_UNAVAILABLE"),
    ],
)
def test_owner_without_verified_acceptance_cannot_save_audit(
    monkeypatch: pytest.MonkeyPatch,
    legal_status: int,
    legal_payload: bool | dict[str, bool] | None,
    expected_status: int,
    expected_code: str,
) -> None:
    """A valid login alone cannot reach any service-role audit operations."""
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": str(uuid4())})
        assert request.url.path == "/rest/v1/rpc/has_current_legal_access"
        assert request.method == "POST"
        assert request.headers["Authorization"] == "Bearer valid.owner.jwt"
        assert request.content == b"{}"
        return httpx.Response(legal_status, json=legal_payload)

    response = _save(_build_app(handler, monkeypatch), OWNER_MACHINE_ID)
    assert response.status_code == expected_status
    assert response.json()["error"]["code"] == expected_code
    assert response.json()["error"]["message_ms"]


@pytest.mark.parametrize(
    ("label", "machine_id", "owned_rows"),
    [
        ("no machine chosen", None, []),
        ("sample machine code", "vm-08", []),
        ("another owner's machine", OWNER_MACHINE_ID, []),
    ],
)
def test_save_needs_one_of_the_owners_own_machines(
    monkeypatch: pytest.MonkeyPatch,
    label: str,
    machine_id: str | None,
    owned_rows: list[dict[str, str]],
) -> None:
    """Without the owner's own machine the file is refused (bilingual 422) and nothing is written."""
    owner_uuid = str(uuid4())
    writes: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            return httpx.Response(200, json=owned_rows)
        writes.append(f"{request.method} {request.url.path}")
        return httpx.Response(201, json=[])

    response = _save(_build_app(handler, monkeypatch), machine_id)

    assert response.status_code == 422, label
    error = response.json()["error"]
    assert error["code"] == "MACHINE_NOT_OWNED"
    assert error["message"] == "Choose one of your own machines to save this file."
    assert error["message_ms"]
    assert writes == []


def test_save_to_own_machine_reports_updated_and_unknown_slots(monkeypatch: pytest.MonkeyPatch) -> None:
    """Slot 101 is updated; slot 102 is not on the machine, so it is reported, not silently skipped."""
    owner_uuid = str(uuid4())
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(f"{request.method} {request.url.path}")
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            return httpx.Response(200, json=[{"id": OWNER_MACHINE_ID}])
        if request.method == "GET" and request.url.path == "/rest/v1/slots":
            return httpx.Response(200, json=[{"id": "slot-101", "selection_code": "101", "capacity": 20}])
        return httpx.Response(204 if request.method == "PATCH" else 201, json=[])

    response = _save(_build_app(handler, monkeypatch), OWNER_MACHINE_ID)

    assert response.status_code == 200
    body = response.json()
    assert body["persisted"] is True
    assert body["slots_updated"] == 1
    assert body["unmatched_slot_codes"] == ["102"]
    assert "POST /rest/v1/dex_uploads" in calls
    assert "POST /rest/v1/health_issues" in calls
    assert calls.count("PATCH /rest/v1/slots") == 1


def test_save_does_not_claim_stock_was_updated_when_slots_cannot_be_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """If the machine's slots cannot be read, the file is saved but no stock count is claimed."""
    owner_uuid = str(uuid4())

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            return httpx.Response(200, json=[{"id": OWNER_MACHINE_ID}])
        if request.method == "GET" and request.url.path == "/rest/v1/slots":
            return httpx.Response(500, json={"message": "boom"})
        return httpx.Response(201, json=[])

    body = _save(_build_app(handler, monkeypatch), OWNER_MACHINE_ID).json()

    assert body["persisted"] is True
    assert body["slots_updated"] is None
    assert body["unmatched_slot_codes"] == []


def test_preview_still_works_without_signing_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """A preview (persist false) needs no machine and reports nothing as saved."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    app = _build_app(handler, monkeypatch)
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "audit.dex", "raw_content": TWO_SLOT_DEX, "persist": False},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["persisted"] is False
    assert body["slots_updated"] is None
    assert [slot["selection_code"] for slot in body["parsed_slots"]] == ["101", "102"]
