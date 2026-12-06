"""Orchestration service for the VendraLoop Intelligent Decision Engine."""

from __future__ import annotations

import time
import uuid

from app.core.config import Settings
from app.decision_engine.predictor import DecisionPredictor
from app.decision_engine.replenishment_policy import (
    determine_next_visit,
    evaluate_slot_replenishment,
)
from app.schemas.decision import MachineDecisionRequest, MachineDecisionSignal


class DecisionEngineService:
    """Coordinates demand prediction, Newsvendor sizing, and decision packaging."""

    def __init__(self, settings: Settings, predictor: DecisionPredictor) -> None:
        self._settings = settings
        self._predictor = predictor

    def generate_recommendation(self, request: MachineDecisionRequest) -> MachineDecisionSignal:
        """Compute slot-level and machine-level replenishment recommendations."""
        start = time.perf_counter()

        forecasts, inference_mode = self._predictor.predict_slots(
            request.slots,
            reference_date=request.reference_date,
        )
        slot_decisions = [
            evaluate_slot_replenishment(
                slot=slot,
                forecast=forecast,
                horizon_days=request.horizon_days,
                default_overage_cost_ratio=self._settings.default_overage_cost_ratio,
            )
            for slot, forecast in zip(request.slots, forecasts)
        ]

        next_visit_date, urgency = determine_next_visit(
            slot_decisions,
            reference_date=request.reference_date,
        )
        total_regret_rm = round(sum(s.expected_stockout_regret_rm for s in slot_decisions), 2)
        total_units = sum(s.recommended_restock_qty for s in slot_decisions)

        restock_cost_rm = round(
            sum(
                slot.wholesale_cost_rm * dec.recommended_restock_qty
                for slot, dec in zip(request.slots, slot_decisions)
            ),
            2,
        )
        expected_gross_profit_rm = round(
            sum(
                max(0.0, slot.retail_price_rm - slot.wholesale_cost_rm)
                * dec.recommended_restock_qty
                for slot, dec in zip(request.slots, slot_decisions)
            ),
            2,
        )

        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        if inference_mode == "cold_start_prior":
            notice = (
                "Prepared using conservative starter estimates because this machine has "
                "limited sales history, sells more than the trained model has learned "
                "from, or no trained model is loaded yet."
            )
        elif inference_mode == "hybrid":
            notice = (
                "Prepared using calibrated LightGBM forecasts for mature slots and "
                "starter estimates for newly added or very busy slots."
            )
        else:
            notice = "Prepared using calibrated LightGBM quantile forecasts."

        return MachineDecisionSignal(
            machine_id=request.machine_id,
            machine_name=request.machine_name,
            model_version=self._settings.model_version,
            inference_mode=inference_mode,
            artefacts_loaded=self._predictor.artefacts_loaded,
            horizon_days=request.horizon_days,
            next_best_visit_date=next_visit_date,
            visit_urgency=urgency,
            total_stockout_regret_rm=total_regret_rm,
            total_recommended_units=total_units,
            estimated_restock_cost_rm=restock_cost_rm,
            estimated_gross_profit_rm=expected_gross_profit_rm,
            slot_decisions=slot_decisions,
            prediction_log_id=str(uuid.uuid4()),
            inference_latency_ms=latency_ms,
            notice=notice,
        )
