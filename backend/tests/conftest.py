"""Shared pytest fixtures for VendraLoop backend and ML tests."""

from __future__ import annotations

from typing import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture()
def test_settings() -> Settings:
    """Return isolated test settings with no external Supabase credentials."""
    return Settings(
        app_env="test",
        app_version="0.1.0-test",
        allowed_origins="http://localhost:5173",
        supabase_url="",
        supabase_service_role_key="",
        model_artifacts_dir="../ml/artifacts",
    )


@pytest.fixture()
def client(test_settings: Settings) -> Iterator[TestClient]:
    """Provide a FastAPI TestClient with lifespan hooks executed."""
    application = create_app(settings_override=test_settings)
    with TestClient(application, raise_server_exceptions=False) as test_client:
        yield test_client
