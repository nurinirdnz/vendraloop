-- Shared demo account: move the demo's future-dated records back, so no demo
-- trip, problem, approval, audit entry or alert is dated later than now.
--
-- The problem (found 6 Dec 2026): the demo sample was saved on two clocks.
-- - Sale and restock times (sales_logs.sold_at, restock_logs.restocked_at)
--   and machines.created_at follow demo_readonly.accounts.data_as_of.
-- - Every other date (record times of sales and restocks, machine problems,
--   customer reports, audit file uploads, trips, approvals, the audit trail
--   and alerts) follows an older anchor that sits 18 h 45 min later.
-- Migration 202612060003 moved data_as_of back to "newest sale + 12 hours" so
-- the sales line up with "Bring dates up to today", but did not move the
-- second clock. Its rows ended up after data_as_of, and on 6 Dec 2026 05:20
-- UTC 1,300 of them were later than the current time (newest 20:18 that day).
-- machines.stock_checked_at (13:07 that day) was also later than now.
-- refresh_demo_data() moves every date by the same amount, so the gap would
-- stay after every refresh; it does not create the gap itself.
--
-- This migration, for each demo account:
-- 1. Finds how far the newest second-clock date sits after data_as_of.
-- 2. Moves every second-clock date back by that one amount, so the newest
--    lands on data_as_of and the order and spacing of events is kept.
--    dispatch_plans.plan_date moves by the same number of calendar days as
--    its created_at.
-- 3. Sets machines.stock_checked_at to data_as_of where it is later.
-- Sale and restock times, machines.created_at, data_as_of and saved guesses
-- (prediction_logs, fixed in 202612060005) are not touched. Running it again
-- changes nothing: the newest second-clock date is then on data_as_of.
--
-- Only accounts listed in demo_readonly.accounts are touched. The view-only
-- guard (202612060001) is switched off for this one transaction only
-- (set_config(..., TRUE) = SET LOCAL) and switched on again at the end.
-- Stock, items, prices, statuses and amounts are never changed.

DO $$
DECLARE
  v_account RECORD;
  v_newest TIMESTAMPTZ;
  v_shift INTERVAL;
BEGIN
  PERFORM set_config('vendraloop.allow_demo_changes', 'on', TRUE);

  FOR v_account IN SELECT owner_id, data_as_of FROM demo_readonly.accounts LOOP
    SELECT max(x) INTO v_newest FROM (
      SELECT max(created_at) AS x FROM public.sales_logs WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(created_at) FROM public.restock_logs WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(GREATEST(reported_at, resolved_at, created_at)) FROM public.health_issues WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(GREATEST(created_at, resolved_at)) FROM public.customer_reports WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(created_at) FROM public.dex_uploads WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(created_at) FROM public.dispatch_plans WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(GREATEST(decided_at, created_at)) FROM public.approvals WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(created_at) FROM public.audit_logs WHERE owner_id = v_account.owner_id
      UNION ALL SELECT max(GREATEST(created_at, read_at, resolved_at)) FROM public.notifications WHERE owner_id = v_account.owner_id
    ) AS newest;

    v_shift := v_newest - v_account.data_as_of;
    IF v_shift > INTERVAL '0' THEN
      UPDATE public.sales_logs SET created_at = created_at - v_shift WHERE owner_id = v_account.owner_id;
      UPDATE public.restock_logs SET created_at = created_at - v_shift WHERE owner_id = v_account.owner_id;
      UPDATE public.health_issues
        SET reported_at = reported_at - v_shift, resolved_at = resolved_at - v_shift, created_at = created_at - v_shift
        WHERE owner_id = v_account.owner_id;
      UPDATE public.customer_reports
        SET created_at = created_at - v_shift, resolved_at = resolved_at - v_shift
        WHERE owner_id = v_account.owner_id;
      UPDATE public.dex_uploads SET created_at = created_at - v_shift WHERE owner_id = v_account.owner_id;
      UPDATE public.dispatch_plans
        SET plan_date = plan_date - (created_at::DATE - (created_at - v_shift)::DATE), created_at = created_at - v_shift
        WHERE owner_id = v_account.owner_id;
      UPDATE public.approvals
        SET decided_at = decided_at - v_shift, created_at = created_at - v_shift
        WHERE owner_id = v_account.owner_id;
      UPDATE public.audit_logs SET created_at = created_at - v_shift WHERE owner_id = v_account.owner_id;
      UPDATE public.notifications
        SET created_at = created_at - v_shift, read_at = read_at - v_shift, resolved_at = resolved_at - v_shift
        WHERE owner_id = v_account.owner_id;
    END IF;

    UPDATE public.machines SET stock_checked_at = v_account.data_as_of
      WHERE owner_id = v_account.owner_id AND stock_checked_at > v_account.data_as_of;
  END LOOP;

  PERFORM set_config('vendraloop.allow_demo_changes', 'off', TRUE);
END;
$$;
