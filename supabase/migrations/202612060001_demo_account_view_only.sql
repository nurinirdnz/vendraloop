-- Shared demo account: view only.
--
-- Hackathon judges and other visitors all sign in to one shared demo account.
-- To make sure every visitor sees the same sample, and that two visitors at
-- the same time never change each other's view, the database refuses every
-- change to the demo account's data. The website also swaps its save buttons
-- for a short note on the demo (apps/web/src/features/auth/DemoViewOnlyNote.tsx),
-- but the database rule is what really enforces it.
--
-- How it works:
--   * demo_readonly.accounts lists the view-only accounts. Add the demo
--     owner once per environment (service role / SQL editor only):
--       INSERT INTO demo_readonly.accounts (owner_id)
--       SELECT id FROM auth.users WHERE email = '<demo email>';
--   * A BEFORE trigger on every owner table raises an error for any insert,
--     update or delete of a listed owner's rows. Triggers run for every role,
--     so this also covers the backend (service role) and database functions
--     such as save_stock_update and submit_customer_report.
--   * To change the demo data on purpose (for example to refresh the sample),
--     run the changes in one transaction that starts with:
--       SET LOCAL vendraloop.allow_demo_changes = 'on';
--     The same is needed to delete the demo account itself.
--   * prediction_logs is left out on purpose: the backend writes forecast logs
--     there while visitors look around, and they are not owner data.
--
-- Additive only: one private schema, one table, one function and triggers.
-- Nothing changes for any account that is not listed.

CREATE SCHEMA IF NOT EXISTS demo_readonly;
REVOKE ALL ON SCHEMA demo_readonly FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS demo_readonly.accounts (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON demo_readonly.accounts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.block_demo_account_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owners UUID[];
BEGIN
  IF current_setting('vendraloop.allow_demo_changes', TRUE) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  v_owners := CASE TG_OP
    WHEN 'INSERT' THEN ARRAY[NEW.owner_id]
    WHEN 'DELETE' THEN ARRAY[OLD.owner_id]
    ELSE ARRAY[OLD.owner_id, NEW.owner_id]
  END;

  IF EXISTS (SELECT 1 FROM demo_readonly.accounts WHERE owner_id = ANY (v_owners)) THEN
    RAISE EXCEPTION 'The demo account is view only'
      USING ERRCODE = '42501', HINT = 'demo_view_only';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION public.block_demo_account_changes() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'machines', 'slots', 'sales_logs', 'restock_logs', 'health_issues',
    'customer_reports', 'dispatch_plans', 'approvals', 'audit_logs', 'dex_uploads',
    'owner_settings', 'notifications', 'notification_preferences', 'push_subscriptions'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_demo_view_only ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_demo_view_only BEFORE INSERT OR UPDATE OR DELETE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.block_demo_account_changes()',
      v_table
    );
  END LOOP;
END;
$$;
