"""End-to-end integration tests coupling Decision Engine signals with Ops routing & approvals (VEN-32)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.decision_engine.signal_bridge import build_route_stop_signal
from app.main import app
from app.schemas.decision import MachineDecisionSignal
from app.schemas.ops import DexIngestResponse

# Shah Alam Hicom-Glenmarie depot and demo coordinates (explicitly simulated)
DEPOT_LAT = 3.0815
DEPOT_LNG = 101.5590

COOLING_DRIFT_DEX = "\n".join(
    [
        "DXS*VENDRALOOP*VA*V0/6*1",
        "ID1*VM-08*Hospital Shah Alam Main Lobby (Seksyen 7)",
        "PA1*101*350*SKU-ICED-COFFEE",
        "PA2*12*4200*0*0",
        "EA2*COMPRESSOR_TEMP_DRIFT*1*4.2C->7.4C",
        "DXE*1*1",
    ]
)


def test_decision_to_route_and_repair_bundling_end_to_end() -> None:
    """Verify live Decision Engine + DEX fault outputs bundle cleanly into /ops/routes/plan."""
    with TestClient(app) as client:
        # 1. Demo 1 machine (UiTM FSKM #04) — low stock + empty_earlier_flag censoring recovery
        rec_uitm = client.post(
            "/api/v1/decision/recommend",
            json={
                "machine_id": "VM-04",
                "machine_name": "UiTM FSKM Main Lobby (#04)",
                "horizon_days": 2,
                "reference_date": "2026-12-03",
                "slots": [
                    {
                        "sku_code": "SKU-ICED-COFFEE",
                        "product_name": "Iced Coffee 250ml",
                        "category": "coffee_tea",
                        "capacity": 24,
                        "current_stock": 1,
                        "wholesale_cost_rm": 1.60,
                        "retail_price_rm": 4.00,
                        "history_days": 14,
                        "recent_daily_sales": [5, 6, 7, 6, 8, 7, 6, 8, 7, 9, 8, 7, 8, 9],
                        "empty_earlier_flag": True,
                    }
                ],
            },
        )
        assert rec_uitm.status_code == 200
        signal_uitm = MachineDecisionSignal.model_validate(rec_uitm.json())
        assert signal_uitm.slot_decisions[0].censoring_adjusted is True
        assert signal_uitm.total_recommended_units > 0

        # 2. Demo 2 machine (Hospital Shah Alam #08) — modest stock + cooling drift DEX fault
        rec_hosp = client.post(
            "/api/v1/decision/recommend",
            json={
                "machine_id": "VM-08",
                "machine_name": "Hospital Shah Alam Main Lobby (#08)",
                "horizon_days": 2,
                "reference_date": "2026-12-03",
                "slots": [
                    {
                        "sku_code": "SKU-MINERAL-WATER",
                        "product_name": "Mineral Water 500ml",
                        "category": "chilled_beverage",
                        "capacity": 20,
                        "current_stock": 16,
                        "wholesale_cost_rm": 0.60,
                        "retail_price_rm": 2.00,
                        "history_days": 0,
                        "empty_earlier_flag": False,
                    }
                ],
            },
        )
        assert rec_hosp.status_code == 200
        signal_hosp = MachineDecisionSignal.model_validate(rec_hosp.json())

        dex_res = client.post(
            "/api/v1/ops/ingest/dex",
            json={
                "filename": "sample_machine_08_cooling_drift.dex",
                "raw_content": COOLING_DRIFT_DEX,
                "persist": False,
            },
        )
        assert dex_res.status_code == 200
        dex_hosp = DexIngestResponse.model_validate(dex_res.json())
        assert len(dex_hosp.detected_faults) >= 1

        # 3. Bridge both signals into RouteStopSignal and call /ops/routes/plan
        stop_uitm = build_route_stop_signal(
            signal_uitm,
            lat=3.0698,
            lng=101.5037,
            unit_margin_by_sku_rm={"SKU-ICED-COFFEE": 2.40},
        )
        stop_hosp = build_route_stop_signal(
            signal_hosp,
            lat=3.0715,
            lng=101.4902,
            unit_margin_by_sku_rm={"SKU-MINERAL-WATER": 1.40},
            dex_ingest=dex_hosp,
        )
        assert stop_hosp.recommended_spare_part == "1x RELAY-C12"
        assert stop_hosp.health_downtime_risk_rm >= 280.0

        route_res = client.post(
            "/api/v1/ops/routes/plan",
            json={
                "depot_lat": DEPOT_LAT,
                "depot_lng": DEPOT_LNG,
                "vehicle_capacity_units": 320,
                "stops": [stop_uitm.model_dump(), stop_hosp.model_dump()],
            },
        )
        assert route_res.status_code == 200
        route_data = route_res.json()

        hosp_stop = next(
            stop for stop in route_data["ordered_stops"] if stop["machine_id"] == "VM-08"
        )
        assert hosp_stop["is_bundled_repair"] is True
        assert "1x RELAY-C12" in hosp_stop["spare_parts"]
        assert route_data["prevented_emergency_cost_rm"] >= 280.0
        assert route_data["approval_evaluation"]["owner_summary_en"]
        assert route_data["approval_evaluation"]["owner_summary_ms"]


def test_decision_to_scarcity_and_tier2_approval_consistency() -> None:
    """Verify scarcity prioritises higher-margin sites and triggers Tier-2 approval consistently."""
    realistic_sales = [5, 6, 7, 6, 8, 7, 6, 8, 7, 9, 8, 7, 8, 9]
    with TestClient(app) as client:
        high_margin_res = client.post(
            "/api/v1/decision/recommend",
            json={
                "machine_id": "VM-01",
                "machine_name": "Sunway Pyramid Concourse (#01)",
                "horizon_days": 5,
                "reference_date": "2026-12-03",
                "slots": [
                    {
                        "sku_code": "SKU-SPARKLING-WATER",
                        "product_name": "Sparkling Water 325ml",
                        "category": "chilled_beverage",
                        "capacity": 40,
                        "current_stock": 0,
                        "wholesale_cost_rm": 1.20,
                        "retail_price_rm": 4.20,
                        "history_days": 14,
                        "recent_daily_sales": realistic_sales,
                        "empty_earlier_flag": True,
                    }
                ],
            },
        )
        low_margin_res = client.post(
            "/api/v1/decision/recommend",
            json={
                "machine_id": "VM-02",
                "machine_name": "Seksyen 14 Office Annex (#02)",
                "horizon_days": 5,
                "reference_date": "2026-12-03",
                "slots": [
                    {
                        "sku_code": "SKU-SPARKLING-WATER",
                        "product_name": "Sparkling Water 325ml",
                        "category": "chilled_beverage",
                        "capacity": 40,
                        "current_stock": 0,
                        "wholesale_cost_rm": 1.20,
                        "retail_price_rm": 3.00,
                        "history_days": 14,
                        "recent_daily_sales": realistic_sales,
                        "empty_earlier_flag": True,
                    }
                ],
            },
        )
        assert high_margin_res.status_code == 200
        assert low_margin_res.status_code == 200

        sig_high = MachineDecisionSignal.model_validate(high_margin_res.json())
        sig_low = MachineDecisionSignal.model_validate(low_margin_res.json())

        stop_high = build_route_stop_signal(
            sig_high,
            lat=3.0733,
            lng=101.6075,
            unit_margin_by_sku_rm={"SKU-SPARKLING-WATER": 3.00},
        )
        stop_low = build_route_stop_signal(
            sig_low,
            lat=3.0725,
            lng=101.5200,
            unit_margin_by_sku_rm={"SKU-SPARKLING-WATER": 1.80},
        )

        total_requested = (
            stop_high.sku_demands["SKU-SPARKLING-WATER"]
            + stop_low.sku_demands["SKU-SPARKLING-WATER"]
        )
        scarce_available = max(1, total_requested // 2)

        route_res = client.post(
            "/api/v1/ops/routes/plan",
            json={
                "depot_lat": DEPOT_LAT,
                "depot_lng": DEPOT_LNG,
                "vehicle_capacity_units": 320,
                "stops": [stop_high.model_dump(), stop_low.model_dump()],
                "warehouse_stock_by_sku": {"SKU-SPARKLING-WATER": scarce_available},
            },
        )
        assert route_res.status_code == 200
        plan = route_res.json()

        assert len(plan["scarcity_shortages"]) == 1
        shortage = plan["scarcity_shortages"][0]
        assert shortage["sku_code"] == "SKU-SPARKLING-WATER"
        assert shortage["allocated_to_top_sites"][0] == "Sunway Pyramid Concourse (#01)"
        assert plan["approval_evaluation"]["tier"] == "tier_2_owner_approval"
        assert plan["approval_evaluation"]["auto_approved"] is False

        # Cross-check /ops/approvals/evaluate agrees on Tier 2
        eval_res = client.post(
            "/api/v1/ops/approvals/evaluate",
            json={
                "plan_id": plan["approval_evaluation"]["plan_id"],
                "action_type": "scarcity_po",
                "estimated_cost_rm": plan["estimated_travel_cost_rm"] + plan["estimated_stop_cost_rm"],
                "contains_warehouse_shortage": True,
                "critical_health_flag": False,
            },
        )
        assert eval_res.status_code == 200
        assert eval_res.json()["tier"] == "tier_2_owner_approval"


def test_signal_bridge_aggregates_duplicate_skus_and_clamps_negative_margins() -> None:
    """Edge case: two slots holding the same SKU must sum restock units instead of overwriting."""
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/decision/recommend",
            json={
                "machine_id": "VM-09",
                "machine_name": "UiTM Perpustakaan (#09)",
                "horizon_days": 2,
                "reference_date": "2026-12-03",
                "slots": [
                    {
                        "sku_code": "SKU-ICED-COFFEE",
                        "product_name": "Iced Coffee Row A",
                        "category": "coffee_tea",
                        "capacity": 12,
                        "current_stock": 2,
                        "wholesale_cost_rm": 1.60,
                        "retail_price_rm": 3.50,
                        "history_days": 0,
                    },
                    {
                        "sku_code": "SKU-ICED-COFFEE",
                        "product_name": "Iced Coffee Row B",
                        "category": "coffee_tea",
                        "capacity": 12,
                        "current_stock": 1,
                        "wholesale_cost_rm": 1.60,
                        "retail_price_rm": 3.50,
                        "history_days": 0,
                    },
                ],
            },
        )
        assert res.status_code == 200
        signal = MachineDecisionSignal.model_validate(res.json())
        expected_total = sum(s.recommended_restock_qty for s in signal.slot_decisions)
        assert expected_total == signal.total_recommended_units

        stop = build_route_stop_signal(
            signal,
            lat=3.0680,
            lng=101.5000,
            unit_margin_by_sku_rm={"SKU-ICED-COFFEE": -0.50},
        )
        assert stop.sku_demands["SKU-ICED-COFFEE"] == expected_total
        assert stop.unit_margin_by_sku_rm["SKU-ICED-COFFEE"] == 0.0


def test_approvals_decide_requires_authenticated_owner() -> None:
    """Security check: /ops/approvals/decide rejects anonymous calls with bilingual 401."""
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/ops/approvals/decide",
            json={"approval_id": "plan-demo-1", "decision": "approved"},
        )
        assert res.status_code == 401
        body = res.json()
        assert body["error"]["code"] == "UNAUTHORIZED"
        assert body["error"]["message"]
        assert body["error"]["message_ms"]
