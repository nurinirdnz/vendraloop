# VendraLoop API Contracts (`/api/v1`)

All endpoints return JSON and attach an `X-Request-ID` response header. Interactive OpenAPI documentation is served at `/docs`.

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

## Implemented Base Endpoints

| Method | Path | Purpose | Status |
|---|---|---|---|
| `GET` | `/api/v1/health` | Liveness check returning service name, version, environment, UTC timestamp | Active |
| `GET` | `/api/v1/ready` | Readiness report for config, Supabase connectivity, and ML artefact state | Active |
| `POST` | `/api/v1/decision/recommend` | Computes slot quantiles (`P50/P80/P90`), Newsvendor `recommended_restock_qty`, `days_to_stockout`, `expected_stockout_regret_rm`, and `next_best_visit_date`, then logs asynchronously | Active (Cold-Start Prior until Phase 2 artefacts trained) |
| `GET` | `/api/v1/decision/monitoring` | Returns logged inference count, mode breakdown, average latency, and backfilled MAE | Active |
| `POST` | `/api/v1/ops/approvals/evaluate` | Classifies a plan into `tier_1_auto` (`<= RM 350`) or `tier_2_owner_approval` | Active |
| `POST` | `/api/v1/ops/ingest/dex` | Validated contract for EVA-DTS `.DEX` file ingestion | Phase 2 (`501`) |
| `POST` | `/api/v1/ops/routes/plan` | Validated contract for combined refill + repair routing | Phase 2 (`501`) |
