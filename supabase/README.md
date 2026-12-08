# Supabase PostgreSQL Migrations (`supabase/`)

`supabase/migrations/` is the single source of truth for VendraLoop's PostgreSQL schema, Row-Level Security (RLS) policies, and role permissions.

## Applying Migrations in Supabase

For a disposable local or staging project, apply all files in [`migrations/`](migrations/) in numerical order using the Supabase CLI or SQL Editor. For an existing project, verify which migrations are already applied and apply the outstanding ones in order. The legal release requires all four `20261207000*` migrations, including `202612070004_activate_revised_legal_documents.sql`, because the compatible frontend sends Terms 2.0 and Privacy 2.0. Follow the [production release and recovery procedure](../docs/LEGAL_CONSENT.md#production-release) for a production project.

## Creating test owner accounts

After the legal acceptance trigger is installed, Supabase Authentication's **Add user** workflow is rejected because it creates an Auth user without the application's legal acknowledgement. The trigger checks the acknowledgement and current document versions on every insert into `auth.users`. If either check fails, account creation is rolled back.

Use the application's **Create account** flow against the disposable project. Review and acknowledge both documents, submit registration, then confirm the email if required. Supabase records the accepted versions and the database timestamp in the same transaction that creates the Auth user. Keep the trigger enabled for test accounts.

For simulated demo data, use the registered test owner's UUID from `auth.users` as `<OWNER_UUID>` in either the [single-machine starter seed](seed/dev_seed_shah_alam.sql) or the [20-machine Shah Alam seed](seed/demo_fleet_20_shah_alam.sql). Run the chosen seed only in the disposable project.

## Security Rules
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/` or commit real user UUIDs or credentials into SQL files.
- All owner-facing tables enforce `auth.uid() = owner_id` via RLS (`202612010002_rls_policies.sql`).
- `202612020001_grant_authenticated.sql` grants table access to signed-in `authenticated` users under RLS, while `202612030001_grant_service_role.sql` grants backend `service_role` access for server-side `prediction_logs` and operational orchestration.
- `audit_logs` permits `SELECT` and `INSERT` only (append-only trail).
