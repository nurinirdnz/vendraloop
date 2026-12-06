-- Shared demo account: "Bring dates up to today".
--
-- The demo is view only (202612060001), so its sample never changes, but its
-- dates get older every day: "5 hours ago" alerts turn into "3 days ago", the
-- trip waiting for approval is dated last week, and the sales history slides
-- out of the last 14 days. public.refresh_demo_data() moves every date of the
-- caller's demo rows forward by the time since the last refresh, so the sample
-- looks the same as on the day it was made. Nothing else is changed.
--
-- * Only an account listed in demo_readonly.accounts can run it, and only for
--   its own rows. It turns vendraloop.allow_demo_changes on for this one
--   transaction only (set_config(..., TRUE) = SET LOCAL), then off again.
-- * demo_readonly.accounts.data_as_of remembers when the dates were last
--   moved, so pressing the button twice in a row does nothing the second time.
-- * Stock, items, statuses and amounts are never touched, and no alert is
--   created or sent to a phone.
--
-- Additive only: one new column on the private demo table and one function.

ALTER TABLE demo_readonly.accounts ADD COLUMN IF NOT EXISTS data_as_of TIMESTAMPTZ;

-- Existing demo accounts: their newest history line is the closest record of
-- when the sample was made.
UPDATE demo_readonly.accounts a
SET data_as_of = COALESCE(
  (SELECT max(l.created_at) FROM public.audit_logs l WHERE l.owner_id = a.owner_id),
  a.added_at
)
WHERE a.data_as_of IS NULL;

ALTER TABLE demo_readonly.accounts ALTER COLUMN data_as_of SET DEFAULT NOW();
ALTER TABLE demo_readonly.accounts ALTER COLUMN data_as_of SET NOT NULL;

CREATE OR REPLACE FUNCTION public.refresh_demo_data()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_min_gap CONSTANT INTERVAL := INTERVAL '1 minute';
  v_owner UUID := auth.uid();
  v_as_of TIMESTAMPTZ;
  v_shift INTERVAL;
  v_days INTEGER;
BEGIN
  SELECT data_as_of INTO v_as_of FROM demo_readonly.accounts WHERE owner_id = v_owner;
  IF v_as_of IS NULL THEN
    RAISE EXCEPTION 'Only the demo account can be refreshed' USING ERRCODE = '42501';
  END IF;

  v_shift := NOW() - v_as_of;
  IF v_shift < c_min_gap THEN
    RETURN;
  END IF;
  v_days := CURRENT_DATE - v_as_of::DATE;

  PERFORM set_config('vendraloop.allow_demo_changes', 'on', TRUE);

  UPDATE public.machines SET stock_checked_at = stock_checked_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.sales_logs SET sold_at = sold_at + v_shift, created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.restock_logs SET restocked_at = restocked_at + v_shift, created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.health_issues
    SET reported_at = reported_at + v_shift, resolved_at = resolved_at + v_shift, created_at = created_at + v_shift
    WHERE owner_id = v_owner;
  UPDATE public.customer_reports
    SET created_at = created_at + v_shift, resolved_at = resolved_at + v_shift
    WHERE owner_id = v_owner;
  UPDATE public.dex_uploads SET created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.dispatch_plans SET plan_date = plan_date + v_days, created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.approvals SET decided_at = decided_at + v_shift, created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.audit_logs SET created_at = created_at + v_shift WHERE owner_id = v_owner;
  UPDATE public.notifications
    SET created_at = created_at + v_shift, read_at = read_at + v_shift, resolved_at = resolved_at + v_shift
    WHERE owner_id = v_owner;
  UPDATE public.prediction_logs SET created_at = created_at + v_shift WHERE owner_id = v_owner;

  UPDATE demo_readonly.accounts SET data_as_of = NOW() WHERE owner_id = v_owner;

  PERFORM set_config('vendraloop.allow_demo_changes', 'off', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_demo_data() TO authenticated;
