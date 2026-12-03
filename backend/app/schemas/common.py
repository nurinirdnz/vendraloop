"""Common health, readiness, and error envelope schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ErrorDetailValue = str | int | float | bool | None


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


class ErrorBody(BaseModel):
    """Structured user-safe error payload returned on failed API requests."""

    code: str
    message: str
    message_ms: str
    request_id: str
    details: list[dict[str, ErrorDetailValue]] = Field(default_factory=list)


class ErrorResponse(BaseModel):
    """Top-level error response envelope."""

    error: ErrorBody
