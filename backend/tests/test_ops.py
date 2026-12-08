"""Unit and API tests for VendraLoop operational modules and JWT auth."""

from __future__ import annotations

import logging
import re
from typing import Callable
from uuid import uuid4

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.auth import get_current_owner_id, get_optional_owner_id
from app.core.config import Settings
from app.core.errors import register_exception_handlers
from app.ops.health_rules import evaluate_machine_health


def _build_auth_test_app(
    mock_handler: Callable[[httpx.Request], httpx.Response],
) -> FastAPI:
    """Create a minimal FastAPI app wired with bilingual error handlers and mock HTTP."""
    app = FastAPI()
    register_exception_handlers(app)
    app.state.settings = Settings(
        app_env="test",
        supabase_url="https://example.supabase.co",
        supabase_service_role_key="test-service-role-key",
    )
    transport = httpx.MockTransport(mock_handler)
    app.state.auth_http_client = httpx.AsyncClient(transport=transport)

    @app.post("/test/protected-write")
    async def protected_write(owner_id: str = Depends(get_current_owner_id)) -> dict[str, str]:
        return {"owner_id": owner_id}

    @app.post("/test/optional-preview")
    async def optional_preview(
        owner_id: str | None = Depends(get_optional_owner_id),
    ) -> dict[str, str | None]:
        return {"owner_id": owner_id}

    return app


def test_valid_supabase_jwt_resolves_owner_uuid(caplog: pytest.LogCaptureFixture) -> None:
    """Valid Bearer JWT resolves exact user UUID and never logs the token."""
    expected_owner_id = str(uuid4())
    secret_token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid_secret_payload.sig"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        assert request.url.path == "/auth/v1/user"
        assert request.headers.get("Authorization") == f"Bearer {secret_token}"
        assert request.headers.get("apikey") == "test-service-role-key"
        return httpx.Response(200, json={"id": expected_owner_id, "email": "owner@example.my"})

    app = _build_auth_test_app(handler)
    with caplog.at_level(logging.DEBUG), TestClient(app) as client:
        response = client.post(
            "/test/protected-write",
            headers={"Authorization": f"Bearer {secret_token}"},
        )

    assert response.status_code == 200
    assert response.json() == {"owner_id": expected_owner_id}
    assert secret_token not in caplog.text
    assert "test-service-role-key" not in caplog.text


def test_expired_or_invalid_jwt_returns_bilingual_401(caplog: pytest.LogCaptureFixture) -> None:
    """Expired or invalid Supabase JWT returns HTTP 401 with EN/BM messages and zero token logs."""
    expired_token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.expired_payload.sig"

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "invalid_grant", "msg": "Token expired"})

    app = _build_auth_test_app(handler)
    with caplog.at_level(logging.DEBUG), TestClient(app) as client:
        response = client.post(
            "/test/protected-write",
            headers={"Authorization": f"Bearer {expired_token}"},
        )

    assert response.status_code == 401
    body = response.json()
    assert body["error"]["code"] == "UNAUTHORIZED"
    assert body["error"]["message"]
    assert body["error"]["message_ms"]
    assert expired_token not in caplog.text
    assert expired_token not in response.text


def test_missing_or_malformed_authorization_header_returns_401() -> None:
    """Missing or malformed Authorization header on protected route returns HTTP 401."""

    def handler(_request: httpx.Request) -> httpx.Response:
        pytest.fail("Upstream Supabase Auth should not be called for malformed headers")

    app = _build_auth_test_app(handler)
    with TestClient(app) as client:
        missing_resp = client.post("/test/protected-write")
        malformed_resp = client.post(
            "/test/protected-write",
            headers={"Authorization": "Basic abc123"},
        )
        empty_bearer_resp = client.post(
            "/test/protected-write",
            headers={"Authorization": "Bearer   "},
        )

    for resp in (missing_resp, malformed_resp, empty_bearer_resp):
        assert resp.status_code == 401
        err = resp.json()["error"]
        assert err["code"] == "UNAUTHORIZED"
        assert err["message"]
        assert err["message_ms"]


def test_optional_owner_id_allows_anonymous_and_rejects_bad_token() -> None:
    """Optional auth returns None when header is omitted, but rejects invalid tokens with 401."""

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"msg": "Invalid JWT"})

    app = _build_auth_test_app(handler)
    with TestClient(app) as client:
        anon_resp = client.post("/test/optional-preview")
        bad_resp = client.post(
            "/test/optional-preview",
            headers={"Authorization": "Bearer bad.token.value"},
        )

    assert anon_resp.status_code == 200
    assert anon_resp.json() == {"owner_id": None}
    assert bad_resp.status_code == 401
    assert bad_resp.json()["error"]["code"] == "UNAUTHORIZED"


def test_health_rules_cooling_drift_hospital_shah_alam_08() -> None:
    """Demo 2: 4.2C -> 7.4C cooling drift on Hospital Shah Alam #08 maps to warning + RELAY-C12 + RM 280."""
    result = evaluate_machine_health(
        fault_codes=["COMPRESSOR_TEMP_DRIFT"],
        previous_temp_c=4.2,
        current_temp_c=7.4,
        machine_label="Hospital Shah Alam #08",
    )

    assert result.is_rule_based is True
    assert result.severity == "warning"
    assert result.recommended_spare_part == "1x RELAY-C12"
    assert result.health_downtime_risk_rm == 280.0
    assert "RULE_COOLING_DRIFT" in result.triggered_rules
    assert "Hospital Shah Alam #08" in result.explanation_en
    assert "Hospital Shah Alam #08" in result.explanation_ms
    assert "rule-based" in result.explanation_en.lower()
    assert "peraturan" in result.explanation_ms.lower()


def test_health_rules_critical_cooling_threshold() -> None:
    """Temperature >= 8.0C escalates severity to critical while retaining RELAY-C12 and RM 280 risk."""
    result = evaluate_machine_health(
        previous_temp_c=4.5,
        current_temp_c=8.3,
    )

    assert result.is_rule_based is True
    assert result.severity == "critical"
    assert result.recommended_spare_part == "1x RELAY-C12"
    assert result.health_downtime_risk_rm == 280.0


def test_health_rules_repeated_coil_jam_and_payment_glitch() -> None:
    """Repeated COIL_101_VEND_JAM (>= 2) maps to COIL-MOTOR-101 + RM 85, and QR glitch adds RM 120."""
    coil_only = evaluate_machine_health(
        fault_codes=["COIL_101_VEND_JAM", "COIL_101_VEND_JAM"],
    )
    assert coil_only.severity == "warning"
    assert coil_only.recommended_spare_part == "1x COIL-MOTOR-101"
    assert coil_only.health_downtime_risk_rm == 85.0

    combined = evaluate_machine_health(
        fault_codes=["COIL_101_VEND_JAM", "COIL_101_VEND_JAM", "QR_PAYMENT_TIMEOUT"],
    )
    assert combined.severity == "warning"
    assert combined.health_downtime_risk_rm == 205.0
    assert combined.spare_parts == ["1x COIL-MOTOR-101", "1x PAYMENT-HARNESS-QR"]


def test_health_rules_unknown_fault_code_graceful_handling() -> None:
    """Unknown .DEX fault codes never crash and fall back to watch severity."""
    result = evaluate_machine_health(fault_codes=["VENDOR_CUSTOM_XYZ_999"])

    assert result.is_rule_based is True
    assert result.severity == "watch"
    assert result.health_downtime_risk_rm == 50.0
    assert result.recommended_spare_part is None
    assert "VENDOR_CUSTOM_XYZ_999" in result.explanation_en
    assert "VENDOR_CUSTOM_XYZ_999" in result.explanation_ms


def test_health_rules_healthy_baseline() -> None:
    """Normal temperature and zero fault codes return healthy with RM 0.0 risk."""
    result = evaluate_machine_health(previous_temp_c=4.0, current_temp_c=4.3, fault_codes=[])

    assert result.is_rule_based is True
    assert result.severity == "healthy"
    assert result.health_downtime_risk_rm == 0.0
    assert result.recommended_spare_part is None

# ---------------------------------------------------------------------------
# VEN-19: EVA-DTS .DEX and .CSV audit file parser & endpoint tests
# ---------------------------------------------------------------------------

def _build_ops_route_test_app() -> FastAPI:
    """Create a FastAPI app mounting `/api/v1/ops` with bilingual error handlers."""
    from app.api.routes.ops import router as ops_router

    app = FastAPI()
    register_exception_handlers(app)
    app.state.settings = Settings(app_env="test")
    app.include_router(ops_router, prefix="/api/v1")
    return app


def test_parse_sample_machine_08_cooling_drift_dex() -> None:
    """Sample cooling-drift .DEX fixture extracts VM-08 slots, RELAY-C12, and RM 280 risk."""
    from pathlib import Path
    from app.ops.dex_parser import parse_audit_payload

    fixture_path = Path(__file__).resolve().parents[2] / "sample-data" / "sample_machine_08_cooling_drift.dex"
    raw_dex = fixture_path.read_text(encoding="utf-8")

    result = parse_audit_payload(
        filename="sample_machine_08_cooling_drift.dex",
        raw_content=raw_dex,
    )

    assert result.file_format == "dex"
    assert result.machine_code == "VM-08"
    assert "Hospital Shah Alam" in result.machine_name
    assert len(result.parsed_slots) == 4
    assert result.parsed_slots[0].selection_code == "101"
    assert result.parsed_slots[0].sku_code == "SKU-ICED-COFFEE"
    assert result.parsed_slots[0].price_rm == 4.50
    assert result.parsed_slots[0].vends_since_reset == 540
    assert result.parsed_slots[0].estimated_stock == 9

    assert len(result.detected_faults) == 1
    fault = result.detected_faults[0]
    assert fault.severity == "warning"
    assert fault.recommended_spare_part == "1x RELAY-C12"
    assert fault.estimated_repair_risk_rm == 280.0
    assert any("DOOR_OPEN" in warning for warning in result.warnings)


def test_parse_sample_machine_04_stockout_dex() -> None:
    """Sample stockout .DEX fixture extracts VM-04 slots and COIL-MOTOR-101 fault."""
    from pathlib import Path
    from app.ops.dex_parser import parse_audit_payload

    fixture_path = Path(__file__).resolve().parents[2] / "sample-data" / "sample_machine_04_stockout.dex"
    raw_dex = fixture_path.read_text(encoding="utf-8")

    result = parse_audit_payload(
        filename="sample_machine_04_stockout.dex",
        raw_content=raw_dex,
    )

    assert result.file_format == "dex"
    assert result.machine_code == "VM-04"
    assert len(result.parsed_slots) == 2
    assert result.parsed_slots[0].price_rm == 4.50
    assert result.parsed_slots[1].price_rm == 2.50
    assert len(result.detected_faults) == 1
    assert result.detected_faults[0].recommended_spare_part == "1x COIL-MOTOR-101"
    assert result.detected_faults[0].estimated_repair_risk_rm == 85.0


def test_parse_sample_sales_upload_csv() -> None:
    """Sample CSV sales fixture aggregates SKU units and computes unit RM prices."""
    from pathlib import Path
    from app.ops.dex_parser import parse_audit_payload

    fixture_path = Path(__file__).resolve().parents[2] / "sample-data" / "sample_sales_upload.csv"
    raw_csv = fixture_path.read_text(encoding="utf-8")

    result = parse_audit_payload(
        filename="sample_sales_upload.csv",
        raw_content=raw_csv,
    )

    assert result.file_format == "csv"
    assert result.machine_code == "VM-04"
    assert len(result.parsed_slots) == 2
    by_sku = {slot.sku_code: slot for slot in result.parsed_slots}
    assert by_sku["SKU-ICED-COFFEE"].vends_since_reset == 18
    assert by_sku["SKU-ICED-COFFEE"].price_rm == 4.50
    assert by_sku["SKU-MINERAL"].vends_since_reset == 27
    assert by_sku["SKU-MINERAL"].price_rm == 2.50
    assert result.detected_faults == []


def test_ingest_dex_api_endpoint_and_bilingual_errors() -> None:
    """POST /api/v1/ops/ingest/dex parses valid uploads, enforces auth on persist, and rejects corrupt files."""
    app = _build_ops_route_test_app()
    sample_dex = (
        "ID1*VM-08*SANDEN-VRS40*0412*Hospital Shah Alam Main Lobby\n"
        "PA1*101*450*SKU-ICED-COFFEE*20\n"
        "PA2*120*54000*8\n"
        "EA2*EC1*4*11*COMPRESSOR_TEMP_DRIFT*1\n"
    )

    with TestClient(app) as client:
        ok_resp = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "audit.dex", "raw_content": sample_dex, "persist": False},
        )
        assert ok_resp.status_code == 200
        body = ok_resp.json()
        assert body["machine_code"] == "VM-08"
        assert body["persisted"] is False
        assert body["detected_faults"][0]["recommended_spare_part"] == "1x RELAY-C12"

        unauth_persist = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "audit.dex", "raw_content": sample_dex, "persist": True},
        )
        assert unauth_persist.status_code == 401
        assert unauth_persist.json()["error"]["message_ms"]

        corrupt_resp = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "broken.txt", "raw_content": "not_a_valid_dex_or_csv"},
        )
        assert corrupt_resp.status_code == 400
        err = corrupt_resp.json()["error"]
        assert err["code"] == "UNSUPPORTED_AUDIT_FORMAT"
        assert err["message"]
        assert err["message_ms"]

# ---------------------------------------------------------------------------
# VEN-22: Combined Refill + Repair Route & Scarcity Optimiser tests
# ---------------------------------------------------------------------------


def test_route_optimizer_demo2_hospital_shah_alam_bundled_repair() -> None:
    """Demo 2: Hospital Shah Alam #08 bundles 1x RELAY-C12 onto nearby refill route and prevents RM 280 repair."""
    from app.ops.route_optimizer import optimize_combined_route
    from app.schemas.ops import RoutePlanRequest, RouteStopSignal

    # Depot: Hicom-Glenmarie Industrial Park, Shah Alam
    request = RoutePlanRequest(
        depot_lat=3.0825,
        depot_lng=101.5590,
        vehicle_capacity_units=320,
        stops=[
            RouteStopSignal(
                machine_id="vm-01",
                machine_name="Avisena Specialist Hospital #01",
                lat=3.0738,
                lng=101.5183,
                total_stockout_regret_rm=145.0,
                health_downtime_risk_rm=0.0,
                total_recommended_units=90,
            ),
            RouteStopSignal(
                machine_id="vm-08",
                machine_name="Hospital Shah Alam #08",
                lat=3.0715,
                lng=101.4898,
                total_stockout_regret_rm=12.0,  # Low refill regret alone, but nearby detour (~2-3 km)
                health_downtime_risk_rm=280.0,  # Cooling drift prevents RM 280 emergency callout
                total_recommended_units=25,
                recommended_spare_part="1x RELAY-C12",
            ),
            RouteStopSignal(
                machine_id="vm-19",
                machine_name="Distant Low-Yield Kiosk #19",
                lat=3.1950,
                lng=101.6400,
                total_stockout_regret_rm=8.0,  # Below marginal travel + RM 18 stop cost -> filtered out
                health_downtime_risk_rm=0.0,
                total_recommended_units=10,
            ),
        ],
    )

    result = optimize_combined_route(request)
    ordered_ids = [stop.machine_id for stop in result.ordered_stops]

    assert "vm-01" in ordered_ids
    assert "vm-08" in ordered_ids
    assert "vm-19" not in ordered_ids
    assert result.prevented_emergency_cost_rm == 280.0

    hospital_stop = next(s for s in result.ordered_stops if s.machine_id == "vm-08")
    assert hospital_stop.is_bundled_repair is True
    assert hospital_stop.action_type == "refill_and_repair"
    assert hospital_stop.spare_parts == ["1x RELAY-C12"]
    assert result.approval_evaluation.tier == "tier_2_owner_approval"
    assert "CRITICAL_HEALTH_REVIEW" in result.approval_evaluation.matched_rules


def test_route_optimizer_demo3_scarcity_prioritizes_top_margin_and_triggers_tier2() -> None:
    """Demo 3: 50% sparkling water shortage allocates to highest-margin site first and returns Tier-2 approval."""
    from app.ops.route_optimizer import optimize_combined_route
    from app.schemas.ops import RoutePlanRequest, RouteStopSignal

    request = RoutePlanRequest(
        depot_lat=3.0825,
        depot_lng=101.5590,
        warehouse_stock_by_sku={"SKU-SPARKLING": 50},  # Requested = 100 (50% stock cut)
        stops=[
            RouteStopSignal(
                machine_id="vm-low-margin",
                machine_name="Seksyen 15 Workshop #03",
                lat=3.0630,
                lng=101.5320,
                total_stockout_regret_rm=75.0,
                total_recommended_units=50,
                sku_demands={"SKU-SPARKLING": 50},
                unit_margin_by_sku_rm={"SKU-SPARKLING": 1.10},
            ),
            RouteStopSignal(
                machine_id="vm-high-margin",
                machine_name="Setia City Convention Lobby #02",
                lat=3.1095,
                lng=101.4590,
                total_stockout_regret_rm=180.0,
                total_recommended_units=50,
                sku_demands={"SKU-SPARKLING": 50},
                unit_margin_by_sku_rm={"SKU-SPARKLING": 2.60},
            ),
        ],
    )

    result = optimize_combined_route(request)
    assert len(result.scarcity_shortages) == 1
    shortage = result.scarcity_shortages[0]
    assert shortage.sku_code == "SKU-SPARKLING"
    assert shortage.requested == 100
    assert shortage.available == 50
    assert shortage.allocated_to_top_sites == ["Setia City Convention Lobby #02"]

    top_stop = next(s for s in result.ordered_stops if s.machine_id == "vm-high-margin")
    assert top_stop.allocated_units_by_sku["SKU-SPARKLING"] == 50

    assert result.approval_evaluation.tier == "tier_2_owner_approval"
    assert result.approval_evaluation.auto_approved is False
    assert "WAREHOUSE_SHORTAGE_ORDER" in result.approval_evaluation.matched_rules


def test_route_optimizer_20_shah_alam_stops_deterministic_under_50ms() -> None:
    """Solves 20 Shah Alam stops deterministically in < 50 ms with zero C++ dependencies."""
    import time
    from app.ops.route_optimizer import optimize_combined_route
    from app.schemas.ops import RoutePlanRequest, RouteStopSignal

    stops = [
        RouteStopSignal(
            machine_id=f"vm-{idx:02d}",
            machine_name=f"Shah Alam Site #{idx:02d}",
            lat=3.0550 + (idx % 5) * 0.012,
            lng=101.4850 + (idx // 5) * 0.018,
            total_stockout_regret_rm=90.0 + idx * 5.0,
            health_downtime_risk_rm=280.0 if idx == 8 else 0.0,
            total_recommended_units=15,
            recommended_spare_part="1x RELAY-C12" if idx == 8 else None,
        )
        for idx in range(1, 21)
    ]
    request = RoutePlanRequest(depot_lat=3.0825, depot_lng=101.5590, stops=stops)

    start = time.perf_counter()
    first_run = optimize_combined_route(request, plan_id="deterministic-check")
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    second_run = optimize_combined_route(request, plan_id="deterministic-check")

    assert len(first_run.ordered_stops) == 20
    assert elapsed_ms < 50.0
    assert first_run.model_dump() == second_run.model_dump()


def test_routes_plan_and_approvals_decide_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    """POST /api/v1/ops/routes/plan and POST /api/v1/ops/approvals/decide work end-to-end."""
    owner_uuid = str(uuid4())
    machine_uuid = str(uuid4())

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "GET" and request.url.path == "/rest/v1/machines":
            return httpx.Response(200, json=[{"id": machine_uuid}])
        if request.method == "PATCH" and request.url.path == "/rest/v1/approvals":
            approval_filter = request.url.params.get("id", "")
            return httpx.Response(200, json=[{"id": approval_filter.removeprefix("eq."), "dispatch_plan_id": None}])
        if request.url.path.startswith("/rest/v1/"):
            return httpx.Response(201, json=[])
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda *args, **kwargs: real_async_client(transport=transport),
    )

    app = _build_ops_route_test_app()
    app.state.settings = Settings(
        app_env="test",
        supabase_url="https://example.supabase.co",
        supabase_service_role_key="test-service-role-key",
    )
    app.state.auth_http_client = real_async_client(transport=transport)

    plan_payload = {
        "depot_lat": 3.0825,
        "depot_lng": 101.5590,
        "save_for_approval": True,
        "stops": [
            {
                "machine_id": machine_uuid,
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

    with TestClient(app) as client:
        # Authenticated route plan persists and returns approval UUID
        plan_resp = client.post(
            "/api/v1/ops/routes/plan",
            headers={"Authorization": "Bearer valid.owner.jwt"},
            json=plan_payload,
        )
        assert plan_resp.status_code == 200
        plan_body = plan_resp.json()
        assert plan_body["prevented_emergency_cost_rm"] == 280.0
        assert plan_body["ordered_stops"][0]["is_bundled_repair"] is True
        approval_id = plan_body["approval_evaluation"]["plan_id"]

        # Unauthenticated decide request is rejected with 401
        unauth_decide = client.post(
            "/api/v1/ops/approvals/decide",
            json={"approval_id": approval_id, "decision": "approved"},
        )
        assert unauth_decide.status_code == 401

        # Authenticated 1-click approval succeeds and logs audit trail
        decide_resp = client.post(
            "/api/v1/ops/approvals/decide",
            headers={"Authorization": "Bearer valid.owner.jwt"},
            json={
                "approval_id": approval_id,
                "decision": "approved",
                "operator_note": "Approved relay bundle for Hospital Shah Alam #08",
            },
        )
        assert decide_resp.status_code == 200
        assert decide_resp.json() == {
            "approval_id": approval_id,
            "status": "approved",
            "audit_logged": True,
        }


def test_approvals_decide_unknown_or_foreign_id_returns_404_without_audit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An approval the owner does not have is reported as not found, and nothing is logged."""
    owner_uuid = str(uuid4())
    audit_writes: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner_uuid})
        if request.method == "PATCH" and request.url.path == "/rest/v1/approvals":
            return httpx.Response(200, json=[])  # no row matched this owner
        if request.url.path == "/rest/v1/audit_logs":
            audit_writes.append(request.method)
            return httpx.Response(201, json=[])
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda *args, **kwargs: real_async_client(transport=transport),
    )
    app = _build_ops_route_test_app()
    app.state.settings = Settings(
        app_env="test",
        supabase_url="https://example.supabase.co",
        supabase_service_role_key="test-service-role-key",
    )
    app.state.auth_http_client = real_async_client(transport=transport)

    with TestClient(app) as client:
        for approval_id in (str(uuid4()), "not-a-uuid"):
            response = client.post(
                "/api/v1/ops/approvals/decide",
                headers={"Authorization": "Bearer valid.owner.jwt"},
                json={"approval_id": approval_id, "decision": "approved"},
            )
            assert response.status_code == 404
            assert response.json()["error"]["code"] == "APPROVAL_NOT_FOUND"
            assert response.json()["error"]["message_ms"]
    assert audit_writes == []


# ---------------------------------------------------------------------------
# VEN-25: Independent edge-case, Tier-1 boundary, 2-Opt & bilingual 400/422 tests
# ---------------------------------------------------------------------------

OVERSIZED_REPEAT_COUNT: int = 20_000
TIER1_POLICY_LIMIT_RM: float = 350.0
SHAH_ALAM_DEPOT_LAT: float = 3.0825
SHAH_ALAM_DEPOT_LNG: float = 101.5590


def test_ingest_dex_rejects_oversized_and_malformed_files_with_bilingual_errors() -> None:
    """Reject oversized (> 500 KB) and malformed .DEX/.CSV uploads with 400/422 bilingual errors.

    Inputs: > 500 KB .DEX string, header-only .DEX, CSV missing sku_code, and incomplete JSON.
    Output: HTTP 400/422 responses and AppError with non-empty EN (`message`) and BM (`message_ms`).
    """
    from app.core.errors import AppError
    from app.ops.dex_parser import parse_audit_payload

    app = _build_ops_route_test_app()
    oversized_dex = (
        "ID1*VM-08*SANDEN-VRS40*0412*Hospital Shah Alam Main Lobby\n"
        + ("PA1*101*450*SKU-ICED-COFFEE*20\n" * OVERSIZED_REPEAT_COUNT)
    )

    with pytest.raises(AppError) as exc_info:
        parse_audit_payload(filename="huge_audit.dex", raw_content=oversized_dex)
    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "AUDIT_FILE_TOO_LARGE"
    assert exc_info.value.message
    assert exc_info.value.message_ms

    with TestClient(app) as client:
        # API schema enforces max_length=500_000 -> HTTP 422 bilingual envelope
        oversized_resp = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "huge_audit.dex", "raw_content": oversized_dex},
        )
        assert oversized_resp.status_code == 422
        oversized_err = oversized_resp.json()["error"]
        assert oversized_err["message"]
        assert oversized_err["message_ms"]

        # Malformed .DEX without PA1/EA1/EA2 segments -> HTTP 400 UNRECOGNIZED_DEX_PAYLOAD
        malformed_dex_resp = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "corrupt.dex", "raw_content": "ID1*VM-08*ONLY_HEADER\nZZ9*GARBAGE"},
        )
        assert malformed_dex_resp.status_code == 400
        dex_err = malformed_dex_resp.json()["error"]
        assert dex_err["code"] == "UNRECOGNIZED_DEX_PAYLOAD"
        assert dex_err["message"]
        assert dex_err["message_ms"]

        # Malformed .CSV missing required sku_code column -> HTTP 400 INVALID_CSV_COLUMNS
        malformed_csv_resp = client.post(
            "/api/v1/ops/ingest/dex",
            json={"filename": "bad_sales.csv", "raw_content": "machine_id,amount\nVM-04,45.00\n"},
        )
        assert malformed_csv_resp.status_code == 400
        csv_err = malformed_csv_resp.json()["error"]
        assert csv_err["code"] == "INVALID_CSV_COLUMNS"
        assert csv_err["message"]
        assert csv_err["message_ms"]

        # Missing required JSON fields -> HTTP 422 bilingual validation envelope
        validation_resp = client.post("/api/v1/ops/ingest/dex", json={"filename": "missing_body.dex"})
        assert validation_resp.status_code == 422
        val_err = validation_resp.json()["error"]
        assert val_err["message"]
        assert val_err["message_ms"]


def test_route_optimizer_2opt_reorders_crossed_shah_alam_stops() -> None:
    """Verify 2-Opt local search untangles crossed stops to cut total Shah Alam road distance (km).

    Inputs: 4 stops in zig-zag west-east-southwest-south order from Hicom-Glenmarie depot.
    Output: Reordered open tour with strictly lower road distance (km) than the crossed input sequence.
    """
    from app.ops.route_optimizer import _two_opt_improve, haversine_road_km, optimize_combined_route
    from app.schemas.ops import RoutePlanRequest, RouteStopSignal

    stops = [
        RouteStopSignal(
            machine_id="vm-west-far",
            machine_name="Setia Alam Mall #02",
            lat=3.1095,
            lng=101.4590,
            total_stockout_regret_rm=160.0,
            total_recommended_units=30,
        ),
        RouteStopSignal(
            machine_id="vm-east-near",
            machine_name="MSU Campus #05",
            lat=3.0785,
            lng=101.5525,
            total_stockout_regret_rm=150.0,
            total_recommended_units=30,
        ),
        RouteStopSignal(
            machine_id="vm-southwest-far",
            machine_name="Hospital Shah Alam #08",
            lat=3.0715,
            lng=101.4898,
            total_stockout_regret_rm=155.0,
            total_recommended_units=30,
        ),
        RouteStopSignal(
            machine_id="vm-south-near",
            machine_name="Seksyen 15 Hub #03",
            lat=3.0630,
            lng=101.5320,
            total_stockout_regret_rm=145.0,
            total_recommended_units=30,
        ),
    ]
    naive_open_km = 0.0
    prev_lat, prev_lng = SHAH_ALAM_DEPOT_LAT, SHAH_ALAM_DEPOT_LNG
    for stop in stops:
        naive_open_km += haversine_road_km(prev_lat, prev_lng, stop.lat, stop.lng)
        prev_lat, prev_lng = stop.lat, stop.lng

    # Verify _two_opt_improve untangles crossed tour [1, 2, 3, 4] directly
    coords = [(SHAH_ALAM_DEPOT_LAT, SHAH_ALAM_DEPOT_LNG)] + [(s.lat, s.lng) for s in stops]
    dist = [
        [haversine_road_km(coords[i][0], coords[i][1], coords[j][0], coords[j][1]) for j in range(len(coords))]
        for i in range(len(coords))
    ]
    untangled = _two_opt_improve([1, 2, 3, 4], dist)
    assert untangled != [1, 2, 3, 4]

    result = optimize_combined_route(
        RoutePlanRequest(depot_lat=SHAH_ALAM_DEPOT_LAT, depot_lng=SHAH_ALAM_DEPOT_LNG, stops=stops)
    )
    assert len(result.ordered_stops) == 4
    assert result.total_distance_km < round(naive_open_km, 2)
    ordered_ids = [stop.machine_id for stop in result.ordered_stops]
    assert ordered_ids.index("vm-east-near") < ordered_ids.index("vm-west-far")


def test_route_optimizer_edge_cases_empty_stops_and_zero_warehouse_stock() -> None:
    """Ensure empty stops (HTTP 422) and zero warehouse stock edge cases behave deterministically.

    Inputs: (1) POST /ops/routes/plan with `stops=[]`; (2) `warehouse_stock_by_sku={"SKU-SPARKLING": 0}`.
    Output: Bilingual HTTP 422 for empty stops, and 0 allocated units + Tier-2 escalation for zero stock.
    """
    from app.ops.route_optimizer import optimize_combined_route
    from app.schemas.ops import RoutePlanRequest, RouteStopSignal

    app = _build_ops_route_test_app()
    with TestClient(app) as client:
        empty_resp = client.post(
            "/api/v1/ops/routes/plan",
            json={"depot_lat": SHAH_ALAM_DEPOT_LAT, "depot_lng": SHAH_ALAM_DEPOT_LNG, "stops": []},
        )
        assert empty_resp.status_code == 422
        err = empty_resp.json()["error"]
        assert err["message"]
        assert err["message_ms"]

    zero_stock_result = optimize_combined_route(
        RoutePlanRequest(
            depot_lat=SHAH_ALAM_DEPOT_LAT,
            depot_lng=SHAH_ALAM_DEPOT_LNG,
            warehouse_stock_by_sku={"SKU-SPARKLING": 0},
            stops=[
                RouteStopSignal(
                    machine_id="vm-01",
                    machine_name="Avisena Hospital #01",
                    lat=3.0738,
                    lng=101.5183,
                    total_stockout_regret_rm=140.0,
                    total_recommended_units=40,
                    sku_demands={"SKU-SPARKLING": 40},
                    unit_margin_by_sku_rm={"SKU-SPARKLING": 2.40},
                )
            ],
        )
    )
    assert zero_stock_result.ordered_stops == []
    assert zero_stock_result.total_distance_km == 0.0
    assert zero_stock_result.estimated_travel_cost_rm == 0.0
    assert zero_stock_result.estimated_stop_cost_rm == 0.0
    assert len(zero_stock_result.scarcity_shortages) == 1
    assert zero_stock_result.scarcity_shortages[0].available == 0
    assert zero_stock_result.scarcity_shortages[0].requested == 40
    assert zero_stock_result.approval_evaluation.tier == "tier_2_owner_approval"
    assert zero_stock_result.approval_evaluation.auto_approved is False


def test_approval_policy_tier1_auto_vs_tier2_boundary_and_endpoint() -> None:
    """Verify Tier-1 auto-approval at <= RM 350.00 vs Tier-2 owner escalation above RM 350.00.

    Inputs: Plan costs at exact RM 350.00 boundary, RM 350.01 overage, and POST /ops/approvals/evaluate.
    Output: `tier_1_auto` (`auto_approved=True`) at <= RM 350.00 and `tier_2_owner_approval` above limit.
    """
    from app.ops.approval_policy import evaluate_approval_tier
    from app.schemas.ops import ApprovalEvaluationRequest

    boundary_ok = evaluate_approval_tier(
        ApprovalEvaluationRequest(
            plan_id="plan-tier1-350",
            estimated_cost_rm=TIER1_POLICY_LIMIT_RM,
            action_type="routine_restock",
            contains_warehouse_shortage=False,
            critical_health_flag=False,
        ),
        tier1_limit_rm=TIER1_POLICY_LIMIT_RM,
    )
    assert boundary_ok.tier == "tier_1_auto"
    assert boundary_ok.auto_approved is True
    assert "WITHIN_TIER1_AUTO_POLICY" in boundary_ok.matched_rules
    assert boundary_ok.owner_summary_en
    assert boundary_ok.owner_summary_ms

    over_limit = evaluate_approval_tier(
        ApprovalEvaluationRequest(
            plan_id="plan-tier2-351",
            estimated_cost_rm=TIER1_POLICY_LIMIT_RM + 0.01,
            action_type="routine_restock",
        ),
        tier1_limit_rm=TIER1_POLICY_LIMIT_RM,
    )
    assert over_limit.tier == "tier_2_owner_approval"
    assert over_limit.auto_approved is False
    assert "EXCEEDS_TIER1_COST_LIMIT" in over_limit.matched_rules

    app = _build_ops_route_test_app()
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/ops/approvals/evaluate",
            json={
                "plan_id": "plan-routine-180",
                "estimated_cost_rm": 180.0,
                "action_type": "routine_restock",
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["tier"] == "tier_1_auto"
        assert body["auto_approved"] is True


# ---------------------------------------------------------------------------
# VEN-35: Simulated 4-way Shah Alam fleet benchmark tests
# ---------------------------------------------------------------------------


def test_get_fleet_benchmark_returns_deterministic_4way_shah_alam_comparison() -> None:
    """Verify GET /api/v1/ops/benchmark returns 4 policies with simulated provenance and disclaimers.

    Inputs: HTTP GET /api/v1/ops/benchmark called twice to confirm determinism.
    Output: Provenance `simulated_shah_alam_benchmark`, EN/BM disclaimers, and VendraLoop beating baselines.
    """
    app = _build_ops_route_test_app()
    with TestClient(app) as client:
        first = client.get("/api/v1/ops/benchmark")
        second = client.get("/api/v1/ops/benchmark")

    assert first.status_code == 200
    body = first.json()
    assert body == second.json()
    assert body["provenance"] == "simulated_shah_alam_benchmark"
    assert "simulated" in body["disclaimer_en"].lower()
    assert "simulasi" in body["disclaimer_ms"].lower()

    policies = body["policies"]
    assert [row["policy_name"] for row in policies] == [
        "Fixed 3-Day Schedule",
        "Basic 30% Alerts",
        "Separate Refill & Repair",
        "VendraLoop Combined Plan",
    ]

    by_name = {row["policy_name"]: row for row in policies}
    fixed = by_name["Fixed 3-Day Schedule"]
    basic = by_name["Basic 30% Alerts"]
    separate = by_name["Separate Refill & Repair"]
    vendraloop = by_name["VendraLoop Combined Plan"]

    # Reactive baselines suffer emergency repairs; preventive policies eliminate them
    assert fixed["emergency_repairs"] >= 1
    assert basic["emergency_repairs"] >= 1
    assert separate["emergency_repairs"] == 0
    assert vendraloop["emergency_repairs"] == 0

    # VendraLoop Combined Plan cuts distance and total cost below separate refill/repair and baselines
    assert vendraloop["total_distance_km"] < separate["total_distance_km"]
    assert vendraloop["total_cost_rm"] < separate["total_cost_rm"]
    assert vendraloop["total_cost_rm"] < basic["total_cost_rm"]
    assert vendraloop["total_cost_rm"] < fixed["total_cost_rm"]
    assert vendraloop["automated_tasks_pct"] > 0.0


# ---------------------------------------------------------------------------
# VEN-35: Supabase 10-table RLS isolation & append-only audit_logs checks
# ---------------------------------------------------------------------------


def test_supabase_rls_policies_cover_all_10_tables_and_enforce_append_only_audit_logs() -> None:
    """Verify SQL migrations enable RLS on all 10 tables and keep audit_logs append-only.

    Inputs: supabase/migrations/202612010002_rls_policies.sql and 202612030001_grant_service_role.sql.
    Output: All 10 tables protected by `auth.uid() = owner_id`, grants include `service_role`, and no UPDATE/DELETE policy on `audit_logs`.
    """
    from pathlib import Path
    repo_root = Path(__file__).resolve().parents[2]
    rls_sql = (repo_root / "supabase" / "migrations" / "202612010002_rls_policies.sql").read_text(
        encoding="utf-8"
    )
    grant_sql = (
        repo_root / "supabase" / "migrations" / "202612030001_grant_service_role.sql"
    ).read_text(encoding="utf-8")

    expected_tables = (
        "machines",
        "slots",
        "sales_logs",
        "restock_logs",
        "health_issues",
        "dispatch_plans",
        "approvals",
        "audit_logs",
        "dex_uploads",
        "prediction_logs",
    )

    for table in expected_tables:
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in rls_sql
        assert f"public.{table}" in grant_sql

    assert "TO service_role;" in grant_sql
    assert "CREATE POLICY \"audit_logs_owner_select\" ON public.audit_logs" in rls_sql
    assert "CREATE POLICY \"audit_logs_owner_insert\" ON public.audit_logs" in rls_sql
    audit_policies = re.findall(
        r'CREATE POLICY\s+"[^"]+"\s+ON\s+public\.audit_logs[^;]*;',
        rls_sql,
        flags=re.IGNORECASE | re.DOTALL,
    )
    assert len(audit_policies) == 2
    for policy in audit_policies:
        assert "FOR UPDATE" not in policy
        assert "FOR DELETE" not in policy
        assert "FOR ALL" not in policy

