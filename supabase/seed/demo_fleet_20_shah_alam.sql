-- SIMULATED DEMO FLEET DATA
-- 20-Machine Shah Alam Pilot Fleet Seed for VendraLoop (VEN-10)
-- Replace `<OWNER_UUID>` with a valid `auth.users.id` UUID before running in Supabase SQL Editor.

-- 1. Insert 20 Shah Alam Vending Machines
INSERT INTO public.machines (owner_id, machine_code, name, location_name, district, lat, lng, status)
VALUES
  ('<OWNER_UUID>'::UUID, 'VM-01', 'UiTM Perpustakaan Tun Abdul Razak', 'PTAR Utama, UiTM Shah Alam', 'Seksyen 1, Shah Alam', 3.06720, 101.49980, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-02', 'UiTM Kolej Perindu', 'Kompleks Kolej Perindu, UiTM Shah Alam', 'Seksyen 1, Shah Alam', 3.06510, 101.50340, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-03', 'UiTM Fakulti Kejuruteraan', 'Kompleks Kejuruteraan, UiTM Shah Alam', 'Seksyen 1, Shah Alam', 3.07040, 101.49810, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-04', 'UiTM FSKM Computing Block', 'Fakulti Sains Komputer dan Matematik, UiTM Shah Alam', 'Seksyen 1, Shah Alam', 3.06860, 101.50150, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-05', 'Jakel Mall Seksyen 7', 'Lot G-12, Pusat Komersial Seksyen 7', 'Seksyen 7, Shah Alam', 3.07480, 101.48890, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-06', 'Unisel Shah Alam Campus', 'Blok Pentadbiran, Universiti Selangor', 'Seksyen 7, Shah Alam', 3.07850, 101.49120, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-07', 'i-City Theme Park Walk', 'City of Digital Lights, i-City', 'Seksyen 7, Shah Alam', 3.06530, 101.48360, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-08', 'Hospital Shah Alam Lobby', 'Lobi Utama & Kecemasan, Hospital Shah Alam', 'Seksyen 7, Shah Alam', 3.07190, 101.48970, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-09', 'Central i-City Mall LG', 'Lower Ground Concourse, Central i-City', 'Seksyen 7, Shah Alam', 3.06280, 101.48210, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-10', 'Plaza Shah Alam Atrium', 'Ground Floor Atrium, Plaza Shah Alam', 'Seksyen 9, Shah Alam', 3.08420, 101.52340, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-11', 'Concorde Hotel Shah Alam', 'Business Centre Lobby, Jalan Tengku Ampuan Zabedah', 'Seksyen 9, Shah Alam', 3.08260, 101.52180, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-12', 'Stadium Malawati Concourse', 'Pintu Masuk Utama, Stadium Malawati', 'Seksyen 13, Shah Alam', 3.08010, 101.54530, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-13', 'AEON Mall Shah Alam', 'Basement Food Hall Entrance, AEON Mall', 'Seksyen 13, Shah Alam', 3.07740, 101.55120, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-14', 'MSU Campus Main Lobby', 'Management & Science University, University Drive', 'Seksyen 13, Shah Alam', 3.07890, 101.55350, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-15', 'SACC Mall Central Court', 'Ground Floor Central Court, SACC Mall', 'Seksyen 14, Shah Alam', 3.07310, 101.51840, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-16', 'Kompleks PKNS Shah Alam', 'Aras Bawah Pintu Timur, Kompleks PKNS', 'Seksyen 14, Shah Alam', 3.07150, 101.51690, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-17', 'Avisena Specialist Hospital', 'Outpatient Wing Lobby, Jalan Ikhtisas', 'Seksyen 14, Shah Alam', 3.07440, 101.52060, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-18', 'Stesen KTM Padang Jawa', 'Ruang Menunggu Platform 1, KTM Padang Jawa', 'Seksyen 16, Shah Alam', 3.05280, 101.49190, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-19', 'Stesen KTM Shah Alam', 'Kaunter Tiket Utama, KTM Seksyen 19', 'Seksyen 19, Shah Alam', 3.05540, 101.52480, 'active'),
  ('<OWNER_UUID>'::UUID, 'VM-20', 'Hicom-Glenmarie Logistics Depot', 'Central Warehouse & Staging Bay, Glenmarie', 'Hicom-Glenmarie, Shah Alam', 3.08670, 101.56420, 'active')
ON CONFLICT (owner_id, machine_code) DO NOTHING;

-- 2. Populate Standard 4-Slot Assortment Across All 20 Machines (with realistic stock levels)
WITH owner_machines AS (
  SELECT id, owner_id, machine_code
  FROM public.machines
  WHERE owner_id = '<OWNER_UUID>'::UUID
    AND machine_code LIKE 'VM-%'
)
INSERT INTO public.slots (
  owner_id, machine_id, selection_code, sku_code, product_name,
  category, capacity, current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag
)
SELECT
  om.owner_id,
  om.id,
  v.selection_code,
  v.sku_code,
  v.product_name,
  v.category,
  v.capacity,
  CASE
    WHEN om.machine_code IN ('VM-04', 'VM-08', 'VM-09', 'VM-15', 'VM-18') AND v.selection_code = '101' THEN 2
    WHEN om.machine_code IN ('VM-01', 'VM-06', 'VM-13', 'VM-14') AND v.selection_code = '102' THEN 4
    ELSE v.base_stock
  END AS current_stock,
  v.wholesale_cost_rm,
  v.retail_price_rm,
  CASE
    WHEN om.machine_code IN ('VM-04', 'VM-08', 'VM-09', 'VM-15', 'VM-18') AND v.selection_code = '101' THEN TRUE
    ELSE FALSE
  END AS empty_earlier_flag
FROM owner_machines om
CROSS JOIN (
  VALUES
    ('101', 'SKU-ICED-COFFEE', 'Kopi Tarik Cold Brew', 'coffee_tea', 20, 14, 2.10, 4.50),
    ('102', 'SKU-MINERAL', 'Mineral Water 500ml', 'chilled_beverage', 24, 18, 0.80, 2.50),
    ('103', 'SKU-ISOTONIC', 'Isotonic Drink 325ml', 'chilled_beverage', 20, 12, 1.35, 3.00),
    ('104', 'SKU-OAT-BAR', 'Oat Crunch Bar', 'ambient_snack', 16, 11, 1.80, 3.80)
) AS v(selection_code, sku_code, product_name, category, capacity, base_stock, wholesale_cost_rm, retail_price_rm)
ON CONFLICT (machine_id, selection_code) DO NOTHING;