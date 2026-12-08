-- VendraLoop security hardening (8 Dec 2026 audit).
--
-- 1. The shared demo account's password is public on purpose, so a visitor must
--    not be able to change its password, email or phone and lock judges out.
-- 2. Rows an owner writes must point at the owner's own machine, slot, plan or
--    problem. Before this, row security checked only owner_id, so an owner who
--    knew another owner's machine id could attach rows to it.
-- 3. set_updated_at gets a fixed search_path like every other function.
--
-- Safe to run more than once. Apply after 202612070004.

-- 1. Demo account sign-in details cannot be changed ------------------------------

CREATE OR REPLACE FUNCTION demo_readonly.block_demo_credential_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  -- Team escape hatch (SQL editor only): SET LOCAL vendraloop.allow_demo_credentials = 'on';
  IF current_setting('vendraloop.allow_demo_credentials', TRUE) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM demo_readonly.accounts WHERE owner_id = NEW.id) THEN
    RETURN NEW;
  END IF;
  IF NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.phone IS DISTINCT FROM OLD.phone
     OR COALESCE(NEW.email_change, '') IS DISTINCT FROM COALESCE(OLD.email_change, '')
     OR COALESCE(NEW.phone_change, '') IS DISTINCT FROM COALESCE(OLD.phone_change, '') THEN
    RAISE EXCEPTION 'DEMO_ACCOUNT_LOCKED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION demo_readonly.block_demo_credential_changes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS block_demo_credential_changes ON auth.users;
CREATE TRIGGER block_demo_credential_changes
BEFORE UPDATE ON auth.users
FOR EACH ROW EXECUTE FUNCTION demo_readonly.block_demo_credential_changes();

-- 2. Rows must point at the owner's own records --------------------------------
-- USING stays as before; only WITH CHECK (what may be written) gets stricter.
-- The sub-selects run under the caller's own row security on machines and slots.

ALTER POLICY "slots_owner_all" ON public.slots
  WITH CHECK (
    auth.uid() = slots.owner_id
    AND EXISTS (SELECT 1 FROM public.machines m WHERE m.id = slots.machine_id AND m.owner_id = auth.uid())
  );

ALTER POLICY "sales_logs_owner_all" ON public.sales_logs
  WITH CHECK (
    auth.uid() = sales_logs.owner_id
    AND EXISTS (SELECT 1 FROM public.machines m WHERE m.id = sales_logs.machine_id AND m.owner_id = auth.uid())
    AND (sales_logs.slot_id IS NULL OR EXISTS (
      SELECT 1 FROM public.slots s WHERE s.id = sales_logs.slot_id AND s.owner_id = auth.uid() AND s.machine_id = sales_logs.machine_id
    ))
  );

ALTER POLICY "restock_logs_owner_all" ON public.restock_logs
  WITH CHECK (
    auth.uid() = restock_logs.owner_id
    AND EXISTS (SELECT 1 FROM public.machines m WHERE m.id = restock_logs.machine_id AND m.owner_id = auth.uid())
    AND (restock_logs.slot_id IS NULL OR EXISTS (
      SELECT 1 FROM public.slots s WHERE s.id = restock_logs.slot_id AND s.owner_id = auth.uid() AND s.machine_id = restock_logs.machine_id
    ))
  );

ALTER POLICY "health_issues_owner_all" ON public.health_issues
  WITH CHECK (
    auth.uid() = health_issues.owner_id
    AND EXISTS (SELECT 1 FROM public.machines m WHERE m.id = health_issues.machine_id AND m.owner_id = auth.uid())
  );

ALTER POLICY "dex_uploads_owner_all" ON public.dex_uploads
  WITH CHECK (
    auth.uid() = dex_uploads.owner_id
    AND (dex_uploads.machine_id IS NULL OR EXISTS (
      SELECT 1 FROM public.machines m WHERE m.id = dex_uploads.machine_id AND m.owner_id = auth.uid()
    ))
  );

ALTER POLICY "approvals_owner_all" ON public.approvals
  WITH CHECK (
    auth.uid() = approvals.owner_id
    AND (approvals.dispatch_plan_id IS NULL OR EXISTS (
      SELECT 1 FROM public.dispatch_plans p WHERE p.id = approvals.dispatch_plan_id AND p.owner_id = auth.uid()
    ))
  );

ALTER POLICY "customer_reports_owner_update" ON public.customer_reports
  WITH CHECK (
    auth.uid() = customer_reports.owner_id
    AND (customer_reports.health_issue_id IS NULL OR EXISTS (
      SELECT 1 FROM public.health_issues h WHERE h.id = customer_reports.health_issue_id AND h.owner_id = auth.uid()
    ))
  );

-- 3. Fixed search_path ------------------------------------------------------------

ALTER FUNCTION public.set_updated_at() SET search_path = '';
