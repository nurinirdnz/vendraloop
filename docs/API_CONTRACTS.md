# VendraLoop API Contracts (`/api/v1`)

All endpoints return JSON and attach an `X-Request-ID` response header. Interactive OpenAPI documentation is served at `/docs` (live on Render: `https://vendraloop-backend.onrender.com/docs`).

## Error Envelope (All 4xx / 5xx Responses)
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some details are missing or incorrect. Check the form and try again.",
    "message_ms": "Beberapa maklumat tidak lengkap atau tidak tepat. Sila semak borang dan cuba lagi.",
    "request_id": "uuid",
    "details": []
  }
}
```

## System Health & Decision Engine Endpoints

| Method | Path | Purpose | Status |
|---|---|---|---|
| `GET` | `/api/v1/health` | Liveness check returning service name, version, environment, UTC timestamp | Active |
| `GET` | `/api/v1/ready` | Readiness report for config, Supabase connectivity, and trained ML artefacts | Active |
| `POST` | `/api/v1/decision/recommend` | Computes per-slot quantiles (`P50`/`P80`/`P90`) using `calibrated_quantile_lgbm`, `cold_start_prior`, or `hybrid` mode, Newsvendor `recommended_restock_qty`, `days_to_stockout`, piecewise RM shortage risk, and `next_best_visit_date`, then logs asynchronously with UUID/RLS validation | Active (`v1.0-lgbm-quantile-kaggle`) |
| `GET` | `/api/v1/decision/monitoring` | Returns logged inference count, mode breakdown, average latency, backfilled MAE, and `empirical_upper_coverage_p90` | Active |
| `GET` | `/api/v1/decision/evaluation` | Serves verified offline holdout metrics (`MAE`, `RMSE`, `WAPE`, `Pinball Loss`, empirical coverage) and 4-policy counterfactual replay from `ml/artifacts/evaluation_report.json` (honest `not_trained` fallback if absent) | Active |
| `GET` | `/api/v1/decision/forecast-series/{machine_id}/{sku_code}` | Returns 14-day observed sales vs. Naive `MA-7` vs. live `DecisionPredictor` `P50`/`P90` series (explicitly tagged `is_sample: true` for Demo 1) | Active |

## Operations & Governance Endpoints

| Method | Path | Purpose | Status |
|---|---|---|---|
| `POST` | `/api/v1/ops/approvals/evaluate` | Classifies a plan into `tier_1_auto` (`<= RM 350`) or `tier_2_owner_approval` | Active |
| `POST` | `/api/v1/ops/ingest/dex` | Validated contract for EVA-DTS `.DEX` / `.CSV` file ingestion and fault detection | Phase 2 (`VEN-19`) |
| `POST` | `/api/v1/ops/routes/plan` | Validated contract for combined refill + preventive repair routing and scarcity allocation | Phase 2 (`VEN-22`) |
