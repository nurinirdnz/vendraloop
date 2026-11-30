"""Tests for centralised validation, 404, 500 error safety, and approval policy."""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_not_found_returns_friendly_bilingual_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/nonexistent-endpoint")
    assert response.status_code == 404
    err = response.json()["error"]
    assert err["code"] == "NOT_FOUND"
    assert "couldn't find" in err["message"].lower()
    assert err["message_ms"]
    assert err["request_id"]


def test_validation_error_returns_422_without_traceback(client: TestClient) -> None:
    # current_stock > capacity must fail Pydantic validation cleanly.
    response = client.post(
        "/api/v1/decision/recommend",
        json={
            "machine_id": "vm-01",
            "slots": [
                {
                    "sku_code": "DRINK-01",
                    "product_name": "Iced Coffee",
                    "capacity": 10,
                    "current_stock": 15,
                    "wholesale_cost_rm": 2.0,
                    "retail_price_rm": 4.5,
                }
            ],
        },
    )
    assert response.status_code == 422
    err = response.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert len(err["details"]) >= 1


def test_unhandled_server_error_never_leaks_internal_details(test_settings: Settings) -> None:
    app = create_app(settings_override=test_settings)
    boom_router = APIRouter()

    @boom_router.get("/api/v1/_test_boom")
    async def trigger_boom() -> None:
        raise RuntimeError("SECRET_DB_PASSWORD_SHOULD_NEVER_APPEAR")

    app.include_router(boom_router)

    with TestClient(app, raise_server_exceptions=False) as local_client:
        response = local_client.get("/api/v1/_test_boom")

    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "SECRET_DB_PASSWORD" not in response.text


def test_approval_policy_classifies_tier1_and_tier2_correctly(client: TestClient) -> None:
    tier1 = client.post(
        "/api/v1/ops/approvals/evaluate",
        json={
            "plan_id": "plan-001",
            "action_type": "routine_restock",
            "estimated_cost_rm": 180.0,
            "contains_warehouse_shortage": False,
            "critical_health_flag": False,
        },
    )
    assert tier1.status_code == 200
    assert tier1.json()["tier"] == "tier_1_auto"
    assert tier1.json()["auto_approved"] is True

    tier2 = client.post(
        "/api/v1/ops/approvals/evaluate",
        json={
            "plan_id": "plan-002",
            "action_type": "scarcity_po",
            "estimated_cost_rm": 420.0,
            "contains_warehouse_shortage": True,
            "critical_health_flag": False,
        },
    )
    assert tier2.status_code == 200
    assert tier2.json()["tier"] == "tier_2_owner_approval"
    assert tier2.json()["auto_approved"] is False
    assert "EXCEEDS_TIER1_COST_LIMIT" in tier2.json()["matched_rules"]
