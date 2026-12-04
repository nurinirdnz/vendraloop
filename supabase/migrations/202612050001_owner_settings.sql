-- VendraLoop owner settings (11th table).
-- One row per owner for shop-wide settings that are not tied to one machine.
-- First setting: the Restock budget (RM) used to pick what to buy first.
-- NULL budget means "no budget set": the Restock page shows the full list.

CREATE TABLE IF NOT EXISTS public.owner_settings (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  restock_budget_rm NUMERIC(10, 2)
    CHECK (restock_budget_rm IS NULL OR restock_budget_rm >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_owner_settings_updated_at
  BEFORE UPDATE ON public.owner_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Same owner lock as every other table: an owner can only see and change their own row.
ALTER TABLE public.owner_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner_settings_owner_select" ON public.owner_settings
  FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY "owner_settings_owner_insert" ON public.owner_settings
  FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "owner_settings_owner_update" ON public.owner_settings
  FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Signed-in owners read and save (upsert) their own row. No DELETE: clearing the
-- budget sets it to NULL, and the row goes away with the account (ON DELETE CASCADE).
GRANT SELECT, INSERT, UPDATE ON public.owner_settings TO authenticated;
