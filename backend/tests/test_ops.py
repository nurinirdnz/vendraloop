"""Unit and API tests for VendraLoop operational modules and JWT auth."""

from __future__ import annotations

import logging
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
