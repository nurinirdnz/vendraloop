-- SAMPLE DEVELOPMENT SEED DATA — REPLACE BEFORE PRODUCTION LAUNCH
-- Replace `<OWNER_UUID>` with a real `auth.users.id` UUID from your Supabase project.

-- Example Shah Alam pilot machine (MYR pricing)
INSERT INTO public.machines (owner_id, machine_code, name, location_name, district, lat, lng, status)
VALUES (
  '<OWNER_UUID>'::UUID,
  'VM-04',
  'UiTM FSKM Computing Block',
  'Fakulti Sains Komputer dan Matematik, UiTM Shah Alam',
  'Seksyen 1, Shah Alam',
  3.06860,
  101.50150,
  'active'
)
ON CONFLICT (owner_id, machine_code) DO NOTHING;

-- Sample slots for VM-04
WITH target_machine AS (
  SELECT id, owner_id FROM public.machines
  WHERE owner_id = '<OWNER_UUID>'::UUID AND machine_code = 'VM-04'
  LIMIT 1
)
INSERT INTO public.slots (
  owner_id, machine_id, selection_code, sku_code, product_name,
  category, capacity, current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag
)
SELECT
  tm.owner_id, tm.id, v.selection_code, v.sku_code, v.product_name,
  v.category, v.capacity, v.current_stock, v.wholesale_cost_rm, v.retail_price_rm, v.empty_earlier_flag
FROM target_machine tm
CROSS JOIN (
  VALUES
    ('101', 'SKU-ICED-COFFEE', 'Kopi Tarik Cold Brew', 'coffee_tea', 20, 3, 2.10, 4.50, TRUE),
    ('102', 'SKU-MINERAL', 'Mineral Water 500ml', 'chilled_beverage', 24, 14, 0.80, 2.50, FALSE),
    ('103', 'SKU-ISOTONIC', 'Isotonic Drink 325ml', 'chilled_beverage', 20, 9, 1.35, 3.00, FALSE),
    ('104', 'SKU-OAT-BAR', 'Oat Crunch Bar', 'ambient_snack', 16, 11, 1.80, 3.80, FALSE)
) AS v(selection_code, sku_code, product_name, category, capacity, current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag)
ON CONFLICT (machine_id, selection_code) DO NOTHING;
