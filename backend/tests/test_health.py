"""Tests for application startup, health, readiness, and CORS headers."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_health_endpoint_returns_ok_and_request_id(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == "0.1.0-test"
    assert body["environment"] == "test"
    assert "X-Request-ID" in response.headers


def test_readiness_reports_unconfigured_db_and_artefacts_gracefully(tmp_path: Path) -> None:
    """When artefacts dir is empty and Supabase is unset, /ready degrades gracefully."""
    settings = Settings(
        app_env="test",
        supabase_url="",
        supabase_service_role_key="",
        model_artifacts_dir=str(tmp_path),
    )
    app = create_app(settings_override=settings)
    with TestClient(app) as local_client:
        response = local_client.get("/api/v1/ready")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ready"
        assert body["checks"]["configuration"]["status"] == "ready"
        assert body["checks"]["database"]["status"] == "unconfigured"
        assert body["checks"]["decision_engine_artefacts"]["status"] == "unconfigured"


def test_readiness_reports_trained_artefacts_ready(client: TestClient) -> None:
    """Default app client loads the trained LightGBM quantile artefacts cleanly."""
    response = client.get("/api/v1/ready")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["checks"]["decision_engine_artefacts"]["status"] == "ready"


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


def test_cors_normalizes_trailing_slash_for_vercel_and_local_origins() -> None:
    """Ensure trailing slashes in ALLOWED_ORIGINS never break browser CORS."""
    settings = Settings(
        app_env="production",
        allowed_origins="https://vendraloop.vercel.app/, http://localhost:5173/",
    )
    app = create_app(settings_override=settings)
    with TestClient(app) as local_client:
        for origin in ("https://vendraloop.vercel.app", "http://localhost:5173"):
            response = local_client.options(
                "/api/v1/health",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "GET",
                },
            )
            assert response.status_code == 200
            assert response.headers.get("access-control-allow-origin") == origin


def test_readiness_never_exposes_secrets_or_stack_traces() -> None:
    """Verify /api/v1/ready hides service-role secrets even when DB is unreachable."""
    fake_secret = "super-secret-service-role-key-do-not-leak"
    settings = Settings(
        app_env="production",
        supabase_url="http://127.0.0.1:1",
        supabase_service_role_key=fake_secret,
    )
    app = create_app(settings_override=settings)
    with TestClient(app) as local_client:
        response = local_client.get("/api/v1/ready")
        assert response.status_code == 200
        raw_body = response.text
        assert fake_secret not in raw_body
        assert "Traceback" not in raw_body
