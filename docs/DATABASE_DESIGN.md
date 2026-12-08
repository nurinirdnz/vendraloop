# VendraLoop Database Design (`supabase/migrations/`)

## App Tables (15 tables in `public`)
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

12. `customer_reports` — Problem reports that customers send by scanning a machine's QR sticker, without an account. Owners can read them and change only the status (`pending` / `seen` / `resolved`) and the linked repair issue. Marking a report `resolved` removes the optional customer phone number.
13. `notifications` — One row per owner alert (low or empty slot, customer report, repair problem found by the backend, approval waiting). Database triggers create the rows; owners can read, mark read and remove their own rows but never create them.
14. `notification_preferences` — Each owner's phone alert settings: alert kinds, quiet hours in Malaysia time and language.
15. `push_subscriptions` — Each browser that an owner allowed to receive phone alerts.

## Other Schemas
- `demo_readonly.accounts` — Lists the shared demo account so the database blocks every change it tries to make.
- `legal.release`, `legal.acceptances`, `legal.training_preferences`, `legal.training_preference_events` — The active Terms of Use and Privacy Policy versions, each owner's acceptance record, and the optional training choice with its history. Apps cannot write these tables directly. See [LEGAL_CONSENT.md](LEGAL_CONSENT.md).

## Migration Order & Role Permissions
1. `202612010001_initial_schema.sql` — Creates the first 10 tables, constraints, and indexes.
2. `202612010002_rls_policies.sql` — Enables Row-Level Security (RLS) on every table and defines owner-isolation policies.
3. `202612020001_grant_authenticated.sql` — Grants `USAGE` on schema `public` and table privileges to signed-in `authenticated` users (bounded by RLS).
4. `202612030001_grant_service_role.sql` — Grants schema and table privileges to backend `service_role` operations (used by FastAPI for `prediction_logs` writes and ops orchestration).
5. `202612050001_owner_settings.sql` — Creates `owner_settings` with its own owner-only RLS (`SELECT`, `INSERT`, `UPDATE`; no `DELETE`) and grants signed-in `authenticated` users access.
6. `202612050002_owner_repair_contact.sql` — Adds the repair person columns to `owner_settings` (covered by its existing owner-only RLS).
7. `202612050003_machine_stock_checked_at.sql` — Adds `machines.stock_checked_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`), when the stock was last checked. Existing machines are filled in from their latest slot change (or the day they were added). It is updated by every stock save, the "Stock is still the same" button, and audit file uploads that apply stock numbers. Stock checked 3 or more days ago shows a "check the stock first" warning on Machines, Home and Restock (covered by the existing owner-only RLS on `machines`).
8. `202612050004_save_stock_update_function.sql` — `save_stock_update`: saves a stock check-in (sales, refills, slot counts and check time) in one step, and refuses it if another phone changed the stock first.
9. `202612050005_customer_reports.sql` — Creates `customer_reports` and the QR report functions (`get_report_machine`, `submit_customer_report`, `renew_report_token`, `turn_customer_report_into_issue`).
10. `202612050006_notifications.sql` — Creates `notifications`, `notification_preferences` and `push_subscriptions`, plus the triggers that create alerts. Setup: [NOTIFICATIONS.md](NOTIFICATIONS.md).
11. `202612060001_demo_account_view_only.sql` — Makes the shared demo account view only.
12. `202612060002` to `202612060006` — Add and fix **Bring dates up to today** (`refresh_demo_data`) for the demo account, so sample dates stay current and never land in the future.
13. `202612070001_legal_acceptance.sql` — Creates the `legal` tables and checks that every new account accepted the current documents, in the same step that creates the account.
14. `202612070002_legal_owner_access.sql` — Owners must accept the current documents before they can read or change their data. The QR report page and the demo stay open.
15. `202612070003_training_preference_history.sql` — Keeps a history of changes to the optional training choice.
16. `202612070004_activate_revised_legal_documents.sql` — Makes Terms 2.0 and Privacy 2.0 the active versions.

## Security & Multi-Owner Isolation
- Every table in `public` has Row-Level Security enabled (`202612010002_rls_policies.sql`, plus the migration that creates each later table).
- Owners only access records where `auth.uid() = owner_id` (or via parent `machines.owner_id` for server-written `prediction_logs`).
- Seed scripts in `supabase/seed/` (`dev_seed_shah_alam.sql` and `demo_fleet_20_shah_alam.sql`) contain simulated demo data only and use `<OWNER_UUID>` placeholders with zero hardcoded credentials or personal data.
