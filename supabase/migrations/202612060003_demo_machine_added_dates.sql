-- Shared demo account: give the demo machines an "added" date that comes
-- before their sales, so the demo shows the trained model (README Gap 1).
--
-- The problem: the demo sample has 14 days of sales (from 21 Nov 2026), but
-- its machines were saved with created_at = 5 Dec 2026, after those sales.
-- The app counts sales history from the day a machine was added
-- (apps/web/src/features/decision/nextVisit.ts, summariseSales), so it saw
-- about 1 day of history, below the 14 days the trained model needs
-- (backend cold_start_min_days). Every demo estimate used the starter
-- estimate instead: on 6 Dec 2026 all 1,440 demo rows in prediction_logs said
-- cold_start_prior. For a real owner the rule is right (a machine cannot sell
-- before it is added); only the demo sample was inconsistent.
--
-- This migration:
-- 1. Moves each demo machine's created_at to one day before its first saved
--    sale (never later than it is now).
-- 2. Lines the sample up so the next "Bring dates up to today" puts the newest
--    demo sale half a day before the moment the button is pressed, so
--    yesterday is a full day of sales instead of an empty one.
-- 3. Updates public.refresh_demo_data() so it also moves machines.created_at
--    forward by the same amount as every other date. The sample then keeps
--    its shape after each refresh: each machine is still "added" one day
--    before its first sale, with 14 full days of sales behind it.
--
-- Only accounts listed in demo_readonly.accounts are touched. The view-only
-- guard (202612060001) is switched off for this one transaction only
-- (set_config(..., TRUE) = SET LOCAL) and switched on again at the end.
-- Stock, items, prices, statuses and amounts are never changed.

DO $$
DECLARE
  -- How long before the moment of the next refresh the newest sale should sit.
  c_newest_sale_age CONSTANT INTERVAL := INTERVAL '12 hours';
BEGIN
  PERFORM set_config('vendraloop.allow_demo_changes', 'on', TRUE);

  UPDATE public.machines m
  SET created_at = first_sale.sold_at - INTERVAL '1 day'
  FROM (
    SELECT s.machine_id, min(s.sold_at) AS sold_at
    FROM public.sales_logs s
    WHERE s.owner_id IN (SELECT owner_id FROM demo_readonly.accounts)
    GROUP BY s.machine_id
  ) AS first_sale
  WHERE m.id = first_sale.machine_id
    AND m.owner_id IN (SELECT owner_id FROM demo_readonly.accounts)
    AND m.created_at > first_sale.sold_at - INTERVAL '1 day';

  UPDATE demo_readonly.accounts a
  SET data_as_of = LEAST(newest.sold_at + c_newest_sale_age, NOW())
  FROM (
    SELECT s.owner_id, max(s.sold_at) AS sold_at
    FROM public.sales_logs s
    WHERE s.owner_id IN (SELECT owner_id FROM demo_readonly.accounts)
    GROUP BY s.owner_id
  ) AS newest
  WHERE newest.owner_id = a.owner_id;

  PERFORM set_config('vendraloop.allow_demo_changes', 'off', TRUE);
END;
$$;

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
  UPDATE public.prediction_logs SET created_at = created_at + v_shift WHERE owner_id = v_owner;

  UPDATE demo_readonly.accounts SET data_as_of = NOW() WHERE owner_id = v_owner;

  PERFORM set_config('vendraloop.allow_demo_changes', 'off', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_demo_data() TO authenticated;
