# Supabase PostgreSQL Migrations (`supabase/`)

`supabase/migrations/` is the single source of truth for VendraLoop's PostgreSQL schema, Row-Level Security (RLS) policies, and role permissions.

## Applying Migrations in Supabase
1. Open your Supabase project SQL Editor (or run via the Supabase CLI).
2. Apply all eight migrations in strict numerical order:
  - `migrations/202612010001_initial_schema.sql`
  - `migrations/202612010002_rls_policies.sql`
  - `migrations/202612020001_grant_authenticated.sql`
  - `migrations/202612030001_grant_service_role.sql`
  - `migrations/202612050001_owner_settings.sql` (owner settings such as the Restock budget, with its own owner-only RLS)
  - `migrations/202612050002_owner_repair_contact.sql` (repair person name and WhatsApp number on `owner_settings`)
  - `migrations/202612050003_machine_stock_checked_at.sql` (when each machine's stock was last checked, on `machines`)
  - `migrations/202612050004_save_stock_update_function.sql` (`save_stock_update`: saves a stock check-in in one transaction and refuses it if another phone changed the stock first; runs under the owner's RLS)
3. Optional simulated demo seeds:
  - Single-machine starter seed: replace `<OWNER_UUID>` in `seed/dev_seed_shah_alam.sql` with a registered test user's UUID from `auth.users`, then run it.
  - 20-machine Shah Alam pilot fleet seed: replace `<OWNER_UUID>` in `seed/demo_fleet_20_shah_alam.sql` (clearly marked simulated demo data) with a test user's UUID from `auth.users`, then run it.

## Security Rules
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/` or commit real user UUIDs or credentials into SQL files.
- All owner-facing tables enforce `auth.uid() = owner_id` via RLS (`202612010002_rls_policies.sql`).
- `202612020001_grant_authenticated.sql` grants table access to signed-in `authenticated` users under RLS, while `202612030001_grant_service_role.sql` grants backend `service_role` access for server-side `prediction_logs` and operational orchestration.
- `audit_logs` permits `SELECT` and `INSERT` only (append-only trail).
