# VendraLoop Database Design (`supabase/migrations/`)

## Relational Tables (10 Tables)
1. `machines` — Owner-scoped vending machine registry with location, Shah Alam district, GPS coordinates, and status.
2. `slots` — Individual machine selections linked to `machines` (`ON DELETE CASCADE`), storing `capacity`, `current_stock` (`<= capacity`), MYR costs (`wholesale_cost_rm`, `retail_price_rm`), and `empty_earlier_flag`.
3. `sales_logs` — Daily or transactional unit sales and RM revenue (`manual`, `dex_upload`, or `csv_upload`).
4. `restock_logs` — Historical restocking events recording `units_added`, `stock_before`, `stock_after`, and `restock_cost_rm`.
5. `health_issues` — Machine cooling, coil jam, payment, or power issues with `bundled_with_refill` workflow status.
6. `dispatch_plans` — Planned refill/repair trips with tier (`tier_1_auto` / `tier_2_owner_approval`), total distance, and RM cost.
7. `approvals` — Owner approval queue for Tier-2 actions with bilingual summaries and matched policy rules.
8. `audit_logs` — Append-only operational trail (`SELECT` and `INSERT` only under RLS).
9. `dex_uploads` — Record of uploaded `.dex` and `.csv` audit files and parsing warning counts.
10. `prediction_logs` — Live ML observability rows (`model_version`, `inference_mode`, `predicted_daily_p50/p80/p90`, `actual_observed_units`, `inference_latency_ms`).

## Security & Multi-Owner Isolation
- Every table has Row-Level Security enabled in `202612010002_rls_policies.sql`.
- Owners only access records where `auth.uid() = owner_id` (or via parent `machines.owner_id` for server-written `prediction_logs`).
