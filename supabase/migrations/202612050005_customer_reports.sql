-- VendraLoop: customer problem reports from a QR sticker on the machine (Dec 2026).
--
-- A customer scans the sticker, picks what went wrong and sends it without an
-- account. The owner sees it on the Machines page, marks it seen or done, and
-- can turn it into a repair problem (`health_issues`). A customer report is NOT
-- a confirmed fault: it stays in its own table until the owner checks it.
--
-- Security model:
-- * Each machine gets `report_token`, 32 random hex characters (122 random bits
--   from gen_random_uuid). The sticker link is /report/<token>; it never shows the
--   machine's database id. Only the owner can read the token (machines RLS), so the
--   owner can print the same sticker again. "Make a new QR" replaces the token and
--   the old sticker stops working.
-- * Customers never touch the tables. They can only call two SECURITY DEFINER
--   functions: `get_report_machine` (machine name and place, to show on the form)
--   and `submit_customer_report` (checks everything, then inserts one row).
-- * Owners read their reports and may change only `status` and `health_issue_id`.
-- * A phone number is optional and only saved with the customer's consent. It is
--   wiped when the report is marked done, so we keep personal data no longer
--   than needed (PDPA 2010).

-- 1. The QR code of each machine ------------------------------------------------

ALTER TABLE public.machines
  ADD COLUMN IF NOT EXISTS report_token TEXT NOT NULL
    DEFAULT replace(gen_random_uuid()::TEXT, '-', '');

ALTER TABLE public.machines
  DROP CONSTRAINT IF EXISTS machines_report_token_format;
ALTER TABLE public.machines
  ADD CONSTRAINT machines_report_token_format CHECK (report_token ~ '^[0-9a-f]{32}$');

CREATE UNIQUE INDEX IF NOT EXISTS idx_machines_report_token
  ON public.machines(report_token);

-- 2. Customer reports (12th table) -----------------------------------------------

CREATE TABLE IF NOT EXISTS public.customer_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  category TEXT NOT NULL
    CHECK (category IN ('not_working', 'item_stuck', 'payment', 'expired_damaged', 'other')),
  -- Optional short note from the customer (characters).
  note TEXT CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 300),
  -- Optional phone: digits with country code, the same format as the repair
  -- person's WhatsApp number (e.g. 60123456789).
  phone TEXT CHECK (phone IS NULL OR phone ~ '^[1-9][0-9]{7,14}$'),
  phone_consent BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'seen', 'resolved')),
  -- Set when the owner turned this report into a repair problem.
  health_issue_id UUID REFERENCES public.health_issues(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  CONSTRAINT customer_reports_phone_needs_consent CHECK (phone IS NULL OR phone_consent)
);

CREATE INDEX IF NOT EXISTS idx_customer_reports_machine_status
  ON public.customer_reports(machine_id, status, created_at DESC);

-- Marking a report done records the time and wipes the customer's phone number.
-- Opening it again clears the done time (the number is not coming back).
CREATE OR REPLACE FUNCTION public.customer_report_status_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'resolved' AND OLD.status IS DISTINCT FROM 'resolved' THEN
    NEW.resolved_at := NOW();
    NEW.phone := NULL;
    NEW.phone_consent := FALSE;
  ELSIF NEW.status <> 'resolved' THEN
    NEW.resolved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_report_status ON public.customer_reports;
CREATE TRIGGER trg_customer_report_status
  BEFORE UPDATE ON public.customer_reports
  FOR EACH ROW EXECUTE FUNCTION public.customer_report_status_changed();

-- Owners see and update only their own reports. No INSERT policy: reports come
-- in only through submit_customer_report. No DELETE: "done" hides a report.
ALTER TABLE public.customer_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_reports_owner_select" ON public.customer_reports;
CREATE POLICY "customer_reports_owner_select" ON public.customer_reports
  FOR SELECT USING (auth.uid() = owner_id);
DROP POLICY IF EXISTS "customer_reports_owner_update" ON public.customer_reports;
CREATE POLICY "customer_reports_owner_update" ON public.customer_reports
  FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Supabase may grant every new table to anon and authenticated by default, so
-- take that away first, then give back only what is needed.
REVOKE ALL ON public.customer_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_reports TO authenticated;
GRANT UPDATE (status, health_issue_id) ON public.customer_reports TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_reports TO service_role;

-- 3. Public functions (anyone with the sticker link) ------------------------------

-- The machine's name and place for the report form, or no row when the link is
-- wrong, replaced or the machine is archived. Nothing else about the owner leaks.
CREATE OR REPLACE FUNCTION public.get_report_machine(p_token TEXT)
RETURNS TABLE (name TEXT, location_name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.name, m.location_name
  FROM public.machines AS m
  WHERE m.report_token = p_token
    AND m.status <> 'archived';
$$;

-- Saves one customer report. Raises (message = code the app turns into words):
--   REPORT_LINK_INVALID  wrong, replaced or archived sticker
--   BAD_CATEGORY / BAD_NOTE / BAD_PHONE  input the form should have stopped
--   PHONE_NEEDS_CONSENT  phone given without ticking the consent box
--   TOO_MANY_REPORTS     more than 10 reports for this machine in the last hour
-- The machine row is locked while counting, so a burst of requests cannot slip
-- past the hourly limit together. Returns nothing about the machine or owner.
CREATE OR REPLACE FUNCTION public.submit_customer_report(
  p_token TEXT,
  p_category TEXT,
  p_note TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_phone_consent BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max_reports_per_hour CONSTANT INTEGER := 10;
  c_max_note_length CONSTANT INTEGER := 300;
  v_machine_id UUID;
  v_owner_id UUID;
  v_note TEXT := NULLIF(btrim(p_note), '');
  v_phone TEXT := NULLIF(btrim(p_phone), '');
  v_recent INTEGER;
BEGIN
  SELECT m.id, m.owner_id INTO v_machine_id, v_owner_id
  FROM public.machines AS m
  WHERE m.report_token = p_token
    AND m.status <> 'archived'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_LINK_INVALID' USING ERRCODE = 'P0002';
  END IF;

  IF p_category IS NULL
     OR p_category NOT IN ('not_working', 'item_stuck', 'payment', 'expired_damaged', 'other') THEN
    RAISE EXCEPTION 'BAD_CATEGORY' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > c_max_note_length THEN
    RAISE EXCEPTION 'BAD_NOTE' USING ERRCODE = '22023';
  END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'BAD_PHONE' USING ERRCODE = '22023';
  END IF;
  IF v_phone IS NOT NULL AND p_phone_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'PHONE_NEEDS_CONSENT' USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*) INTO v_recent
  FROM public.customer_reports AS r
  WHERE r.machine_id = v_machine_id
    AND r.created_at > NOW() - INTERVAL '1 hour';
  IF v_recent >= c_max_reports_per_hour THEN
    RAISE EXCEPTION 'TOO_MANY_REPORTS' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.customer_reports (
    owner_id, machine_id, category, note, phone, phone_consent
  ) VALUES (
    v_owner_id, v_machine_id, p_category, v_note, v_phone, v_phone IS NOT NULL
  );
END;
$$;

-- 4. Owner functions ---------------------------------------------------------------
-- SECURITY INVOKER: they run as the signed-in owner, so the normal
-- `auth.uid() = owner_id` RLS rules apply to every row they touch.

-- "Make a new QR": gives the machine a new token and returns it. The old sticker stops working.
CREATE OR REPLACE FUNCTION public.renew_report_token(p_machine_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_token TEXT;
BEGIN
  UPDATE public.machines
  SET report_token = replace(gen_random_uuid()::TEXT, '-', '')
  WHERE id = p_machine_id
    AND owner_id = auth.uid()
  RETURNING report_token INTO v_token;
  IF v_token IS NULL THEN
    RAISE EXCEPTION 'MACHINE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_token;
END;
$$;

-- "Add to repair list": creates an open repair problem from a customer report,
-- links the two and marks the report seen (not done, so the owner can still
-- contact the customer, e.g. for a refund). Tapping twice returns the same
-- problem instead of making a second one.
-- Customer category → repair problem type: item stuck → jammed slot, paid but
-- got nothing → payment, anything else → other.
CREATE OR REPLACE FUNCTION public.turn_customer_report_into_issue(p_report_id UUID)
RETURNS public.health_issues
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_report public.customer_reports%ROWTYPE;
  v_issue public.health_issues%ROWTYPE;
BEGIN
  SELECT * INTO v_report
  FROM public.customer_reports
  WHERE id = p_report_id
    AND owner_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_report.health_issue_id IS NOT NULL THEN
    SELECT * INTO v_issue FROM public.health_issues WHERE id = v_report.health_issue_id;
    IF FOUND THEN
      RETURN v_issue;
    END IF;
  END IF;

  INSERT INTO public.health_issues (
    owner_id, machine_id, issue_type, severity, status, description
  ) VALUES (
    v_report.owner_id,
    v_report.machine_id,
    CASE v_report.category
      WHEN 'item_stuck' THEN 'coil_jam'
      WHEN 'payment' THEN 'payment'
      ELSE 'other'
    END,
    'moderate',
    'open',
    left(
      'Customer report (' || replace(v_report.category, '_', ' ') || ')'
        || COALESCE(': ' || v_report.note, ''),
      500
    )
  )
  RETURNING * INTO v_issue;

  UPDATE public.customer_reports
  SET health_issue_id = v_issue.id,
      status = CASE WHEN status = 'pending' THEN 'seen' ELSE status END
  WHERE id = v_report.id;

  RETURN v_issue;
END;
$$;

REVOKE ALL ON FUNCTION public.get_report_machine(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_customer_report(TEXT, TEXT, TEXT, TEXT, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.renew_report_token(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.turn_customer_report_into_issue(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_report_status_changed() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_report_machine(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_customer_report(TEXT, TEXT, TEXT, TEXT, BOOLEAN)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_report_token(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.turn_customer_report_into_issue(UUID) TO authenticated;
