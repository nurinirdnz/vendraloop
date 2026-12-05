-- VendraLoop machines: when the stock was last checked (team feedback #8).
-- Owners plan trips from the stock numbers, so they need to see how old those
-- numbers are. This is set when the owner saves a stock update, taps
-- "Stock is still the same", or uploads a machine audit file.
-- The existing owner-only RLS on machines applies; no new table or policy.

ALTER TABLE public.machines
  ADD COLUMN IF NOT EXISTS stock_checked_at TIMESTAMPTZ;

-- Existing machines: use the last time any of their slots changed, or the day
-- the machine was added (the owner typed in the stock then). Never left empty.
UPDATE public.machines AS m
SET stock_checked_at = GREATEST(
  m.created_at,
  (SELECT MAX(s.updated_at) FROM public.slots AS s WHERE s.machine_id = m.id)
)
WHERE m.stock_checked_at IS NULL;

-- New machines: the stock typed in when the machine is added counts as a check.
ALTER TABLE public.machines
  ALTER COLUMN stock_checked_at SET DEFAULT NOW(),
  ALTER COLUMN stock_checked_at SET NOT NULL;
