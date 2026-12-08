"""Tests that a route plan is saved only on request and only for the owner's own machines,
and that a newer plan replaces older waiting ones."""

from __future__ import annotations

import asyncio
import json
from typing import Callable
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import register_exception_handlers
from app.db.ops_repo import REPLACED_PLAN_NOTE, OpsRepository
from app.ops.route_optimizer import optimize_combined_route
from app.schemas.ops import RoutePlanRequest, RoutePlanResponse

SUPABASE_URL = "https://example.supabase.co"
OWNER_MACHINE_ID = "6f0c2a8e-4b1d-4c3e-9a7f-2d5b8e1c0a93"

PLAN_BODY: dict[str, object] = {
    "depot_lat": 3.0825,
    "depot_lng": 101.5590,
    "stops": [
        {
            "machine_id": "vm-08",
            "machine_name": "Hospital Shah Alam #08",
            "lat": 3.0715,
            "lng": 101.4898,
            "total_stockout_regret_rm": 110.0,
            "health_downtime_risk_rm": 280.0,
            "total_recommended_units": 40,
            "recommended_spare_part": "1x RELAY-C12",
        }
    ],
}


def _supabase_settings() -> Settings:
    """Settings that make OpsRepository talk to a (mocked) Supabase."""
    return Settings(
        app_env="test",
        supabase_url=SUPABASE_URL,
        supabase_service_role_key="test-service-role-key",
    )


def _plan_response() -> RoutePlanResponse:
    """Solve the one-stop sample route used by every test here (needs owner approval)."""
    return optimize_combined_route(
        payload=RoutePlanRequest.model_validate(PLAN_BODY),
        tier1_limit_rm=350.0,
    )


def _patch_httpx(
    monkeypatch: pytest.MonkeyPatch,
    handler: Callable[[httpx.Request], httpx.Response],
) -> type[httpx.AsyncClient]:
    """Route every new httpx.AsyncClient through a mock transport; returns the real class."""
    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda *args, **kwargs: real_async_client(transport=transport),
    )
    return real_async_client


def _build_app(settings: Settings, auth_client: httpx.AsyncClient) -> FastAPI:
    """Mount the ops router with mocked Supabase auth."""
    from app.api.routes.ops import router as ops_router

    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(ops_router, prefix="/api/v1")
    app.state.settings = settings
    app.state.auth_http_client = auth_client
    return app


def test_signed_in_preview_without_flag_saves_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Moving the Fleet slider sends previews: no plan, approval or audit row is written."""
    owner_uuid = str(uuid4())
    writes: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        writes.append(f"{request.method} {request.url.path}")
        return httpx.Response(201, json=[])

    real_async_client = _patch_httpx(monkeypatch, handler)
    app = _build_app(_supabase_settings(), real_async_client(transport=httpx.MockTransport(handler)))

    with TestClient(app) as client:
        for _ in range(3):
            response = client.post(
                "/api/v1/ops/routes/plan",
                headers={"Authorization": "Bearer valid.owner.jwt"},
                json=PLAN_BODY,
            )
            assert response.status_code == 200
            assert response.json()["ordered_stops"][0]["machine_id"] == "vm-08"

    assert writes == []


def _owner_trip_body() -> dict[str, object]:
    """The sample route, but with the stop set to the owner's real machine id."""
    stop = {**PLAN_BODY["stops"][0], "machine_id": OWNER_MACHINE_ID}  # type: ignore[index]
    return {**PLAN_BODY, "stops": [stop], "save_for_approval": True}


def test_signed_in_save_writes_plan_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """With save_for_approval and the owner's own machine, plan, approval and audit are written once."""
    owner_uuid = str(uuid4())
    writes: list[str] = []
    lookups: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            lookups.append(str(request.url))
            return httpx.Response(200, json=[{"id": OWNER_MACHINE_ID}])
        writes.append(f"{request.method} {request.url.path}")
        return httpx.Response(200 if request.method == "PATCH" else 201, json=[])

    real_async_client = _patch_httpx(monkeypatch, handler)
    app = _build_app(_supabase_settings(), real_async_client(transport=httpx.MockTransport(handler)))

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/ops/routes/plan",
            headers={"Authorization": "Bearer valid.owner.jwt"},
            json=_owner_trip_body(),
        )

    assert response.status_code == 200
    assert len(lookups) == 1
    assert f"owner_id=eq.{owner_uuid}" in lookups[0] and OWNER_MACHINE_ID in lookups[0]
    assert writes.count("POST /rest/v1/dispatch_plans") == 1
    assert writes.count("POST /rest/v1/approvals") == 1
    assert writes.count("POST /rest/v1/audit_logs") == 1


@pytest.mark.parametrize(
    ("label", "machine_id", "lookup_status", "lookup_rows"),
    [
        ("sample demo machine", "VM-08", 200, []),
        ("another owner's machine", OWNER_MACHINE_ID, 200, []),
        ("machine lookup refused", OWNER_MACHINE_ID, 500, []),
    ],
)
def test_save_is_refused_unless_every_stop_is_the_owners_machine(
    monkeypatch: pytest.MonkeyPatch,
    label: str,
    machine_id: str,
    lookup_status: int,
    lookup_rows: list[dict[str, str]],
) -> None:
    """Sample, foreign or unverifiable machines get a bilingual 422 and nothing is written."""
    owner_uuid = str(uuid4())
    writes: list[str] = []
    lookups: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            lookups.append(str(request.url))
            return httpx.Response(lookup_status, json=lookup_rows)
        writes.append(f"{request.method} {request.url.path}")
        return httpx.Response(201, json=[])

    real_async_client = _patch_httpx(monkeypatch, handler)
    app = _build_app(_supabase_settings(), real_async_client(transport=httpx.MockTransport(handler)))
    stop = {**PLAN_BODY["stops"][0], "machine_id": machine_id}  # type: ignore[index]

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/ops/routes/plan",
            headers={"Authorization": "Bearer valid.owner.jwt"},
            json={**PLAN_BODY, "stops": [stop], "save_for_approval": True},
        )

    assert response.status_code == 422, label
    body = response.json()
    assert "TRIP_NOT_OWNER_MACHINES" in str(body)
    assert "Sample machines are for preview only." in str(body)
    assert "Mesin contoh hanya untuk tinjauan." in str(body)
    assert writes == []
    # A sample id like VM-08 is refused without even asking the database.
    assert (lookups == []) == (machine_id == "VM-08")


def test_new_plan_closes_older_waiting_plans_in_supabase(monkeypatch: pytest.MonkeyPatch) -> None:
    """Older pending approvals are closed, their trips cancelled, and one audit line added each."""
    owner_id = str(uuid4())
    old_rows = [
        {"id": "old-approval-1", "dispatch_plan_id": "old-plan-1"},
        {"id": "old-approval-2", "dispatch_plan_id": "old-plan-2"},
    ]
    calls: list[tuple[str, str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        calls.append((request.method, str(request.url), body))
        if request.method == "PATCH" and request.url.path == "/rest/v1/approvals":
            return httpx.Response(200, json=old_rows)
        return httpx.Response(200 if request.method == "PATCH" else 201, json=[])

    _patch_httpx(monkeypatch, handler)
    repo = OpsRepository(settings=_supabase_settings())
    new_id = asyncio.run(repo.persist_route_plan(owner_id=owner_id, plan_response=_plan_response()))

    method, url, body = calls[0]
    assert method == "PATCH"
    assert f"owner_id=eq.{owner_id}" in url and "status=eq.pending" in url
    assert isinstance(body, dict)
    assert body["status"] == "rejected"
    assert body["operator_note"] == REPLACED_PLAN_NOTE

    cancelled = [c for c in calls if c[0] == "PATCH" and "/rest/v1/dispatch_plans" in c[1]]
    assert len(cancelled) == 2
    assert all(c[2] == {"status": "cancelled"} for c in cancelled)
    assert all(f"owner_id=eq.{owner_id}" in c[1] for c in cancelled)

    audit_batches = [c[2] for c in calls if c[0] == "POST" and c[1].endswith("/rest/v1/audit_logs")]
    replaced_batch = audit_batches[0]
    assert isinstance(replaced_batch, list) and len(replaced_batch) == 2
    assert {row["payload"]["approval_id"] for row in replaced_batch} == {"old-approval-1", "old-approval-2"}
    assert all(row["actor"] == "system_auto" for row in replaced_batch)

    # Closing happens before the new plan is inserted, and the new plan is still saved.
    new_approval_posts = [c for c in calls if c[0] == "POST" and c[1].endswith("/rest/v1/approvals")]
    assert len(new_approval_posts) == 1
    assert calls.index(new_approval_posts[0]) > 0
    assert new_id not in {"old-approval-1", "old-approval-2"}


def test_new_plan_is_still_saved_when_closing_old_ones_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    """If closing older plans is refused, the newer plan is saved anyway and nothing is cancelled."""
    calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path))
        if request.method == "PATCH":
            return httpx.Response(500, json={"message": "boom"})
        return httpx.Response(201, json=[])

    _patch_httpx(monkeypatch, handler)
    repo = OpsRepository(settings=_supabase_settings())
    asyncio.run(repo.persist_route_plan(owner_id=str(uuid4()), plan_response=_plan_response()))

    assert ("PATCH", "/rest/v1/dispatch_plans") not in calls
    assert ("POST", "/rest/v1/approvals") in calls


def test_ownership_check_in_offline_mode() -> None:
    """Offline mode has no machines table: UUIDs pass, sample ids and empty trips do not."""
    repo = OpsRepository(settings=Settings(app_env="test", supabase_url="", supabase_service_role_key=""))
    owner_id = str(uuid4())
    assert asyncio.run(repo.owns_all_machines(owner_id=owner_id, machine_ids=[OWNER_MACHINE_ID])) is True
    assert asyncio.run(repo.owns_all_machines(owner_id=owner_id, machine_ids=["VM-08"])) is False
    assert asyncio.run(repo.owns_all_machines(owner_id=owner_id, machine_ids=[])) is False


def test_memory_mode_keeps_one_waiting_plan_per_owner() -> None:
    """Without Supabase, a second saved plan closes the first; another owner's plan is untouched."""
    # Blank Supabase values on purpose: Settings also reads backend/.env.
    repo = OpsRepository(
        settings=Settings(app_env="test", supabase_url="", supabase_service_role_key="")
    )
    owner_a = str(uuid4())
    owner_b = str(uuid4())

    first = asyncio.run(repo.persist_route_plan(owner_id=owner_a, plan_response=_plan_response()))
    other = asyncio.run(repo.persist_route_plan(owner_id=owner_b, plan_response=_plan_response()))
    second = asyncio.run(repo.persist_route_plan(owner_id=owner_a, plan_response=_plan_response()))

    assert repo._memory_approvals[first]["status"] == "rejected"
    assert repo._memory_approvals[first]["operator_note"] == REPLACED_PLAN_NOTE
    assert repo._memory_approvals[second]["status"] == "pending"
    assert repo._memory_approvals[other]["status"] == "pending"
    replaced = [log for log in repo._memory_audit_logs if log["event_type"] == "approval_replaced"]
    assert len(replaced) == 1
