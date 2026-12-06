"""Application settings loaded and validated from environment variables."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime configuration for the VendraLoop backend service.

    Reads values from environment variables and an optional local `.env` file.
    Validates origins, numeric bounds, and safe defaults before startup.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        protected_namespaces=("settings_",),
    )

    app_name: str = "VendraLoop API"
    app_env: Literal["development", "test", "staging", "production"] = "development"
    app_version: str = "0.1.0"
    api_v1_prefix: str = "/api/v1"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Server-side Supabase settings; optional in local/test runs without live DB.
    supabase_url: str = ""
    supabase_service_role_key: str = ""

    # Phone (Web Push) alerts. The private key and secret stay on the server;
    # the matching public key goes to the web app as VITE_VAPID_PUBLIC_KEY.
    vapid_private_key: str = ""
    vapid_subject: str = ""  # contact for push services, e.g. "mailto:team@example.com"
    push_dispatch_secret: str = ""  # sent by the scheduler in the X-Dispatch-Secret header

    # Decision engine settings with explicit units and business bounds.
    model_artifacts_dir: str = "../ml/artifacts"
    model_version: str = "v0.1-cold-start"
    cold_start_min_days: int = Field(default=14, ge=1, le=90)
    # Busiest last-7-day average (units/day) the trained model is trusted for. Its public
    # training data was 95% zero-sale days: 5,543 rows averaged 0.5-1.5 a day but only 382
    # averaged 1.5-2.5 and 11 averaged over 4, so above this it predicts about 0 whatever
    # the real sales. Busier slots use the starter estimate built from their own sales.
    model_max_recent_daily_mean: float = Field(default=1.5, gt=0.0)
    default_overage_cost_ratio: float = Field(default=0.15, gt=0.0, lt=1.0)
    tier1_approval_limit_rm: float = Field(default=350.0, ge=0.0)

    @field_validator("api_v1_prefix")
    @classmethod
    def validate_api_prefix(cls, value: str) -> str:
        """Ensure the API prefix starts with a forward slash and omits trailing slash."""
        cleaned = value.strip()
        if not cleaned.startswith("/"):
            raise ValueError("API_V1_PREFIX must start with '/'.")
        return cleaned.rstrip("/") or "/api/v1"

    @property
    def cors_origins(self) -> list[str]:
        """Parse comma-separated CORS origins and strip trailing slashes."""
        return [
            origin.strip().rstrip("/")
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]

    @property
    def is_supabase_configured(self) -> bool:
        """Return True when both Supabase URL and service-role key are provided."""
        return bool(self.supabase_url.strip() and self.supabase_service_role_key.strip())

    @property
    def is_push_configured(self) -> bool:
        """Return True when phone alerts can be sent (Supabase, VAPID key and secret all set)."""
        return bool(
            self.is_supabase_configured
            and self.vapid_private_key.strip()
            and self.vapid_subject.strip()
            and self.push_dispatch_secret.strip()
        )

    @property
    def resolved_artifacts_path(self) -> Path:
        """Resolve the model artefacts directory relative to the backend root."""
        raw = Path(self.model_artifacts_dir)
        if raw.is_absolute():
            return raw
        backend_root = Path(__file__).resolve().parents[2]
        return (backend_root / raw).resolve()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance for application runtime."""
    return Settings()
