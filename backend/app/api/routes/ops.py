"""Operational backend route contracts (approval rules, DEX/CSV ingestion, combined routing, benchmark)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status

from app.core.auth import get_optional_owner_id
from app.core.errors import AppError
from app.db.ops_repo import OpsRepository
from app.ops.approval_policy import evaluate_approval_tier
from app.ops.dex_parser import parse_audit_payload
from app.ops.fleet_benchmark import run_shah_alam_fleet_benchmark
from app.ops.route_optimizer import optimize_combined_route
from app.schemas.ops import (
    ApprovalDecisionRequest,
    ApprovalDecisionResponse,
    ApprovalEvaluationRequest,
    ApprovalEvaluationResponse,
    DexIngestRequest,
    DexIngestResponse,
    FleetBenchmarkResponse,
    RoutePlanRequest,
    RoutePlanResponse,
)

router = APIRouter(prefix="/ops", tags=["Operations"])


@router.get("/benchmark", response_model=FleetBenchmarkResponse)
async def get_fleet_benchmark() -> FleetBenchmarkResponse:
    """Return deterministic 4-way simulated Shah Alam fleet benchmark comparison."""
    return run_shah_alam_fleet_benchmark()


@router.post("/approvals/evaluate", response_model=ApprovalEvaluationResponse)
async def evaluate_plan_approval(
    payload: ApprovalEvaluationRequest,
    request: Request,
) -> ApprovalEvaluationResponse:
    """Evaluate whether a plan can auto-run (Tier 1) or requires owner approval (Tier 2)."""
    settings = request.app.state.settings
    return evaluate_approval_tier(
        request=payload,
        tier1_limit_rm=settings.tier1_approval_limit_rm,
    )


@router.post("/approvals/decide", response_model=ApprovalDecisionResponse)
async def decide_plan_approval(
    payload: ApprovalDecisionRequest,
    request: Request,
    owner_id: str | None = Depends(get_optional_owner_id),
) -> ApprovalDecisionResponse:
    """Persist a 1-click owner Approve/Reject decision and append an audit log entry."""
    if owner_id is None:
        raise AppError(
            code="UNAUTHORIZED",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Please sign in before approving or rejecting operational plans.",
            message_ms="Sila log masuk sebelum meluluskan atau menolak pelan operasi.",
        )

    repo = OpsRepository(settings=request.app.state.settings)
    return await repo.decide_approval(
        owner_id=owner_id,
        approval_id=payload.approval_id,
        decision=payload.decision,
        operator_note=payload.operator_note,
    )


@router.post("/ingest/dex", response_model=DexIngestResponse)
async def ingest_dex_audit(
    payload: DexIngestRequest,
    request: Request,
    owner_id: str | None = Depends(get_optional_owner_id),
) -> DexIngestResponse:
    """Parse an EVA-DTS .DEX or .CSV audit file, run health rules, and optionally persist.

    Saving needs a signed-in owner and `machine_id` set to one of that owner's own
    machines (422 otherwise). The reply then says how many slots were updated and
    which file slots the machine does not have.
    """
    if payload.persist and owner_id is None:
        raise AppError(
            code="UNAUTHORIZED",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Please sign in before saving audit records to your account.",
            message_ms="Sila log masuk sebelum menyimpan rekod audit ke akaun anda.",
        )

    parsed_response = parse_audit_payload(
        filename=payload.filename,
        raw_content=payload.raw_content,
        machine_id=payload.machine_id,
        persisted=False,
    )

    if payload.persist and owner_id is not None:
        repo = OpsRepository(settings=request.app.state.settings)
        machine_ids = [payload.machine_id] if payload.machine_id else []
        if not await repo.owns_all_machines(owner_id=owner_id, machine_ids=machine_ids):
            raise AppError(
                code="MACHINE_NOT_OWNED",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                message="Choose one of your own machines to save this file.",
                message_ms="Pilih salah satu mesin anda sendiri untuk menyimpan fail ini.",
            )
        result = await repo.persist_dex_ingest(
            owner_id=owner_id,
            machine_id=payload.machine_id,
            ingest_result=parsed_response,
        )
        parsed_response = parsed_response.model_copy(
            update={
                "persisted": result.saved,
                "slots_updated": result.slots_updated,
                "unmatched_slot_codes": result.unmatched_slot_codes,
            }
        )

    return parsed_response


@router.post("/routes/plan", response_model=RoutePlanResponse)
async def plan_combined_route(
    payload: RoutePlanRequest,
    request: Request,
    owner_id: str | None = Depends(get_optional_owner_id),
) -> RoutePlanResponse:
    """Solve combined refill + preventive repair routing and warehouse scarcity allocation.

    The plan is saved for the owner only when signed in and `save_for_approval` is true;
    otherwise the route is a preview and nothing is written. A save is refused (422)
    unless every stop is one of the owner's own machines, so sample trips never
    land in a real approval inbox.
    """
    settings = request.app.state.settings
    plan_response = optimize_combined_route(
        payload=payload,
        tier1_limit_rm=settings.tier1_approval_limit_rm,
    )

    if owner_id is not None and payload.save_for_approval:
        repo = OpsRepository(settings=settings)
        stop_machine_ids = [stop.machine_id for stop in payload.stops]
        if not await repo.owns_all_machines(owner_id=owner_id, machine_ids=stop_machine_ids):
            raise AppError(
                code="TRIP_NOT_OWNER_MACHINES",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                message=(
                    "Only trips for your own machines can be saved. "
                    "Sample machines are for preview only."
                ),
                message_ms=(
                    "Hanya perjalanan untuk mesin anda sendiri boleh disimpan. "
                    "Mesin contoh hanya untuk tinjauan."
                ),
            )
        persisted_approval_id = await repo.persist_route_plan(
            owner_id=owner_id,
            plan_response=plan_response,
        )
        updated_eval = plan_response.approval_evaluation.model_copy(
            update={"plan_id": persisted_approval_id}
        )
        plan_response = plan_response.model_copy(
            update={"approval_evaluation": updated_eval}
        )

    return plan_response
