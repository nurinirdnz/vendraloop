"""Operational business-rule helpers and Phase 2 integration boundaries."""

from __future__ import annotations

from app.schemas.ops import ApprovalEvaluationRequest, ApprovalEvaluationResponse


def evaluate_approval_tier(
    request: ApprovalEvaluationRequest,
    tier1_limit_rm: float,
) -> ApprovalEvaluationResponse:
    """Classify an operational plan into Tier 1 (auto) or Tier 2 (owner approval).

    Plans exceeding `tier1_limit_rm`, involving warehouse stock shortages, or
    flagged with a critical machine health issue require explicit owner approval.
    """
    matched_rules: list[str] = []

    if request.estimated_cost_rm > tier1_limit_rm:
        matched_rules.append("EXCEEDS_TIER1_COST_LIMIT")
    if request.contains_warehouse_shortage or request.action_type == "scarcity_po":
        matched_rules.append("WAREHOUSE_SHORTAGE_ORDER")
    if request.critical_health_flag:
        matched_rules.append("CRITICAL_HEALTH_REVIEW")

    requires_owner = len(matched_rules) > 0
    if requires_owner:
        return ApprovalEvaluationResponse(
            plan_id=request.plan_id,
            tier="tier_2_owner_approval",
            auto_approved=False,
            policy_limit_rm=tier1_limit_rm,
            matched_rules=matched_rules,
            owner_summary_en=(
                f"This plan costs RM {request.estimated_cost_rm:.2f} and needs your "
                "approval before anything is ordered or dispatched."
            ),
            owner_summary_ms=(
                f"Pelan ini berjumlah RM {request.estimated_cost_rm:.2f} dan memerlukan "
                "kelulusan anda sebelum pesanan atau penghantaran dibuat."
            ),
        )

    matched_rules.append("WITHIN_TIER1_AUTO_POLICY")
    return ApprovalEvaluationResponse(
        plan_id=request.plan_id,
        tier="tier_1_auto",
        auto_approved=True,
        policy_limit_rm=tier1_limit_rm,
        matched_rules=matched_rules,
        owner_summary_en=(
            f"This routine plan (RM {request.estimated_cost_rm:.2f}) is within your "
            f"RM {tier1_limit_rm:.2f} automatic limit."
        ),
        owner_summary_ms=(
            f"Pelan rutin ini (RM {request.estimated_cost_rm:.2f}) berada dalam had "
            f"automatik RM {tier1_limit_rm:.2f} anda."
        ),
    )
