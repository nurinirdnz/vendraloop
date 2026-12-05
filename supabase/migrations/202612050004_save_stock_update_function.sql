-- VendraLoop: save a stock check-in in one go (team testing feedback, Dec 2026).
--
-- Before this, the app wrote the sales log, the refill log, each slot count and
-- the machine's check time as separate requests and tried to undo them itself if
-- one failed. With weak signal at the machine the undo could fail too, leaving a
-- sale recorded but the slot count unchanged, so the next save counted it again.
--
-- This function does every write inside one database transaction: either all of
-- it is saved or none of it is. It also locks each slot and refuses the save if
-- the stock is no longer what the phone saw (another phone saved in between),
-- raising 'STOCK_CHANGED' so the app can ask the owner to refresh.
--
-- SECURITY INVOKER: it runs as the signed-in owner, so the normal
-- `auth.uid() = owner_id` RLS rules and CHECK constraints still apply to every row.
--
-- p_changes: JSON array, one object per changed slot:
--   slot_id        UUID     the slot
--   expected_stock INTEGER  the saved stock the phone showed before editing (units)
--   new_stock      INTEGER  stock in the slot after this save (units)
--   empty_earlier  BOOLEAN  "Ran empty earlier?" flag
--   counted_stock  INTEGER  optional, Complete refill only: what was counted before
--                           refilling (0 to new_stock); left out for a normal update
-- Units sold and units put in are split exactly as `splitStockChange` in
-- apps/web/src/lib/supabase.ts: the lower of "counted" and "saved" is where the
-- refill starts. Revenue uses the slot's sell price and refill cost its buy price.
-- An empty array only sets the machine's check time ("Stock is still the same").
-- Returns the check time saved on the machine.

CREATE OR REPLACE FUNCTION public.save_stock_update(
  p_machine_id UUID,
  p_changes JSONB
) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_owner UUID := auth.uid();
  v_now TIMESTAMPTZ := NOW();
  v_change JSONB;
  v_slot public.slots%ROWTYPE;
  v_new_stock INTEGER;
  v_counted INTEGER;
  v_refill_from INTEGER;
  v_units_sold INTEGER;
  v_units_added INTEGER;
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'NOT_SIGNED_IN' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(COALESCE(p_changes, '[]'::JSONB)) <> 'array' THEN
    RAISE EXCEPTION 'BAD_CHANGES' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.machines WHERE id = p_machine_id AND owner_id = v_owner;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MACHINE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  FOR v_change IN SELECT * FROM jsonb_array_elements(COALESCE(p_changes, '[]'::JSONB)) LOOP
    SELECT * INTO v_slot
    FROM public.slots
    WHERE id = (v_change->>'slot_id')::UUID
      AND machine_id = p_machine_id
      AND owner_id = v_owner
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'SLOT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- IS DISTINCT FROM: a missing expected_stock is refused, never treated as a match.
    IF v_slot.current_stock IS DISTINCT FROM (v_change->>'expected_stock')::INTEGER THEN
      RAISE EXCEPTION 'STOCK_CHANGED' USING ERRCODE = 'P0001';
    END IF;

    v_new_stock := (v_change->>'new_stock')::INTEGER;
    IF v_new_stock IS NULL OR v_new_stock < 0 OR v_new_stock > v_slot.capacity THEN
      RAISE EXCEPTION 'BAD_NEW_STOCK' USING ERRCODE = '22023';
    END IF;
    v_counted := COALESCE(
      (v_change->>'counted_stock')::INTEGER,
      LEAST(v_new_stock, v_slot.current_stock)
    );
    IF v_counted < 0 OR v_counted > v_new_stock THEN
      RAISE EXCEPTION 'BAD_COUNTED_STOCK' USING ERRCODE = '22023';
    END IF;

    v_refill_from := LEAST(v_counted, v_slot.current_stock);
    v_units_sold := v_slot.current_stock - v_refill_from;
    v_units_added := GREATEST(0, v_new_stock - v_refill_from);

    IF v_units_sold > 0 THEN
      INSERT INTO public.sales_logs (
        owner_id, machine_id, slot_id, sku_code, units_sold, revenue_rm, source, sold_at
      ) VALUES (
        v_owner, p_machine_id, v_slot.id, v_slot.sku_code, v_units_sold,
        ROUND(v_units_sold * v_slot.retail_price_rm, 2), 'manual', v_now
      );
    END IF;

    IF v_units_added > 0 THEN
      INSERT INTO public.restock_logs (
        owner_id, machine_id, slot_id, sku_code, units_added, stock_before, stock_after,
        restock_cost_rm, restocked_at
      ) VALUES (
        v_owner, p_machine_id, v_slot.id, v_slot.sku_code, v_units_added, v_refill_from,
        v_new_stock, ROUND(v_units_added * v_slot.wholesale_cost_rm, 2), v_now
      );
    END IF;

    UPDATE public.slots
    SET current_stock = v_new_stock,
        empty_earlier_flag = COALESCE((v_change->>'empty_earlier')::BOOLEAN, FALSE)
    WHERE id = v_slot.id;
  END LOOP;

  UPDATE public.machines SET stock_checked_at = v_now WHERE id = p_machine_id;
  RETURN v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.save_stock_update(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_stock_update(UUID, JSONB) TO authenticated;
