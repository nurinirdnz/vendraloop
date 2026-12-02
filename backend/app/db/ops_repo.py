"""Supabase PostgREST persistence helpers for operational endpoints (VEN-19)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Literal, Optional

import httpx

from app.core.config import Settings
from app.db.client import is_valid_uuid
from app.schemas.ops import DetectedHealthFault, DexIngestResponse

logger = logging.getLogger("vendraloop.ops_repo")

POSTGREST_TIMEOUT_SECONDS: float = 4.0

DbIssueType = Literal["cooling", "coil_jam", "payment", "power", "other"]
DbSeverity = Literal["low", "moderate", "high", "critical"]


def _map_event_to_issue_type(event_code: str) -> DbIssueType:
    """Map rule-engine event code to PostgreSQL `health_issues.issue_type` enum."""
    upper = event_code.upper()
    if "COOLING" in upper or "TEMP" in upper or "COMPRESSOR" in upper:
        return "cooling"
    if "COIL" in upper or "JAM" in upper:
        return "coil_jam"
    if "PAYMENT" in upper or "QR" in upper or "CASH" in upper:
        return "payment"
    if "POWER" in upper:
        return "power"
    return "other"


def _map_fault_severity(severity: str) -> DbSeverity:
    """Map API fault severity (`watch`/`warning`/`critical`) to DB `health_issues.severity`."""
    mapping: dict[str, DbSeverity] = {
        "watch": "low",
        "warning": "high",
        "critical": "critical",
    }
    return mapping.get(severity, "moderate")


@dataclass
class OpsRepository:
    """Repository for persisting .DEX/.CSV ingestions, slot updates, and health issues."""

    settings: Settings
    _memory_uploads: list[dict[str, object]] = field(default_factory=list)

    def _headers(self) -> dict[str, str]:
        """Build server-side Supabase PostgREST headers."""
        key = self.settings.supabase_service_role_key
        return {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal",
        }

    async def persist_dex_ingest(
        self,
        *,
        owner_id: str,
        machine_id: Optional[str],
        ingest_result: DexIngestResponse,
    ) -> bool:
        """Persist parsed audit summary, slot stock updates, and detected health issues.

        Args:
            owner_id: Verified Supabase owner UUID from `auth.py`.
            machine_id: Optional machine UUID (non-UUID preview codes are stored in summary only).
            ingest_result: Structured output returned by `parse_audit_payload`.

        Returns:
            True when persistence succeeded (or stored in local test memory), False on HTTP error.
        """
        valid_machine_uuid = machine_id.strip() if (machine_id and is_valid_uuid(machine_id)) else None

        upload_row: dict[str, object] = {
            "owner_id": owner_id,
            "machine_id": valid_machine_uuid,
            "filename": ingest_result.machine_code,
            "file_format": ingest_result.file_format,
            "record_count": len(ingest_result.parsed_slots),
            "warning_count": len(ingest_result.warnings),
            "parsed_summary": {
                "machine_code": ingest_result.machine_code,
                "machine_name": ingest_result.machine_name,
                "slot_count": len(ingest_result.parsed_slots),
                "fault_count": len(ingest_result.detected_faults),
            },
        }

        if not self.settings.is_supabase_configured:
            self._memory_uploads.append(upload_row)
            return True

        base_url = self.settings.supabase_url.rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=POSTGREST_TIMEOUT_SECONDS) as client:
                # 1. Record upload metadata in `dex_uploads`
                upload_resp = await client.post(
                    f"{base_url}/rest/v1/dex_uploads",
                    headers=self._headers(),
                    json=upload_row,
                )
                if upload_resp.status_code >= 400:
                    logger.warning(
                        "dex_upload_insert_failed",
                        extra={"extra_fields": {"status_code": upload_resp.status_code}},
                    )
                    return False

                # 2. Update slot stock levels if valid machine UUID and estimated_stock exist
                if valid_machine_uuid:
                    await self._sync_machine_slots(
                        client=client,
                        base_url=base_url,
                        owner_id=owner_id,
                        machine_id=valid_machine_uuid,
                        ingest_result=ingest_result,
                    )
                    await self._insert_health_issues(
                        client=client,
                        base_url=base_url,
                        owner_id=owner_id,
                        machine_id=valid_machine_uuid,
                        faults=ingest_result.detected_faults,
                    )

                # 3. Append immutable audit trail entry
                audit_row = {
                    "owner_id": owner_id,
                    "actor": "dex_ingest",
                    "event_type": f"{ingest_result.file_format}_audit_ingested",
                    "summary": (
                        f"Ingested {ingest_result.file_format.upper()} audit for "
                        f"{ingest_result.machine_code} ({len(ingest_result.parsed_slots)} slots, "
                        f"{len(ingest_result.detected_faults)} faults)."
                    ),
                    "payload": {
                        "machine_code": ingest_result.machine_code,
                        "slots": len(ingest_result.parsed_slots),
                        "faults": [f.event_code for f in ingest_result.detected_faults],
                    },
                }
                await client.post(
                    f"{base_url}/rest/v1/audit_logs",
                    headers=self._headers(),
                    json=audit_row,
                )
            return True
        except httpx.HTTPError as exc:
            logger.warning(
                "dex_ingest_persist_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return False

    async def _sync_machine_slots(
        self,
        *,
        client: httpx.AsyncClient,
        base_url: str,
        owner_id: str,
        machine_id: str,
        ingest_result: DexIngestResponse,
    ) -> None:
        """Update existing `slots.current_stock` rows safely within [0, capacity]."""
        slots_resp = await client.get(
            f"{base_url}/rest/v1/slots?select=id,selection_code,sku_code,capacity"
            f"&machine_id=eq.{machine_id}&owner_id=eq.{owner_id}",
            headers=self._headers(),
        )
        if slots_resp.status_code >= 400:
            return

        existing_slots = slots_resp.json()
        by_selection = {
            str(row.get("selection_code", "")).upper(): row for row in existing_slots
        }

        for parsed in ingest_result.parsed_slots:
            if parsed.estimated_stock is None:
                continue
            existing = by_selection.get(parsed.selection_code.upper())
            if not existing:
                continue
            capacity = int(existing.get("capacity", 20))
            bounded_stock = max(0, min(parsed.estimated_stock, capacity))
            slot_id = existing.get("id")
            if slot_id:
                await client.patch(
                    f"{base_url}/rest/v1/slots?id=eq.{slot_id}&owner_id=eq.{owner_id}",
                    headers=self._headers(),
                    json={"current_stock": bounded_stock},
                )

    async def _insert_health_issues(
        self,
        *,
        client: httpx.AsyncClient,
        base_url: str,
        owner_id: str,
        machine_id: str,
        faults: list[DetectedHealthFault],
    ) -> None:
        """Insert open health_issues rows for detected rule-based faults."""
        if not faults:
            return
        rows = [
            {
                "owner_id": owner_id,
                "machine_id": machine_id,
                "issue_type": _map_event_to_issue_type(fault.event_code),
                "severity": _map_fault_severity(fault.severity),
                "status": "open",
                "description": fault.summary_en,
                "recommended_part_code": fault.recommended_spare_part,
            }
            for fault in faults
        ]
        await client.post(
            f"{base_url}/rest/v1/health_issues",
            headers=self._headers(),
            json=rows,
        )
