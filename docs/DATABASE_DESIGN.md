# VendraLoop Database Design (`supabase/migrations/`)

## Relational Tables (11 Tables)
1. `machines` — Owner-scoped vending machine registry with location, Shah Alam district, GPS coordinates, status, and `stock_checked_at` (when the stock was last checked).
2. `slots` — Individual machine selections linked to `machines` (`ON DELETE CASCADE`), storing `capacity`, `current_stock` (`<= capacity`), MYR costs (`wholesale_cost_rm`, `retail_price_rm`), and `empty_earlier_flag`.
3. `sales_logs` — Daily or transactional unit sales and RM revenue (`manual`, `dex_upload`, or `csv_upload`).
4. `restock_logs` — Historical restocking events recording `units_added`, `stock_before`, `stock_after`, and `restock_cost_rm`.
5. `health_issues` — Machine cooling, coil jam, payment, or power issues with `bundled_with_refill` workflow status.
6. `dispatch_plans` — Planned refill/repair trips with tier (`tier_1_auto` / `tier_2_owner_approval`), total distance, and RM cost.
7. `approvals` — Owner approval queue for Tier-2 actions with bilingual summaries and matched policy rules.
8. `audit_logs` — Append-only operational trail (`SELECT` and `INSERT` only under RLS).
9. `dex_uploads` — Record of uploaded `.dex` and `.csv` audit files and parsing warning counts.
10. `prediction_logs` — Live ML observability rows (`model_version`, `inference_mode`, `predicted_daily_p50/p80/p90`, `actual_observed_units`, `inference_latency_ms`).
11. `owner_settings` — One row per owner (`owner_id` primary key) for shop-wide settings. Holds `restock_budget_rm` (`NUMERIC(10,2)`, `NULL` = no budget, `CHECK >= 0`) used by the Restock page to pick what to buy first, plus the owner's repair person (`repair_contact_name` 1–60 characters, `repair_contact_phone` 8–15 digits with country code) used for the WhatsApp repair message on Machines.

## Migration Order & Role Permissions
1. `202612010001_initial_schema.sql` — Creates all 10 relational tables, constraints, and indexes.
2. `202612010002_rls_policies.sql` — Enables Row-Level Security (RLS) on every table and defines owner-isolation policies.
3. `202612020001_grant_authenticated.sql` — Grants `USAGE` on schema `public` and table privileges to signed-in `authenticated` users (bounded by RLS).
4. `202612030001_grant_service_role.sql` — Grants schema and table privileges to backend `service_role` operations (used by FastAPI for `prediction_logs` writes and ops orchestration).
5. `202612050001_owner_settings.sql` — Creates `owner_settings` with its own owner-only RLS (`SELECT`, `INSERT`, `UPDATE`; no `DELETE`) and grants signed-in `authenticated` users access.
6. `202612050002_owner_repair_contact.sql` — Adds the repair person columns to `owner_settings` (covered by its existing owner-only RLS).
7. `202612050003_machine_stock_checked_at.sql` — Adds `machines.stock_checked_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`), when the stock was last checked. Existing machines are filled in from their latest slot change (or the day they were added). It is updated by every stock save, the "Stock is still the same" button, and audit file uploads that apply stock numbers. Stock checked 3 or more days ago shows a "check the stock first" warning on Machines, Home and Restock (covered by the existing owner-only RLS on `machines`).

## Security & Multi-Owner Isolation
- Every table has Row-Level Security enabled (`202612010002_rls_policies.sql`, plus `202612050001_owner_settings.sql` for `owner_settings`).
- Owners only access records where `auth.uid() = owner_id` (or via parent `machines.owner_id` for server-written `prediction_logs`).
- Seed scripts in `supabase/seed/` (`dev_seed_shah_alam.sql` and `demo_fleet_20_shah_alam.sql`) contain simulated demo data only and use `<OWNER_UUID>` placeholders with zero hardcoded credentials or personal data.
