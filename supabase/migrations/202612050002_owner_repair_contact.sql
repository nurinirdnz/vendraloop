-- VendraLoop owner settings: repair person contact (team feedback #2).
-- One repair person per owner, used to send a ready WhatsApp message after a
-- machine problem is reported. Both NULL means "no repair person saved yet".
-- The phone is stored as digits with the country code (e.g. 60123456789), the
-- format WhatsApp links need. The existing owner-only RLS on owner_settings applies.

ALTER TABLE public.owner_settings
  ADD COLUMN IF NOT EXISTS repair_contact_name TEXT
    CHECK (repair_contact_name IS NULL OR char_length(btrim(repair_contact_name)) BETWEEN 1 AND 60),
  ADD COLUMN IF NOT EXISTS repair_contact_phone TEXT
    CHECK (repair_contact_phone IS NULL OR repair_contact_phone ~ '^[1-9][0-9]{7,14}$');
