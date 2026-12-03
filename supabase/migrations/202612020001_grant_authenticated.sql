-- Grant schema and table access to signed-in Supabase `authenticated` users
-- and backend `service_role` operations.
-- Row-Level Security (RLS) policies still enforce strict owner_id isolation
-- for `authenticated` sessions.

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.machines, public.slots, public.sales_logs,
     public.restock_logs, public.health_issues,
     public.dispatch_plans, public.approvals,
     public.audit_logs, public.dex_uploads, public.prediction_logs
  TO authenticated, service_role;
