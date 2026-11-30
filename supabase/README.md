# Supabase PostgreSQL Migrations (`supabase/`)

`supabase/migrations/` is the single source of truth for VendraLoop's PostgreSQL schema and Row-Level Security (RLS) policies.

## Applying Migrations in Supabase
1. Open your Supabase project SQL Editor (or run via the Supabase CLI).
2. Apply migrations in strict numerical order:
   - `migrations/202612010001_initial_schema.sql`
   - `migrations/202612010002_rls_policies.sql`
3. Optional local development seed: replace `<OWNER_UUID>` in `seed/dev_seed_shah_alam.sql` with a registered test user's UUID from `auth.users`, then run it.

## Security Rules
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/`.
- All owner-facing tables enforce `auth.uid() = owner_id` via RLS.
- `audit_logs` permits `SELECT` and `INSERT` only (append-only trail).
