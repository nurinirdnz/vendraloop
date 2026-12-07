"""Common health and readiness response schemas.

The error envelope is built in `app.core.errors`.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Liveness response returned by `GET /api/v1/health`."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    environment: str
    timestamp_utc: str


class ComponentCheck(BaseModel):
    """Readiness status for one backend dependency or subsystem."""

    status: Literal["ready", "unconfigured", "degraded"]
    detail: str


class ReadinessResponse(BaseModel):
    """Readiness report returned by `GET /api/v1/ready`."""

    status: Literal["ready", "degraded"]
    service: str
    version: str
    checks: dict[str, ComponentCheck]
