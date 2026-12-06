-- Shared demo account: bring back saved guesses that were dated in the future.
--
-- The problem: before 202612060004, "Bring dates up to today"
-- (public.refresh_demo_data) moved every saved guess in prediction_logs
-- forward, including guesses made after the previous refresh. Those were
-- pushed past the current time. On 6 Dec 2026, 1,440 demo guesses were dated
-- between 6 Dec 13:17 and 7 Dec 01:16 UTC (9:17pm to 9:16am Malaysia time),
-- while the database clock read about 02:48 UTC on 6 Dec. 202612060004 stops
-- new ones being made; this one-off fix repairs the ones already there.
--
-- What it does, for each demo account only:
-- 1. Finds that account's guesses dated after NOW().
-- 2. Moves all of them back by the same amount, so the newest one lands on
--    the account's last refresh time (demo_readonly.accounts.data_as_of).
--    One shared amount keeps their order and the gaps between them.
-- 3. They then count as "made before the last refresh", so the next
--    "Bring dates up to today" moves them forward with the rest of the
--    sample, the same as every other older demo guess.
--
-- Only the created_at date of future-dated guesses in accounts listed in
-- demo_readonly.accounts changes. Real owners' guesses, guesses with a normal
-- date, and every estimate number stay exactly as they are. prediction_logs
-- is not covered by the view-only guard (202612060001), so no bypass is
-- needed. Safe to run again: once no demo guess is in the future, it
-- changes nothing.

UPDATE public.prediction_logs p
SET created_at = p.created_at - future.shift
FROM (
  SELECT l.owner_id, max(l.created_at) - a.data_as_of AS shift
  FROM public.prediction_logs l
  JOIN demo_readonly.accounts a ON a.owner_id = l.owner_id
  WHERE l.created_at > NOW()
  GROUP BY l.owner_id, a.data_as_of
) AS future
WHERE p.owner_id = future.owner_id
  AND p.created_at > NOW()
  AND future.shift > INTERVAL '0';
