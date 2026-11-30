"""Tests for application startup, health, readiness, and CORS headers."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_health_endpoint_returns_ok_and_request_id(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == "0.1.0-test"
    assert body["environment"] == "test"
    assert "X-Request-ID" in response.headers


def test_readiness_reports_unconfigured_db_and_artefacts_gracefully(client: TestClient) -> None:
    response = client.get("/api/v1/ready")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["checks"]["configuration"]["status"] == "ready"
    assert body["checks"]["database"]["status"] == "unconfigured"
    assert body["checks"]["decision_engine_artefacts"]["status"] == "unconfigured"


def test_cors_allows_configured_frontend_origin(client: TestClient) -> None:
    response = client.options(
        "/api/v1/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"
