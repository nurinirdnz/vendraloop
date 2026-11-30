-- VendraLoop Row-Level Security (RLS) Policies
-- Enforces strict multi-owner tenant isolation at the PostgreSQL layer:
-- an authenticated user can only read or modify rows where `auth.uid() = owner_id`.

ALTER TABLE public.machines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restock_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dex_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prediction_logs ENABLE ROW LEVEL SECURITY;

-- Machines
CREATE POLICY "machines_owner_all" ON public.machines
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Slots
CREATE POLICY "slots_owner_all" ON public.slots
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Sales Logs
CREATE POLICY "sales_logs_owner_all" ON public.sales_logs
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Restock Logs
CREATE POLICY "restock_logs_owner_all" ON public.restock_logs
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Health Issues
CREATE POLICY "health_issues_owner_all" ON public.health_issues
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Dispatch Plans
CREATE POLICY "dispatch_plans_owner_all" ON public.dispatch_plans
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Approvals
CREATE POLICY "approvals_owner_all" ON public.approvals
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Audit Logs (owners may read and insert their own trail; updates/deletes disallowed)
CREATE POLICY "audit_logs_owner_select" ON public.audit_logs
  FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY "audit_logs_owner_insert" ON public.audit_logs
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

-- DEX Uploads
CREATE POLICY "dex_uploads_owner_all" ON public.dex_uploads
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Prediction Logs (owners may read predictions belonging to their machines)
CREATE POLICY "prediction_logs_owner_select" ON public.prediction_logs
  FOR SELECT USING (
    auth.uid() = owner_id
    OR EXISTS (
      SELECT 1 FROM public.machines m
      WHERE m.id = prediction_logs.machine_id AND m.owner_id = auth.uid()
    )
  );
