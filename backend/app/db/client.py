"""Supabase PostgreSQL REST client wrapper with safe local test-double support."""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from typing import Protocol

import httpx

from app.core.config import Settings

logger = logging.getLogger("vendraloop.db")

HEALTH_PROBE_TIMEOUT_SECONDS = 3.0


def is_valid_uuid(value: str | None) -> bool:
    """Return True only when `value` is a syntactically valid RFC 4122 UUID."""
    if not value or not isinstance(value, str):
        return False
    try:
        uuid.UUID(value.strip())
        return True
    except ValueError:
        return False


MACHINE_OWNERSHIP_TIMEOUT_SECONDS = 3.0


async def owns_machine(
    settings: Settings,
    *,
    owner_id: str,
    machine_id: str,
    http_client: httpx.AsyncClient | None = None,
) -> bool:
    """Return True only when `machine_id` is one of `owner_id`'s machines.

    Used before writing with the service-role key (which skips row security), so a
    caller can never attach rows to another owner's machine. Fails closed: a
    non-UUID id, a refused lookup or a network error all return False. Without
    Supabase (local offline mode) there is no machines table, so it returns True.
    """
    if not (is_valid_uuid(owner_id) and is_valid_uuid(machine_id)):
        return False
    if not settings.is_supabase_configured:
        return True

    key = settings.supabase_service_role_key
    url = (
        f"{settings.supabase_url.rstrip('/')}/rest/v1/machines"
        f"?select=id&id=eq.{machine_id.strip()}&owner_id=eq.{owner_id.strip()}"
    )
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    try:
        if http_client is not None:
            response = await http_client.get(
                url, headers=headers, timeout=MACHINE_OWNERSHIP_TIMEOUT_SECONDS
            )
        else:
            async with httpx.AsyncClient(timeout=MACHINE_OWNERSHIP_TIMEOUT_SECONDS) as client:
                response = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        logger.warning(
            "machine_ownership_lookup_failed",
            extra={"extra_fields": {"error_type": type(exc).__name__}},
        )
        return False
    if response.status_code >= 400:
        return False
    rows = response.json()
    return isinstance(rows, list) and len(rows) == 1


@dataclass
class PredictionLogRecord:
    """One recorded inference row stored in `prediction_logs`."""

    prediction_log_id: str
    machine_id: str
    sku_code: str
    model_version: str
    inference_mode: str
    censoring_adjusted: bool
    predicted_daily_p50: float
    predicted_daily_p80: float
    predicted_daily_p90: float
    predicted_days_left: float
    inference_latency_ms: float
    actual_observed_units: float | None = None
    owner_id: str | None = None


class PredictionLogRepository(Protocol):
    """Storage interface for writing and reading prediction monitoring logs."""

    @property
    def backend_name(self) -> str: ...

    async def save_records(self, records: list[PredictionLogRecord]) -> None: ...

    async def list_records(self, limit: int = 500) -> list[PredictionLogRecord]: ...


class InMemoryPredictionLogRepository:
    """In-memory repository used safely during local development and automated tests."""

    def __init__(self) -> None:
        self._records: list[PredictionLogRecord] = []

    @property
    def backend_name(self) -> str:
        """Identify this storage adapter in readiness and monitoring payloads."""
        return "in_memory"

    async def save_records(self, records: list[PredictionLogRecord]) -> None:
        """Append prediction log records in memory."""
        self._records.extend(records)

    async def list_records(self, limit: int = 500) -> list[PredictionLogRecord]:
        """Return the most recent in-memory prediction records."""
        return list(self._records[-limit:])


@dataclass
class SupabaseDatabaseClient:
    """Lightweight server-side client for Supabase PostgREST operations.

    Uses `SUPABASE_SERVICE_ROLE_KEY` strictly on the server for health probing
    and writing `prediction_logs`. Never exposes credentials in logs or errors.
    """

    settings: Settings
    _fallback_repo: InMemoryPredictionLogRepository = field(
        default_factory=InMemoryPredictionLogRepository
    )

    @property
    def is_configured(self) -> bool:
        """Return True when Supabase server credentials are configured."""
        return self.settings.is_supabase_configured

    @property
    def backend_name(self) -> str:
        """Return active storage backend name (`supabase` or `in_memory`)."""
        return "supabase" if self.is_configured else self._fallback_repo.backend_name

    def _headers(self) -> dict[str, str]:
        """Build authenticated headers for server-side Supabase REST calls."""
        key = self.settings.supabase_service_role_key
        return {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal",
        }

    async def check_connection(self) -> tuple[str, str]:
        """Probe Supabase REST connectivity without throwing uncaught errors.

        Returns `(status, detail)` where status is `ready`, `unconfigured`, or `degraded`.
        """
        if not self.is_configured:
            return (
                "unconfigured",
                "Supabase credentials are not set; running with in-memory test store.",
            )

        probe_url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/"
        try:
            async with httpx.AsyncClient(timeout=HEALTH_PROBE_TIMEOUT_SECONDS) as client:
                response = await client.get(probe_url, headers=self._headers())
            if response.status_code < 500:
                return ("ready", "Supabase REST endpoint is reachable.")
            return ("degraded", f"Supabase probe returned HTTP {response.status_code}.")
        except httpx.HTTPError as exc:
            logger.warning(
                "supabase_health_probe_failed",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return ("degraded", "Could not reach Supabase REST endpoint.")

    async def save_records(self, records: list[PredictionLogRecord]) -> None:
        """Persist prediction logs to Supabase or fall back to in-memory storage.

        Validates that `machine_id` is a real UUID before inserting into
        Supabase `prediction_logs` (`UUID NOT NULL REFERENCES machines(id)`),
        skipping stateless preview IDs (e.g. `"VM-04"`) safely without causing
        PostgreSQL `22P02` errors. Includes `owner_id` when a valid UUID is
        supplied so Supabase RLS policies scope visibility cleanly.
        """
        if not records:
            return
        if not self.is_configured:
            await self._fallback_repo.save_records(records)
            return

        valid_records = [rec for rec in records if is_valid_uuid(rec.machine_id)]
        skipped_count = len(records) - len(valid_records)
        if skipped_count > 0:
            logger.info(
                "prediction_log_skipped_non_uuid",
                extra={"extra_fields": {"skipped_count": skipped_count}},
            )
        if not valid_records:
            return

        endpoint = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/prediction_logs"
        rows: list[dict[str, object]] = []
        for rec in valid_records:
            row: dict[str, object] = {
                "machine_id": rec.machine_id.strip(),
                "sku_code": rec.sku_code,
                "model_version": rec.model_version,
                "inference_mode": rec.inference_mode,
                "censoring_adjusted": rec.censoring_adjusted,
                "predicted_daily_p50": rec.predicted_daily_p50,
                "predicted_daily_p80": rec.predicted_daily_p80,
                "predicted_daily_p90": rec.predicted_daily_p90,
                "predicted_days_left": rec.predicted_days_left,
                "inference_latency_ms": rec.inference_latency_ms,
                "actual_observed_units": rec.actual_observed_units,
            }
            if is_valid_uuid(rec.owner_id):
                row["owner_id"] = rec.owner_id.strip() if rec.owner_id else None
            rows.append(row)

        try:
            async with httpx.AsyncClient(timeout=HEALTH_PROBE_TIMEOUT_SECONDS) as client:
                response = await client.post(endpoint, headers=self._headers(), json=rows)
            if response.status_code >= 400:
                logger.warning(
                    "prediction_log_supabase_insert_failed",
                    extra={"extra_fields": {"status_code": response.status_code}},
                )
        except httpx.HTTPError as exc:
            logger.warning(
                "prediction_log_supabase_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )

    async def list_records(self, limit: int = 500) -> list[PredictionLogRecord]:
        """Fetch recent prediction logs from in-memory store or Supabase."""
        if not self.is_configured:
            return await self._fallback_repo.list_records(limit=limit)

        endpoint = (
            f"{self.settings.supabase_url.rstrip('/')}/rest/v1/prediction_logs"
            f"?select=*&order=created_at.desc&limit={limit}"
        )
        try:
            async with httpx.AsyncClient(timeout=HEALTH_PROBE_TIMEOUT_SECONDS) as client:
                response = await client.get(endpoint, headers=self._headers())
            if response.status_code >= 400:
                return []
            data = response.json()
            return [
                PredictionLogRecord(
                    prediction_log_id=str(item.get("id", "")),
                    machine_id=str(item.get("machine_id", "")),
                    sku_code=str(item.get("sku_code", "")),
                    model_version=str(item.get("model_version", "")),
                    inference_mode=str(item.get("inference_mode", "cold_start_prior")),
                    censoring_adjusted=bool(item.get("censoring_adjusted", False)),
                    predicted_daily_p50=float(item.get("predicted_daily_p50", 0.0)),
                    predicted_daily_p80=float(item.get("predicted_daily_p80", 0.0)),
                    predicted_daily_p90=float(item.get("predicted_daily_p90", 0.0)),
                    predicted_days_left=float(item.get("predicted_days_left", 0.0)),
                    inference_latency_ms=float(item.get("inference_latency_ms", 0.0)),
                    actual_observed_units=item.get("actual_observed_units"),
                )
                for item in data
            ]
        except (httpx.HTTPError, ValueError):
            return []
