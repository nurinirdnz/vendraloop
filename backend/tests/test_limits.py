"""Request size limit, rate limit and production API-docs tests."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.limits import BodySizeLimitMiddleware, RateLimitMiddleware, client_key
from app.main import create_app


def _echo_app(max_bytes: int | None = None, max_requests: int | None = None) -> FastAPI:
    """Tiny app with the limit middleware, so tests need no model or database."""
    app = FastAPI()

    @app.post("/api/v1/decision/recommend")
    async def recommend(payload: dict[str, str]) -> dict[str, int]:
        return {"size": len(payload.get("text", ""))}

    @app.post("/api/v1/other")
    async def other() -> dict[str, bool]:
        return {"ok": True}

    if max_requests is not None:
        app.add_middleware(RateLimitMiddleware, max_requests=max_requests, window_seconds=60.0)
    if max_bytes is not None:
        app.add_middleware(BodySizeLimitMiddleware, max_bytes=max_bytes)
    return app


def test_body_within_limit_is_accepted() -> None:
    client = TestClient(_echo_app(max_bytes=1_000))
    response = client.post("/api/v1/decision/recommend", json={"text": "a" * 100})
    assert response.status_code == 200
    assert response.json() == {"size": 100}


def test_declared_oversized_body_is_refused_with_413() -> None:
    client = TestClient(_echo_app(max_bytes=1_000))
    response = client.post("/api/v1/decision/recommend", json={"text": "a" * 5_000})
    assert response.status_code == 413
    error = response.json()["error"]
    assert error["code"] == "REQUEST_TOO_LARGE"
    assert error["message_ms"]


def test_streamed_oversized_body_without_length_is_refused() -> None:
    """A chunked body with no Content-Length is still counted and refused."""
    client = TestClient(_echo_app(max_bytes=1_000))

    def chunks():
        for _ in range(10):
            yield b"x" * 500

    response = client.post(
        "/api/v1/decision/recommend",
        content=chunks(),
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 413


def test_rate_limit_returns_429_after_the_allowance() -> None:
    client = TestClient(_echo_app(max_requests=3))
    statuses = [
        client.post("/api/v1/decision/recommend", json={"text": "a"}).status_code for _ in range(4)
    ]
    assert statuses == [200, 200, 200, 429]
    assert client.post("/api/v1/decision/recommend", json={"text": "a"}).json()["error"]["code"] == (
        "TOO_MANY_REQUESTS"
    )


def test_rate_limit_counts_each_client_separately() -> None:
    client = TestClient(_echo_app(max_requests=1))
    first = client.post("/api/v1/decision/recommend", json={"text": "a"}, headers={"x-forwarded-for": "1.1.1.1"})
    second = client.post("/api/v1/decision/recommend", json={"text": "a"}, headers={"x-forwarded-for": "2.2.2.2"})
    assert (first.status_code, second.status_code) == (200, 200)


def test_rate_limit_skips_other_endpoints() -> None:
    client = TestClient(_echo_app(max_requests=1))
    statuses = [client.post("/api/v1/other").status_code for _ in range(3)]
    assert statuses == [200, 200, 200]


def test_client_key_uses_first_forwarded_address() -> None:
    scope = {"headers": [(b"x-forwarded-for", b"9.9.9.9, 10.0.0.1")], "client": ("10.0.0.2", 1)}
    assert client_key(scope) == "9.9.9.9"
    assert client_key({"headers": [], "client": ("10.0.0.2", 1)}) == "10.0.0.2"


def test_api_docs_are_hidden_in_production() -> None:
    settings = Settings(app_env="production", model_artifacts_dir="../ml/artifacts")
    with TestClient(create_app(settings_override=settings)) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404
        assert client.get("/api/v1/health").status_code == 200


def test_api_docs_stay_available_in_development() -> None:
    settings = Settings(app_env="development", model_artifacts_dir="../ml/artifacts")
    with TestClient(create_app(settings_override=settings)) as client:
        assert client.get("/docs").status_code == 200
