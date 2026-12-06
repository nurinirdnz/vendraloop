-- Shared demo account: "Bring dates up to today" no longer moves fresh guesses.
--
-- The problem: public.refresh_demo_data() moved every saved guess
-- (prediction_logs) of the demo account forward by the time since the last
-- refresh. Visitors keep making new guesses while the demo is view only
-- (prediction_logs is the one table the view-only guard leaves open), and a
-- guess made after the last refresh already has a real, current time. Moving
-- it pushed it into the future: on 6 Dec 2026 the demo's newest guess was
-- dated 7 Dec 2026.
--
-- The fix: only guesses made at or before the last refresh (created_at <=
-- data_as_of) move with the sample. Guesses made since then keep their time.
-- Nothing else in the function changes.
--
-- Rows that were already moved into the future are left as they are: they
-- are newer than data_as_of, so no later refresh moves them again, and their
-- dates become ordinary past dates on their own.
--
-- Replaces one function only. No table, row or permission is changed.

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

  -- created_at moves too, so sales never end up before the day the machine was added.
  UPDATE public.machines
    SET created_at = created_at + v_shift, stock_checked_at = stock_checked_at + v_shift
    WHERE owner_id = v_owner;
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
  -- Saved guesses: only the ones made before the last refresh move with the
  -- sample. A guess a visitor made after it already has a real, current time.
  UPDATE public.prediction_logs
    SET created_at = created_at + v_shift
    WHERE owner_id = v_owner AND created_at <= v_as_of;

  UPDATE demo_readonly.accounts SET data_as_of = NOW() WHERE owner_id = v_owner;

  PERFORM set_config('vendraloop.allow_demo_changes', 'off', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_demo_data() TO authenticated;
