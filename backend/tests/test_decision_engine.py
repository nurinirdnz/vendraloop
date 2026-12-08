"""Unit and integration tests for the Intelligent Decision Engine and ML prep."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.decision_engine.cold_start import QuantileForecast, estimate_cold_start_quantiles
from app.decision_engine.predictor import DecisionPredictor
from app.decision_engine.replenishment_policy import (
    calculate_restock_quantity,
    compute_critical_fractile,
    estimate_expected_shortage_units,
    resolve_overage_cost_rm,
    scale_horizon_quantiles,
)
from app.schemas.decision import SlotInput
from ml.conformal import apply_conformal_adjustment, compute_split_conformal_offset
from ml.decision_eval import mae, pinball_loss, wape
from ml.preprocess import add_leak_free_lag_features, build_daily_demand_panel, chronological_split


def test_critical_fractile_reflects_underage_vs_overage_economics() -> None:
    # High-margin drink (cu=2.40, co=0.30) should demand higher service quantile
    # than a perishable snack with higher overage risk (cu=1.50, co=1.00).
    drink_alpha = compute_critical_fractile(underage_cost_rm=2.40, overage_cost_rm=0.30)
    perishable_alpha = compute_critical_fractile(underage_cost_rm=1.50, overage_cost_rm=1.00)
    assert 0.85 <= drink_alpha <= 0.95
    assert 0.55 <= perishable_alpha <= 0.65
    assert drink_alpha > perishable_alpha


def test_restock_quantity_never_exceeds_capacity_or_goes_negative() -> None:
    assert calculate_restock_quantity(predicted_horizon_demand=50.0, current_stock=6, slot_capacity=20) == 14
    assert calculate_restock_quantity(predicted_horizon_demand=2.0, current_stock=10, slot_capacity=20) == 0
    assert calculate_restock_quantity(predicted_horizon_demand=8.2, current_stock=3, slot_capacity=20) == 6


def test_cold_start_quantiles_are_monotonic_and_lift_on_empty_earlier_flag() -> None:
    base_slot = SlotInput(
        sku_code="KOPI-01",
        product_name="Iced Coffee",
        category="coffee_tea",
        capacity=20,
        current_stock=2,
        wholesale_cost_rm=2.1,
        retail_price_rm=4.5,
        observed_daily_sales_mean=4.0,
        history_days=5,
        empty_earlier_flag=False,
    )
    censored_slot = base_slot.model_copy(update={"empty_earlier_flag": True})

    q_base = estimate_cold_start_quantiles(base_slot)
    q_censored = estimate_cold_start_quantiles(censored_slot)

    assert 0.0 <= q_base.p50 <= q_base.p80 <= q_base.p90
    assert 0.0 <= q_censored.p50 <= q_censored.p80 <= q_censored.p90
    assert q_censored.p50 > q_base.p50
    assert q_censored.censoring_adjusted is True


def test_decision_recommend_and_monitoring_endpoints_work_end_to_end(client: TestClient) -> None:
    payload = {
        "machine_id": "vm-shah-alam-01",
        "machine_name": "UiTM FSKM Block",
        "horizon_days": 2,
        "slots": [
            {
                "sku_code": "SKU-ICED-COFFEE",
                "product_name": "Iced Coffee",
                "category": "coffee_tea",
                "capacity": 20,
                "current_stock": 2,
                "wholesale_cost_rm": 2.1,
                "retail_price_rm": 4.5,
                "observed_daily_sales_mean": 5.0,
                "history_days": 4,
                "empty_earlier_flag": True,
            },
            {
                "sku_code": "SKU-MINERAL",
                "product_name": "Mineral Water 500ml",
                "category": "chilled_beverage",
                "capacity": 24,
                "current_stock": 20,
                "wholesale_cost_rm": 0.8,
                "retail_price_rm": 2.5,
                "observed_daily_sales_mean": 3.0,
                "history_days": 4,
                "empty_earlier_flag": False,
            },
        ],
    }
    rec_resp = client.post("/api/v1/decision/recommend", json=payload)
    assert rec_resp.status_code == 200
    body = rec_resp.json()
    assert body["inference_mode"] == "cold_start_prior"
    assert body["artefacts_loaded"] is True
    assert body["total_recommended_units"] > 0
    assert body["estimated_restock_cost_rm"] > 0
    assert body["visit_urgency"] in {"critical", "high", "moderate", "low"}

    mon_resp = client.get("/api/v1/decision/monitoring")
    assert mon_resp.status_code == 200
    mon = mon_resp.json()
    assert mon["storage_backend"] == "in_memory"
    # This call had no sign-in, so nothing was logged (guests never write rows).
    assert mon["total_predictions_logged"] == 0
    assert mon["cold_start_predictions"] == 0


def test_ml_preprocess_zero_fills_days_and_prevents_target_leakage() -> None:
    raw = pd.DataFrame(
        {
            "machine_id": ["M1", "M1", "M1"],
            "sku_code": ["A", "A", "A"],
            "sale_date": ["2026-01-01", "2026-01-03", "2026-01-04"],
            "units_sold": [4, 6, 2],
        }
    )
    panel = build_daily_demand_panel(raw)
    # 2026-01-02 had no transaction and must be explicitly filled with 0.
    assert len(panel) == 4
    day_2_row = panel[panel["sale_date"] == pd.Timestamp("2026-01-02")]
    assert int(day_2_row["units_sold"].iloc[0]) == 0

    featured = add_leak_free_lag_features(panel)
    # lag_1d on day 3 (units=6) must equal day 2 (0), never day 3 itself.
    day_3_lag = featured[featured["sale_date"] == pd.Timestamp("2026-01-03")]["lag_1d"].iloc[0]
    assert day_3_lag == 0.0

    train_df, val_df, test_df = chronological_split(featured)
    assert len(train_df) + len(val_df) + len(test_df) == len(featured)


def test_conformal_and_evaluation_metrics_helpers() -> None:
    offset = compute_split_conformal_offset(
        y_true=[5.0, 7.0, 4.0, 10.0, 6.0],
        y_pred_upper=[5.0, 6.0, 5.0, 8.0, 6.0],
        alpha=0.80,
    )
    assert offset >= 0.0
    assert apply_conformal_adjustment(6.0, offset) >= 6.0
    assert wape([0.0, 4.0, 6.0], [1.0, 4.0, 5.0]) == pytest.approx(0.2, abs=1e-6)
    assert mae([2.0, 4.0], [3.0, 5.0]) == pytest.approx(1.0)
    assert pinball_loss([10.0], [8.0], quantile=0.9) == pytest.approx(1.8)


def test_critical_fractile_clamps_to_p90_and_uses_category_overage_costs() -> None:
    """Critical fractile never extrapolates above 0.90 and respects category spoilage ratios."""
    assert compute_critical_fractile(underage_cost_rm=10.0, overage_cost_rm=0.10) == 0.90
    assert compute_critical_fractile(underage_cost_rm=0.0, overage_cost_rm=0.50) == 0.50

    ambient = SlotInput(
        sku_code="SNACK-1",
        product_name="Chips",
        category="ambient_snack",
        capacity=20,
        current_stock=5,
        wholesale_cost_rm=2.0,
        retail_price_rm=3.5,
    )
    fresh = ambient.model_copy(update={"sku_code": "FRESH-1", "category": "fresh_chilled"})
    assert resolve_overage_cost_rm(ambient, 0.15) == pytest.approx(0.16)
    assert resolve_overage_cost_rm(fresh, 0.15) == pytest.approx(0.50)


def test_horizon_scaling_uses_sqrt_spread_and_piecewise_shortage_is_monotonic() -> None:
    """Multi-day spread scales with sqrt(H) and expected shortage decreases with stock."""
    daily = QuantileForecast(p50=4.0, p80=6.0, p90=8.0, censoring_adjusted=False)
    h_p50, h_p80, h_p90 = scale_horizon_quantiles(daily, horizon_days=4)
    # H=4 -> sqrt(4)=2 -> p50=16, p80=16+2*(2)=20, p90=16+2*(4)=24 (NOT 24 and 32!)
    assert h_p50 == pytest.approx(16.0)
    assert h_p80 == pytest.approx(20.0)
    assert h_p90 == pytest.approx(24.0)

    short_0 = estimate_expected_shortage_units(0, h_p50, h_p80, h_p90)
    short_16 = estimate_expected_shortage_units(16, h_p50, h_p80, h_p90)
    short_24 = estimate_expected_shortage_units(24, h_p50, h_p80, h_p90)
    short_40 = estimate_expected_shortage_units(40, h_p50, h_p80, h_p90)
    assert short_0 > short_16 > short_24 > short_40 == 0.0


def test_per_slot_hybrid_dispatch_and_ml_censoring_uplift() -> None:
    """Adding 1 brand-new slot keeps ML active on mature slots and reports hybrid mode."""

    class _ConstRegressor:
        def __init__(self, value: float) -> None:
            self._value = value

        def predict(self, x: pd.DataFrame) -> list[float]:
            return [self._value] * len(x)

    settings = Settings(app_env="test", cold_start_min_days=14)
    predictor = DecisionPredictor(settings=settings)
    predictor._models = {
        "p50": _ConstRegressor(4.0),
        "p80": _ConstRegressor(6.0),
        "p90": _ConstRegressor(8.0),
    }
    predictor._artefacts_loaded = True

    mature_normal = SlotInput(
        sku_code="MILO-240",
        product_name="Milo 240ml",
        category="chilled_beverage",
        capacity=20,
        current_stock=5,
        wholesale_cost_rm=1.8,
        retail_price_rm=3.5,
        history_days=30,
        # About 1.3 a day: within what the trained model learned from.
        recent_daily_sales=[1.0, 1.0, 2.0, 1.0, 1.0, 2.0, 1.0],
        empty_earlier_flag=False,
    )
    mature_censored = mature_normal.model_copy(
        update={"sku_code": "KOPI-01", "empty_earlier_flag": True}
    )
    brand_new = mature_normal.model_copy(
        update={"sku_code": "NEW-SKU", "history_days": 0, "recent_daily_sales": None}
    )

    forecasts, machine_mode = predictor.predict_slots([mature_normal, mature_censored, brand_new])
    assert machine_mode == "hybrid"
    assert forecasts[0].slot_inference_mode == "calibrated_quantile_lgbm"
    assert forecasts[1].slot_inference_mode == "calibrated_quantile_lgbm"
    assert forecasts[2].slot_inference_mode == "cold_start_prior"
    # Bounded 1.25x censoring uplift applied to mature_censored (4.0 * 1.25 = 5.0)
    assert forecasts[0].p50 == pytest.approx(4.0)
    assert forecasts[1].p50 == pytest.approx(5.0)
    assert forecasts[1].censoring_adjusted is True


def _predictor_with_zero_model(limit: float = 1.5) -> DecisionPredictor:
    """Predictor whose 'trained model' always says 0, like the real one does for busy slots."""

    class _ZeroRegressor:
        def predict(self, x: pd.DataFrame) -> list[float]:
            return [0.0] * len(x)

    predictor = DecisionPredictor(
        settings=Settings(app_env="test", cold_start_min_days=14, model_max_recent_daily_mean=limit)
    )
    predictor._models = {"p50": _ZeroRegressor(), "p80": _ZeroRegressor(), "p90": _ZeroRegressor()}
    predictor._artefacts_loaded = True
    return predictor


def _mature_slot(recent: list[float]) -> SlotInput:
    return SlotInput(
        sku_code="TEH-01",
        product_name="Teh Tarik",
        category="coffee_tea",
        capacity=20,
        current_stock=10,
        wholesale_cost_rm=1.5,
        retail_price_rm=3.0,
        history_days=14,
        recent_daily_sales=recent,
        observed_daily_sales_mean=sum(recent) / len(recent),
    )


def test_busy_slots_use_their_own_sales_instead_of_the_out_of_range_model() -> None:
    """A slot selling ~3 a day must not be told 'usually 0' by a model trained on near-zero sales."""
    predictor = _predictor_with_zero_model()
    busy = _mature_slot([3.0] * 14)

    forecasts, machine_mode = predictor.predict_slots([busy])

    assert machine_mode == "cold_start_prior"
    assert forecasts[0].slot_inference_mode == "cold_start_prior"
    # Same as the starter estimate: 14 days of own sales (3/day) blended with the
    # coffee/tea typical amount (3.5/day, weight 7 days) = (14*3 + 7*3.5) / 21.
    assert forecasts[0] == estimate_cold_start_quantiles(busy)
    assert forecasts[0].p50 == pytest.approx(3.167, abs=0.001)


def test_model_guard_boundary_uses_last_7_days_only() -> None:
    """Exactly at the limit stays with the model; just above it does not; older busy days don't count."""
    predictor = _predictor_with_zero_model(limit=1.5)
    at_limit = _mature_slot([1.0, 2.0, 1.0, 2.0, 1.0, 2.0, 1.5])  # last 7 days average 1.5
    just_over = _mature_slot([1.0, 2.0, 1.0, 2.0, 1.0, 2.0, 1.6])  # last 7 days average ~1.51
    busy_long_ago = _mature_slot([9.0] * 7 + [1.0] * 7)  # busy only in the first week

    forecasts, machine_mode = predictor.predict_slots([at_limit, just_over, busy_long_ago])

    assert [f.slot_inference_mode for f in forecasts] == [
        "calibrated_quantile_lgbm",
        "cold_start_prior",
        "calibrated_quantile_lgbm",
    ]
    assert machine_mode == "hybrid"


def test_model_guard_uses_the_average_when_no_daily_series_is_sent() -> None:
    """Without a daily list, the sent average decides; a missing average counts as 0 (model used)."""
    predictor = _predictor_with_zero_model()
    busy_average_only = _mature_slot([3.0]).model_copy(update={"recent_daily_sales": None})
    no_numbers = busy_average_only.model_copy(update={"observed_daily_sales_mean": None})

    forecasts, _ = predictor.predict_slots([busy_average_only, no_numbers])

    assert forecasts[0].slot_inference_mode == "cold_start_prior"
    assert forecasts[1].slot_inference_mode == "calibrated_quantile_lgbm"


def test_evaluation_endpoint_returns_real_report_and_handles_missing_artefacts(
    client: TestClient,
    tmp_path: object,
) -> None:
    """GET /api/v1/decision/evaluation serves real holdout metrics or honest not_trained."""
    from pathlib import Path

    from app.main import create_app

    resp = client.get("/api/v1/decision/evaluation")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ready"
    assert body["model_metrics"]["mae"] >= 0.0
    assert len(body["baselines"]) == 3
    assert len(body["counterfactual_replay"]) == 4

    empty_settings = Settings(app_env="test", model_artifacts_dir=str(Path(str(tmp_path))))
    with TestClient(create_app(settings_override=empty_settings)) as empty_client:
        missing_resp = empty_client.get("/api/v1/decision/evaluation")
        assert missing_resp.status_code == 200
        assert missing_resp.json()["status"] == "not_trained"


def test_forecast_series_endpoint_serves_demo1_curve(client: TestClient) -> None:
    """GET /api/v1/decision/forecast-series/VM-04/SKU-ICED-COFFEE returns 14 monotonic points."""
    resp = client.get("/api/v1/decision/forecast-series/VM-04/SKU-ICED-COFFEE")
    assert resp.status_code == 200
    body = resp.json()
    assert body["machine_id"] == "VM-04"
    assert body["sku_code"] == "SKU-ICED-COFFEE"
    assert body["is_sample"] is True
    assert len(body["points"]) == 14
    for pt in body["points"]:
        assert 0.0 <= pt["vendraloop_p50"] <= pt["vendraloop_p90"]


def test_supabase_client_skips_non_uuid_preview_ids_and_monitor_computes_coverage() -> None:
    """Non-UUID machine IDs are safely skipped before Supabase insert; monitor reports P90 coverage."""
    import asyncio

    from app.db.client import (
        InMemoryPredictionLogRepository,
        PredictionLogRecord,
        SupabaseDatabaseClient,
        is_valid_uuid,
    )
    from app.decision_engine.monitoring import DecisionMonitor

    assert is_valid_uuid("550e8400-e29b-41d4-a716-446655440000") is True
    assert is_valid_uuid("VM-04") is False

    # Configured Supabase client must skip non-UUID preview records cleanly without HTTP errors.
    sb_settings = Settings(
        app_env="test",
        supabase_url="http://127.0.0.1:1",
        supabase_service_role_key="test-key",
    )
    sb_client = SupabaseDatabaseClient(settings=sb_settings)
    preview_rec = PredictionLogRecord(
        prediction_log_id="log-1",
        machine_id="VM-04",
        sku_code="MILO-240",
        model_version="v1.0",
        inference_mode="cold_start_prior",
        censoring_adjusted=False,
        predicted_daily_p50=3.0,
        predicted_daily_p80=4.0,
        predicted_daily_p90=5.0,
        predicted_days_left=2.0,
        inference_latency_ms=1.2,
    )
    asyncio.run(sb_client.save_records([preview_rec]))

    # Verify live MAE and empirical P90 coverage calculation on backfilled records.
    mem_repo = InMemoryPredictionLogRepository()
    backfilled = [
        PredictionLogRecord(
            prediction_log_id="log-a",
            machine_id="550e8400-e29b-41d4-a716-446655440000",
            sku_code="MILO-240",
            model_version="v1.0",
            inference_mode="calibrated_quantile_lgbm",
            censoring_adjusted=False,
            predicted_daily_p50=4.0,
            predicted_daily_p80=5.0,
            predicted_daily_p90=6.0,
            predicted_days_left=2.0,
            inference_latency_ms=1.5,
            actual_observed_units=5.0,  # covered (5 <= 6), abs err = 1.0
        ),
        PredictionLogRecord(
            prediction_log_id="log-b",
            machine_id="550e8400-e29b-41d4-a716-446655440000",
            sku_code="MILO-240",
            model_version="v1.0",
            inference_mode="calibrated_quantile_lgbm",
            censoring_adjusted=False,
            predicted_daily_p50=4.0,
            predicted_daily_p80=5.0,
            predicted_daily_p90=6.0,
            predicted_days_left=2.0,
            inference_latency_ms=2.5,
            actual_observed_units=7.0,  # not covered (7 > 6), abs err = 3.0
        ),
    ]
    asyncio.run(mem_repo.save_records(backfilled))
    settings = Settings(app_env="test")
    monitor = DecisionMonitor(
        settings=settings,
        predictor=DecisionPredictor(settings=settings),
        repository=mem_repo,
    )
    summary = asyncio.run(monitor.get_summary())
    assert summary.actuals_backfilled_count == 2
    assert summary.live_mae_units == pytest.approx(2.0)
    assert summary.empirical_upper_coverage_p90 == pytest.approx(0.5)


def test_boundary_cases_zero_stock_full_slot_and_zero_history(client: TestClient) -> None:
    """Cover zero stock, full slot, history_days=0, and missing recent_daily_sales."""
    payload = {
        "machine_id": "VM-BOUNDARY-01",
        "machine_name": "Boundary Test Machine",
        "horizon_days": 3,
        "reference_date": "2026-12-02",
        "slots": [
            {
                "sku_code": "ZERO-STOCK",
                "product_name": "Milo 240ml",
                "category": "chilled_beverage",
                "capacity": 20,
                "current_stock": 0,
                "wholesale_cost_rm": 1.8,
                "retail_price_rm": 3.5,
                "history_days": 30,
                # Within what the trained model learned from (about 1.3 a day).
                "recent_daily_sales": [1.0, 1.0, 2.0, 1.0, 1.0, 2.0, 1.0],
            },
            {
                "sku_code": "FULL-SLOT",
                "product_name": "Mineral Water",
                "category": "chilled_beverage",
                "capacity": 20,
                "current_stock": 20,
                "wholesale_cost_rm": 0.8,
                "retail_price_rm": 2.5,
                "history_days": 30,
                "recent_daily_sales": [1.0, 1.0, 1.0, 2.0, 1.0, 1.0, 1.0],
            },
            {
                "sku_code": "BRAND-NEW",
                "product_name": "New Matcha Latte",
                "category": "coffee_tea",
                "capacity": 15,
                "current_stock": 5,
                "wholesale_cost_rm": 2.2,
                "retail_price_rm": 4.8,
                "history_days": 0,
            },
        ],
    }
    resp = client.post("/api/v1/decision/recommend", json=payload)
    assert resp.status_code == 200
    body = resp.json()

    assert body["inference_mode"] == "hybrid"
    assert body["visit_urgency"] == "critical"

    by_sku = {item["sku_code"]: item for item in body["slot_decisions"]}

    zero = by_sku["ZERO-STOCK"]
    assert zero["slot_inference_mode"] == "calibrated_quantile_lgbm"
    assert zero["days_to_stockout"] == 0.0
    assert 0 <= zero["recommended_restock_qty"] <= 20
    assert zero["expected_stockout_regret_rm"] > 0.0

    full = by_sku["FULL-SLOT"]
    assert full["recommended_restock_qty"] == 0
    assert 0.0 <= full["pred_daily_p50"] <= full["pred_daily_p80"] <= full["pred_daily_p90"]

    new_sku = by_sku["BRAND-NEW"]
    assert new_sku["slot_inference_mode"] == "cold_start_prior"
    assert 0 <= new_sku["recommended_restock_qty"] <= 10
    assert 0.0 <= new_sku["pred_daily_p50"] <= new_sku["pred_daily_p80"] <= new_sku["pred_daily_p90"]


_SPOOFED_OWNER_ID = "11111111-1111-4111-8111-111111111111"
_VERIFIED_OWNER_ID = "22222222-2222-4222-8222-222222222222"
_REAL_MACHINE_ID = "33333333-3333-4333-8333-333333333333"


def _recommend_with_captured_logs(
    authorization: str | None,
    auth_status_code: int,
    owns_machine: bool = True,
) -> tuple[int, list[str | None]]:
    """POST /recommend with a spoofed body owner_id and return (status, logged owner ids).

    The Supabase sign-in check is answered by a mock transport so no network
    is used; prediction logs are captured in memory instead of Supabase.
    """
    import httpx

    from app.db.client import InMemoryPredictionLogRepository
    from app.main import create_app

    settings = Settings(
        app_env="test",
        supabase_url="https://example.supabase.co",
        supabase_service_role_key="test-service-role-key",
        model_artifacts_dir="../ml/artifacts",
    )

    def auth_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/rest/v1/rpc/has_current_legal_access":
            return httpx.Response(200, json=True)
        if request.url.path == "/rest/v1/machines":
            assert request.url.params["owner_id"] == f"eq.{_VERIFIED_OWNER_ID}"
            assert request.url.params["id"] == f"eq.{_REAL_MACHINE_ID}"
            return httpx.Response(200, json=[{"id": _REAL_MACHINE_ID}] if owns_machine else [])
        assert request.url.path == "/auth/v1/user"
        if auth_status_code != 200:
            return httpx.Response(auth_status_code, json={"msg": "invalid JWT"})
        return httpx.Response(200, json={"id": _VERIFIED_OWNER_ID})

    repository = InMemoryPredictionLogRepository()
    payload = {
        "machine_id": _REAL_MACHINE_ID,
        "owner_id": _SPOOFED_OWNER_ID,
        "reference_date": "2026-12-04",
        "slots": [
            {
                "sku_code": "COKE-320",
                "product_name": "Coke 320ml",
                "capacity": 10,
                "current_stock": 2,
                "wholesale_cost_rm": 1.2,
                "retail_price_rm": 2.5,
            }
        ],
    }
    headers = {"Authorization": authorization} if authorization else {}
    with TestClient(create_app(settings_override=settings)) as test_client:
        test_client.app.state.auth_http_client = httpx.AsyncClient(
            transport=httpx.MockTransport(auth_handler)
        )
        test_client.app.state.db_client = repository
        resp = test_client.post("/api/v1/decision/recommend", json=payload, headers=headers)
        import asyncio

        records = asyncio.run(repository.list_records())
    return resp.status_code, [record.owner_id for record in records]


def test_recommend_saves_no_logs_without_token() -> None:
    """Guests still get advice, but nothing is written, even with a spoofed body owner_id."""
    status_code, logged_owner_ids = _recommend_with_captured_logs(None, 200)
    assert status_code == 200
    assert logged_owner_ids == []


def test_recommend_logs_owner_from_verified_token_not_body() -> None:
    """A valid Bearer token decides the owner, even when the body names someone else."""
    status_code, logged_owner_ids = _recommend_with_captured_logs("Bearer good-token", 200)
    assert status_code == 200
    assert logged_owner_ids == [_VERIFIED_OWNER_ID]


def test_recommend_still_answers_when_token_is_expired() -> None:
    """An expired token does not break the Home page: advice is returned, logs have no owner."""
    status_code, logged_owner_ids = _recommend_with_captured_logs("Bearer expired-token", 401)
    assert status_code == 200
    assert logged_owner_ids == []


def test_recommend_saves_no_logs_for_another_owners_machine() -> None:
    """A signed-in owner cannot add forecast logs to a machine they do not own."""
    status_code, logged_owner_ids = _recommend_with_captured_logs(
        "Bearer good-token", 200, owns_machine=False
    )
    assert status_code == 200
    assert logged_owner_ids == []
