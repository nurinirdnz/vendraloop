"""Supabase PostgREST persistence helpers for operational endpoints (VEN-19 & VEN-22)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Literal, Optional
from uuid import uuid4

import httpx

from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError
from app.db.client import is_valid_uuid
from app.schemas.ops import (
    ApprovalDecisionResponse,
    DetectedHealthFault,
    DexIngestResponse,
    RoutePlanResponse,
)

logger = logging.getLogger("vendraloop.ops_repo")

POSTGREST_TIMEOUT_SECONDS: float = 4.0

# Note saved on an older waiting plan when a newer plan replaces it.
REPLACED_PLAN_NOTE: str = "Replaced by a newer plan"
REPLACED_PLAN_SUMMARY: str = "Older waiting plan closed because a newer plan replaced it."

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


def _approval_not_found() -> AppError:
    """404 for an approval id that is unknown or belongs to another owner."""
    return AppError(
        code="APPROVAL_NOT_FOUND",
        status_code=status.HTTP_404_NOT_FOUND,
        message="We couldn't find this plan. It may have been replaced or removed.",
        message_ms="Kami tidak dapat mencari pelan ini. Ia mungkin telah diganti atau dibuang.",
    )


def _approval_not_saved() -> AppError:
    """503 when the decision could not be saved, so the app never shows a false success."""
    return AppError(
        code="APPROVAL_NOT_SAVED",
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        message="Your decision was not saved. Please try again.",
        message_ms="Keputusan anda tidak disimpan. Sila cuba lagi.",
    )


@dataclass(frozen=True)
class DexSaveResult:
    """Outcome of saving an audit file to one machine.

    `slots_updated` is None when no stock count could be applied (offline mode, or
    the machine's slots could not be read), so the page never claims stock was
    updated when it was not. `unmatched_slot_codes` are file slots the machine lacks.
    """

    saved: bool
    slots_updated: Optional[int] = None
    unmatched_slot_codes: list[str] = field(default_factory=list)


@dataclass
class OpsRepository:
    """Repository for persisting .DEX/.CSV ingestions, route plans, approvals, and audit logs."""

    settings: Settings
    _memory_uploads: list[dict[str, object]] = field(default_factory=list)
    _memory_approvals: dict[str, dict[str, object]] = field(default_factory=dict)
    _memory_audit_logs: list[dict[str, object]] = field(default_factory=list)

    def _headers(self, *, prefer: str = "return=minimal") -> dict[str, str]:
        """Build server-side Supabase PostgREST headers."""
        key = self.settings.supabase_service_role_key
        return {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": prefer,
        }

    async def persist_dex_ingest(
        self,
        *,
        owner_id: str,
        machine_id: Optional[str],
        ingest_result: DexIngestResponse,
    ) -> DexSaveResult:
        """Persist parsed audit summary, slot stock updates, and detected health issues.

        Returns how many slots were updated and which file slot codes the machine
        does not have. The caller must have checked that `machine_id` is the owner's.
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
            return DexSaveResult(saved=True)

        base_url = self.settings.supabase_url.rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=POSTGREST_TIMEOUT_SECONDS) as client:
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
                    return DexSaveResult(saved=False)

                slots_updated: Optional[int] = None
                unmatched_slot_codes: list[str] = []
                if valid_machine_uuid:
                    slots_updated, unmatched_slot_codes = await self._sync_machine_slots(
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
            return DexSaveResult(
                saved=True,
                slots_updated=slots_updated,
                unmatched_slot_codes=unmatched_slot_codes,
            )
        except httpx.HTTPError as exc:
            logger.warning(
                "dex_ingest_persist_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return DexSaveResult(saved=False)

    async def persist_route_plan(
        self,
        *,
        owner_id: str,
        plan_response: RoutePlanResponse,
    ) -> str:
        """Persist generated dispatch plan, approval card, and audit trail entry.

        A newer plan replaces older ones: the owner's earlier waiting (`pending`)
        approvals are closed first, with an audit line each, so the inbox shows
        one waiting plan at a time.

        Returns:
            The persisted `approval_id` (UUID from Supabase or generated UUID in offline mode).
        """
        approval_eval = plan_response.approval_evaluation
        total_cost_rm = round(
            plan_response.estimated_travel_cost_rm + plan_response.estimated_stop_cost_rm,
            2,
        )
        is_auto = approval_eval.auto_approved
        approval_status = "approved" if is_auto else "pending"
        plan_status = "approved" if is_auto else "pending_approval"

        if plan_response.scarcity_shortages:
            action_type = "scarcity_po"
        elif any(s.is_bundled_repair for s in plan_response.ordered_stops):
            action_type = "maintenance_bundle"
        else:
            action_type = "routine_restock"

        if not self.settings.is_supabase_configured:
            for record in self._memory_approvals.values():
                if record.get("owner_id") == owner_id and record.get("status") == "pending":
                    record["status"] = "rejected"
                    record["operator_note"] = REPLACED_PLAN_NOTE
                    self._memory_audit_logs.append(
                        {
                            "owner_id": owner_id,
                            "actor": "system_auto",
                            "event_type": "approval_replaced",
                            "summary": REPLACED_PLAN_SUMMARY,
                            "payload": {"approval_id": record.get("id")},
                        }
                    )
            approval_id = str(uuid4())
            self._memory_approvals[approval_id] = {
                "id": approval_id,
                "owner_id": owner_id,
                "action_type": action_type,
                "estimated_cost_rm": total_cost_rm,
                "status": approval_status,
                "matched_rules": approval_eval.matched_rules,
                "owner_summary_en": approval_eval.owner_summary_en,
                "owner_summary_ms": approval_eval.owner_summary_ms,
            }
            self._memory_audit_logs.append(
                {
                    "owner_id": owner_id,
                    "actor": "system_auto" if is_auto else "owner",
                    "event_type": "route_plan_created",
                    "summary": (
                        f"Created {approval_eval.tier} route plan with "
                        f"{len(plan_response.ordered_stops)} stop(s) (RM {total_cost_rm:.2f})."
                    ),
                    "payload": {
                        "approval_id": approval_id,
                        "tier": approval_eval.tier,
                        "stops": len(plan_response.ordered_stops),
                    },
                }
            )
            return approval_id

        base_url = self.settings.supabase_url.rstrip("/")
        dispatch_plan_id = str(uuid4())
        approval_id = str(uuid4())

        try:
            async with httpx.AsyncClient(timeout=POSTGREST_TIMEOUT_SECONDS) as client:
                await self._close_older_pending_plans(
                    client=client, base_url=base_url, owner_id=owner_id
                )
                plan_row = {
                    "id": dispatch_plan_id,
                    "owner_id": owner_id,
                    "plan_date": date.today().isoformat(),
                    "tier": approval_eval.tier,
                    "status": plan_status,
                    "total_stops": len(plan_response.ordered_stops),
                    "total_distance_km": plan_response.total_distance_km,
                    "estimated_cost_rm": total_cost_rm,
                    "plan_payload": plan_response.model_dump(mode="json"),
                }
                plan_resp = await client.post(
                    f"{base_url}/rest/v1/dispatch_plans",
                    headers=self._headers(),
                    json=plan_row,
                )
                if plan_resp.status_code >= 400:
                    logger.warning(
                        "dispatch_plan_insert_failed",
                        extra={"extra_fields": {"status_code": plan_resp.status_code}},
                    )
                    return approval_eval.plan_id

                approval_row = {
                    "id": approval_id,
                    "owner_id": owner_id,
                    "dispatch_plan_id": dispatch_plan_id,
                    "action_type": action_type,
                    "estimated_cost_rm": total_cost_rm,
                    "status": approval_status,
                    "matched_rules": approval_eval.matched_rules,
                    "owner_summary_en": approval_eval.owner_summary_en,
                    "owner_summary_ms": approval_eval.owner_summary_ms,
                    "decided_at": datetime.now(timezone.utc).isoformat() if is_auto else None,
                }
                await client.post(
                    f"{base_url}/rest/v1/approvals",
                    headers=self._headers(),
                    json=approval_row,
                )

                audit_row = {
                    "owner_id": owner_id,
                    "actor": "system_auto",
                    "event_type": "route_plan_generated",
                    "summary": (
                        f"Generated route plan ({len(plan_response.ordered_stops)} stops, "
                        f"{plan_response.total_distance_km:.1f} km, RM {total_cost_rm:.2f}) "
                        f"classified as {approval_eval.tier}."
                    ),
                    "payload": {
                        "dispatch_plan_id": dispatch_plan_id,
                        "approval_id": approval_id,
                        "tier": approval_eval.tier,
                        "prevented_emergency_cost_rm": plan_response.prevented_emergency_cost_rm,
                    },
                }
                await client.post(
                    f"{base_url}/rest/v1/audit_logs",
                    headers=self._headers(),
                    json=audit_row,
                )
            return approval_id
        except httpx.HTTPError as exc:
            logger.warning(
                "route_plan_persist_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return approval_eval.plan_id

    async def _close_older_pending_plans(
        self,
        *,
        client: httpx.AsyncClient,
        base_url: str,
        owner_id: str,
    ) -> None:
        """Close the owner's waiting approvals before a newer plan is saved.

        Each one is marked `rejected` with the note "Replaced by a newer plan" (the
        approvals status check allows only pending/approved/rejected), its dispatch
        plan is `cancelled`, and one audit line is added per closed approval.
        Failures are logged and skipped, so saving the new plan still goes ahead.
        """
        close_resp = await client.patch(
            f"{base_url}/rest/v1/approvals?owner_id=eq.{owner_id}&status=eq.pending",
            headers=self._headers(prefer="return=representation"),
            json={
                "status": "rejected",
                "decided_at": datetime.now(timezone.utc).isoformat(),
                "operator_note": REPLACED_PLAN_NOTE,
            },
        )
        if close_resp.status_code >= 400:
            logger.warning(
                "older_pending_close_failed",
                extra={"extra_fields": {"status_code": close_resp.status_code}},
            )
            return
        closed = close_resp.json()
        if not isinstance(closed, list) or not closed:
            return

        for row in closed:
            dispatch_plan_id = row.get("dispatch_plan_id")
            if dispatch_plan_id:
                await client.patch(
                    f"{base_url}/rest/v1/dispatch_plans?id=eq.{dispatch_plan_id}&owner_id=eq.{owner_id}",
                    headers=self._headers(),
                    json={"status": "cancelled"},
                )
        await client.post(
            f"{base_url}/rest/v1/audit_logs",
            headers=self._headers(),
            json=[
                {
                    "owner_id": owner_id,
                    "actor": "system_auto",
                    "event_type": "approval_replaced",
                    "summary": REPLACED_PLAN_SUMMARY,
                    "payload": {"approval_id": row.get("id"), "reason": "replaced_by_newer_plan"},
                }
                for row in closed
            ],
        )

    async def owns_all_machines(self, *, owner_id: str, machine_ids: list[str]) -> bool:
        """Return True only when every id is one of this owner's real machines.

        Used before saving a trip, so sample machines (such as the Shah Alam demo
        `VM-08`) or another owner's machines never reach the approval inbox.
        Ids that are not UUIDs can never be real machines and fail at once. An
        empty list, a refused lookup or a network error also returns False (fail
        closed). Without Supabase (local offline mode) there is no machines table
        to check, so well-formed UUIDs are accepted.
        """
        wanted = {machine_id.strip() for machine_id in machine_ids}
        if not wanted or not all(is_valid_uuid(machine_id) for machine_id in wanted):
            return False
        if not self.settings.is_supabase_configured:
            return True

        base_url = self.settings.supabase_url.rstrip("/")
        id_list = ",".join(sorted(wanted))
        try:
            async with httpx.AsyncClient(timeout=POSTGREST_TIMEOUT_SECONDS) as client:
                response = await client.get(
                    f"{base_url}/rest/v1/machines?select=id&owner_id=eq.{owner_id}&id=in.({id_list})",
                    headers=self._headers(),
                )
        except httpx.HTTPError as exc:
            logger.warning(
                "machine_ownership_check_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return False
        if response.status_code >= 400:
            logger.warning(
                "machine_ownership_check_failed",
                extra={"extra_fields": {"status_code": response.status_code}},
            )
            return False
        rows = response.json()
        found = {row.get("id") for row in rows if isinstance(row, dict)} if isinstance(rows, list) else set()
        return wanted <= found

    async def decide_approval(
        self,
        *,
        owner_id: str,
        approval_id: str,
        decision: Literal["approved", "rejected"],
        operator_note: Optional[str] = None,
    ) -> ApprovalDecisionResponse:
        """Persist 1-click owner Approve/Reject decision and append immutable audit log."""
        cleaned_id = approval_id.strip()
        now_iso = datetime.now(timezone.utc).isoformat()

        if not self.settings.is_supabase_configured:
            record = self._memory_approvals.get(cleaned_id)
            if record is not None:
                record["status"] = decision
                record["operator_note"] = operator_note
                record["decided_at"] = now_iso
            else:
                self._memory_approvals[cleaned_id] = {
                    "id": cleaned_id,
                    "owner_id": owner_id,
                    "status": decision,
                    "operator_note": operator_note,
                    "decided_at": now_iso,
                }
            self._memory_audit_logs.append(
                {
                    "owner_id": owner_id,
                    "actor": "owner",
                    "event_type": f"approval_{decision}",
                    "summary": f"Owner {decision} operational plan {cleaned_id}.",
                    "payload": {
                        "approval_id": cleaned_id,
                        "decision": decision,
                        "operator_note": operator_note,
                    },
                }
            )
            return ApprovalDecisionResponse(
                approval_id=cleaned_id,
                status=decision,
                audit_logged=True,
            )

        if not is_valid_uuid(cleaned_id):
            raise _approval_not_found()

        base_url = self.settings.supabase_url.rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=POSTGREST_TIMEOUT_SECONDS) as client:
                patch_body: dict[str, object] = {
                    "status": decision,
                    "decided_at": now_iso,
                }
                if operator_note is not None:
                    patch_body["operator_note"] = operator_note

                patch_resp = await client.patch(
                    f"{base_url}/rest/v1/approvals?id=eq.{cleaned_id}&owner_id=eq.{owner_id}",
                    headers=self._headers(prefer="return=representation"),
                    json=patch_body,
                )
                if patch_resp.status_code >= 400:
                    logger.warning(
                        "approval_decide_failed",
                        extra={"extra_fields": {"status_code": patch_resp.status_code}},
                    )
                    raise _approval_not_saved()
                rows = patch_resp.json()
                # No row means the id is unknown or belongs to another owner:
                # say so, and never write an audit entry for a decision that did not happen.
                if not isinstance(rows, list) or not rows:
                    raise _approval_not_found()
                dispatch_plan_id = rows[0].get("dispatch_plan_id")
                if dispatch_plan_id:
                    plan_status = "approved" if decision == "approved" else "cancelled"
                    await client.patch(
                        f"{base_url}/rest/v1/dispatch_plans?id=eq.{dispatch_plan_id}&owner_id=eq.{owner_id}",
                        headers=self._headers(),
                        json={"status": plan_status},
                    )

                audit_row = {
                    "owner_id": owner_id,
                    "actor": "owner",
                    "event_type": f"approval_{decision}",
                    "summary": (
                        f"Owner {decision} plan {cleaned_id}"
                        + (f" ({operator_note})" if operator_note else ".")
                    ),
                    "payload": {
                        "approval_id": cleaned_id,
                        "decision": decision,
                        "operator_note": operator_note,
                    },
                }
                audit_resp = await client.post(
                    f"{base_url}/rest/v1/audit_logs",
                    headers=self._headers(),
                    json=audit_row,
                )
                audit_logged = audit_resp.status_code < 400
                return ApprovalDecisionResponse(
                    approval_id=cleaned_id,
                    status=decision,
                    audit_logged=audit_logged,
                )
        except httpx.HTTPError as exc:
            logger.warning(
                "approval_decide_network_error",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            raise _approval_not_saved() from exc

    async def _sync_machine_slots(
        self,
        *,
        client: httpx.AsyncClient,
        base_url: str,
        owner_id: str,
        machine_id: str,
        ingest_result: DexIngestResponse,
    ) -> tuple[Optional[int], list[str]]:
        """Update existing `slots.current_stock` rows safely within [0, capacity].

        When at least one slot count is applied, `machines.stock_checked_at` is set
        to now, because the audit file is a fresh count of the machine's stock.

        Returns (slots updated, file slot codes the machine does not have); the
        count is None when the machine's slots could not be read.
        """
        slots_resp = await client.get(
            f"{base_url}/rest/v1/slots?select=id,selection_code,sku_code,capacity"
            f"&machine_id=eq.{machine_id}&owner_id=eq.{owner_id}",
            headers=self._headers(),
        )
        if slots_resp.status_code >= 400:
            return None, []

        existing_slots = slots_resp.json()
        by_selection = {
            str(row.get("selection_code", "")).upper(): row for row in existing_slots
        }

        applied_count = 0
        unmatched: list[str] = []
        for parsed in ingest_result.parsed_slots:
            existing = by_selection.get(parsed.selection_code.upper())
            if not existing:
                if parsed.selection_code not in unmatched:
                    unmatched.append(parsed.selection_code)
                continue
            if parsed.estimated_stock is None:
                continue
            capacity = int(existing.get("capacity", 20))
            bounded_stock = max(0, min(parsed.estimated_stock, capacity))
            slot_id = existing.get("id")
            if slot_id:
                slot_resp = await client.patch(
                    f"{base_url}/rest/v1/slots?id=eq.{slot_id}&owner_id=eq.{owner_id}",
                    headers=self._headers(),
                    json={"current_stock": bounded_stock},
                )
                if slot_resp.status_code < 400:
                    applied_count += 1

        if applied_count > 0:
            await client.patch(
                f"{base_url}/rest/v1/machines?id=eq.{machine_id}&owner_id=eq.{owner_id}",
                headers=self._headers(),
                json={"stock_checked_at": datetime.now(timezone.utc).isoformat()},
            )
        return applied_count, unmatched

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
