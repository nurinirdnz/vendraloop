-- Grant schema and table access to backend `service_role` operations.
-- Supabase `service_role` bypasses RLS, enabling server-side prediction logging and ops orchestration.

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.machines, public.slots, public.sales_logs,
     public.restock_logs, public.health_issues,
     public.dispatch_plans, public.approvals,
     public.audit_logs, public.dex_uploads, public.prediction_logs
  TO service_role;
