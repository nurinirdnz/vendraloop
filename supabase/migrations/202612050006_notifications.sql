-- VendraLoop notifications: one engine for every alert an owner gets.
--
-- Event sources -> trigger -> public.create_notification -> notifications row
--   -> Supabase Realtime (bell updates at once)
--   -> backend push sender (phone alert) for rows marked push_status = 'pending'
--
-- Why triggers: stock counts, repair problems and QR reports are saved straight
-- from the app (under RLS) and approvals by the backend. The database is the one
-- place that sees all of them, so a notification is written in the SAME
-- transaction as its event: it cannot be lost, faked from the app, or doubled by
-- a retry. Owners can read, mark read and dismiss their notifications, never
-- create them.
--
-- Event rules (see also apps/web/src/features/machines/slotStatus.ts):
--   slot goes Healthy -> Low (<= 30% of capacity)  low_stock        high
--   slot reaches 0                                   out_of_stock     critical
--   slot refilled above Low / above 0                earlier alerts marked resolved
--   customer QR report                               customer_report  critical/high/info
--   repair problem found by the system (not typed    maintenance      by problem severity
--     in by the owner themselves)
--   approval waiting (status 'pending')              approval         high
-- Only a change for the worse creates a notification, so saving the same stock
-- again, or a scheduled re-check, never repeats it. An open (unresolved)
-- notification with the same dedup_key blocks a duplicate.
--
-- Additive only: three new tables, new functions and triggers. No existing row
-- or column is changed.

-- 1. Notification preferences (one row per owner) ---------------------------------

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Phone (browser push) alerts. Off until the owner turns them on in Settings.
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  -- Language of phone alert text ('en' / 'ms'). The app itself shows its own language.
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'ms')),
  -- Kinds of alert the owner does not want on the phone. They still appear in the app.
  push_muted_types TEXT[] NOT NULL DEFAULT '{}'
    CHECK (push_muted_types <@ ARRAY['low_stock', 'out_of_stock', 'customer_report', 'maintenance', 'approval']::TEXT[]),
  -- Quiet hours, Malaysia time: phone alerts that are not urgent wait until the end.
  quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  quiet_hours_start TIME NOT NULL DEFAULT '22:00',
  quiet_hours_end TIME NOT NULL DEFAULT '07:00',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_preferences_quiet_hours_differ CHECK (quiet_hours_start <> quiet_hours_end)
);

DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_preferences_owner_select" ON public.notification_preferences;
CREATE POLICY "notification_preferences_owner_select" ON public.notification_preferences
  FOR SELECT USING (auth.uid() = owner_id);
DROP POLICY IF EXISTS "notification_preferences_owner_insert" ON public.notification_preferences;
CREATE POLICY "notification_preferences_owner_insert" ON public.notification_preferences
  FOR INSERT WITH CHECK (auth.uid() = owner_id);
DROP POLICY IF EXISTS "notification_preferences_owner_update" ON public.notification_preferences;
CREATE POLICY "notification_preferences_owner_update" ON public.notification_preferences
  FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

REVOKE ALL ON public.notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;
GRANT SELECT ON public.notification_preferences TO service_role;

-- 2. Notifications ------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID REFERENCES public.machines(id) ON DELETE CASCADE,
  report_id UUID REFERENCES public.customer_reports(id) ON DELETE CASCADE,
  type TEXT NOT NULL
    CHECK (type IN ('low_stock', 'out_of_stock', 'customer_report', 'maintenance', 'approval')),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'high', 'critical')),
  -- Both languages are stored (like approvals.owner_summary_en/_ms) so the app
  -- can switch language at once and the phone alert uses the owner's choice.
  title_en TEXT NOT NULL CHECK (char_length(title_en) BETWEEN 1 AND 120),
  title_ms TEXT NOT NULL CHECK (char_length(title_ms) BETWEEN 1 AND 120),
  body_en TEXT NOT NULL CHECK (char_length(body_en) BETWEEN 1 AND 300),
  body_ms TEXT NOT NULL CHECK (char_length(body_ms) BETWEEN 1 AND 300),
  -- A page inside the app only (e.g. /machines#machine-<id>), never another site.
  action_url TEXT CHECK (action_url IS NULL OR action_url ~ '^/[A-Za-z0-9/_#=&?-]*$'),
  -- Stable event key, e.g. 'low_stock:slot:<id>'. One open notification per key.
  dedup_key TEXT NOT NULL CHECK (char_length(dedup_key) BETWEEN 1 AND 200),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  -- Set when the problem behind it is fixed (refilled, report done, approval
  -- decided). Reading a notification never resolves it.
  resolved_at TIMESTAMPTZ,
  -- Phone alert delivery, handled by the backend push sender:
  --   none (app only), pending (to send at/after push_after), sending (claimed),
  --   sent, failed (gave up after retries), skipped (read, fixed or no phone set up first).
  push_status TEXT NOT NULL DEFAULT 'none'
    CHECK (push_status IN ('none', 'pending', 'sending', 'sent', 'failed', 'skipped')),
  push_attempts INTEGER NOT NULL DEFAULT 0 CHECK (push_attempts >= 0),
  push_after TIMESTAMPTZ,
  push_claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One open notification per event; resolved ones may repeat later (new episode).
CREATE UNIQUE INDEX IF NOT EXISTS notifications_open_dedup_key
  ON public.notifications(owner_id, dedup_key) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_owner_created
  ON public.notifications(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_owner_unread
  ON public.notifications(owner_id) WHERE NOT is_read;
CREATE INDEX IF NOT EXISTS idx_notifications_push_queue
  ON public.notifications(push_after) WHERE push_status IN ('pending', 'sending');

-- Keeps read_at in step with is_read, whoever changes it.
CREATE OR REPLACE FUNCTION public.notification_read_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_read IS DISTINCT FROM OLD.is_read THEN
    NEW.read_at := CASE WHEN NEW.is_read THEN NOW() ELSE NULL END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notification_read ON public.notifications;
CREATE TRIGGER trg_notification_read
  BEFORE UPDATE OF is_read ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notification_read_changed();

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_owner_select" ON public.notifications;
CREATE POLICY "notifications_owner_select" ON public.notifications
  FOR SELECT USING (auth.uid() = owner_id);
DROP POLICY IF EXISTS "notifications_owner_update" ON public.notifications;
CREATE POLICY "notifications_owner_update" ON public.notifications
  FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
DROP POLICY IF EXISTS "notifications_owner_delete" ON public.notifications;
CREATE POLICY "notifications_owner_delete" ON public.notifications
  FOR DELETE USING (auth.uid() = owner_id);

-- No INSERT for owners: only the triggers below create notifications.
-- Owners may change only the read mark, and dismiss (delete) their own.
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO service_role;

-- Live updates for the bell. Supabase Realtime still applies the SELECT policy,
-- so an owner only ever receives their own rows. Skipped where the publication
-- does not exist (plain PostgreSQL in tests).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;

-- 3. Push subscriptions (one row per phone or browser) ------------------------------

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The browser's push service address. The backend only sends to known push
  -- services (see backend/app/notifications/push_sender.py).
  endpoint TEXT NOT NULL UNIQUE
    CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 1000),
  p256dh TEXT NOT NULL CHECK (char_length(p256dh) BETWEEN 20 AND 200),
  auth TEXT NOT NULL CHECK (char_length(auth) BETWEEN 8 AND 100),
  device_name TEXT CHECK (device_name IS NULL OR char_length(device_name) <= 80),
  last_success_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_owner ON public.push_subscriptions(owner_id);

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_owner_select" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_select" ON public.push_subscriptions
  FOR SELECT USING (auth.uid() = owner_id);
DROP POLICY IF EXISTS "push_subscriptions_owner_delete" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_delete" ON public.push_subscriptions
  FOR DELETE USING (auth.uid() = owner_id);

-- Saving goes through save_push_subscription (below), so a browser that changes
-- account moves to the new owner instead of keeping the old owner's alerts.
REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.push_subscriptions TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.push_subscriptions TO service_role;

-- Most phones and browsers one owner can get alerts on; the oldest is dropped.
CREATE OR REPLACE FUNCTION public.save_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_device_name TEXT DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max_devices CONSTANT INTEGER := 10;
  v_owner UUID := auth.uid();
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'NOT_SIGNED_IN' USING ERRCODE = '42501';
  END IF;

  -- This browser belongs to whoever is signed in on it now.
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND owner_id <> v_owner;

  INSERT INTO public.push_subscriptions (owner_id, endpoint, p256dh, auth, device_name)
  VALUES (v_owner, p_endpoint, p_p256dh, p_auth, NULLIF(left(btrim(COALESCE(p_device_name, '')), 80), ''))
  ON CONFLICT (endpoint) DO UPDATE
    SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, device_name = EXCLUDED.device_name;

  DELETE FROM public.push_subscriptions
  WHERE id IN (
    SELECT id FROM public.push_subscriptions
    WHERE owner_id = v_owner
    ORDER BY updated_at DESC
    OFFSET c_max_devices
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4. The notification engine ---------------------------------------------------------

-- Creates one notification, unless an open one with the same key exists (then
-- nothing happens, so a repeated event or a retried save adds nothing).
-- Decides whether a phone alert goes out and when:
--   * only for 'high' and 'critical', when the owner turned phone alerts on and
--     did not mute this kind;
--   * during quiet hours (Malaysia time) a 'high' alert waits until they end;
--     'critical' alerts are never held back;
--   * p_allow_push = FALSE keeps it in the app only (used to stop a burst of
--     customer reports from buzzing the phone again and again).
-- Not callable by app users: only the trigger functions below use it.
CREATE OR REPLACE FUNCTION public.create_notification(
  p_owner_id UUID,
  p_type TEXT,
  p_severity TEXT,
  p_dedup_key TEXT,
  p_title_en TEXT,
  p_title_ms TEXT,
  p_body_en TEXT,
  p_body_ms TEXT,
  p_action_url TEXT,
  p_machine_id UUID DEFAULT NULL,
  p_report_id UUID DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::JSONB,
  p_allow_push BOOLEAN DEFAULT TRUE
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_time_zone CONSTANT TEXT := 'Asia/Kuala_Lumpur';
  v_prefs public.notification_preferences%ROWTYPE;
  v_push_status TEXT := 'none';
  v_push_after TIMESTAMPTZ := NULL;
  v_local_now TIMESTAMP := NOW() AT TIME ZONE c_time_zone;
  v_local_time TIME := v_local_now::TIME;
  v_in_quiet_hours BOOLEAN := FALSE;
  v_quiet_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_prefs FROM public.notification_preferences WHERE owner_id = p_owner_id;

  IF p_allow_push
     AND p_severity IN ('high', 'critical')
     AND FOUND
     AND v_prefs.push_enabled
     AND NOT (p_type = ANY (v_prefs.push_muted_types)) THEN
    v_push_status := 'pending';
    v_push_after := NOW();

    IF v_prefs.quiet_hours_enabled AND p_severity <> 'critical' THEN
      v_in_quiet_hours := CASE
        WHEN v_prefs.quiet_hours_start < v_prefs.quiet_hours_end
          THEN v_local_time >= v_prefs.quiet_hours_start AND v_local_time < v_prefs.quiet_hours_end
        ELSE v_local_time >= v_prefs.quiet_hours_start OR v_local_time < v_prefs.quiet_hours_end
      END;
      IF v_in_quiet_hours THEN
        v_quiet_end := (v_local_now::DATE + v_prefs.quiet_hours_end) AT TIME ZONE c_time_zone;
        IF v_quiet_end <= NOW() THEN
          v_quiet_end := v_quiet_end + INTERVAL '1 day';
        END IF;
        v_push_after := v_quiet_end;
      END IF;
    END IF;
  END IF;

  -- A notification problem must never undo the owner's save or the customer's
  -- report that caused it: log a warning and carry on.
  BEGIN
    INSERT INTO public.notifications (
      owner_id, machine_id, report_id, type, severity, title_en, title_ms, body_en, body_ms,
      action_url, dedup_key, metadata, push_status, push_after
    ) VALUES (
      p_owner_id, p_machine_id, p_report_id, p_type, p_severity,
      left(p_title_en, 120), left(p_title_ms, 120), left(p_body_en, 300), left(p_body_ms, 300),
      p_action_url, p_dedup_key, COALESCE(p_metadata, '{}'::JSONB), v_push_status, v_push_after
    )
    ON CONFLICT (owner_id, dedup_key) WHERE resolved_at IS NULL DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notification not saved (%): %', p_dedup_key, SQLERRM;
  END;
END;
$$;

-- Marks the open notification for an event as fixed. A phone alert not sent yet
-- is dropped, because the problem is already gone.
CREATE OR REPLACE FUNCTION public.resolve_notification(p_owner_id UUID, p_dedup_key TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.notifications
  SET resolved_at = NOW(),
      push_status = CASE WHEN push_status IN ('pending', 'sending') THEN 'skipped' ELSE push_status END
  WHERE owner_id = p_owner_id AND dedup_key = p_dedup_key AND resolved_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.create_notification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, UUID, JSONB, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_notification(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- 4a. Stock: Healthy -> Low -> Sold out ----------------------------------------------

-- 0 healthy, 1 low, 2 sold out. Same rule as getSlotStatus in
-- apps/web/src/features/machines/slotStatus.ts (low = at or below 30% of capacity).
CREATE OR REPLACE FUNCTION public.slot_stock_level(p_stock INTEGER, p_capacity INTEGER)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_stock <= 0 THEN 2
    WHEN p_capacity > 0 AND p_stock::NUMERIC / p_capacity <= 0.3 THEN 1
    ELSE 0
  END;
$$;

CREATE OR REPLACE FUNCTION public.notify_slot_stock_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old_level INTEGER := public.slot_stock_level(OLD.current_stock, OLD.capacity);
  v_new_level INTEGER := public.slot_stock_level(NEW.current_stock, NEW.capacity);
  v_machine public.machines%ROWTYPE;
  v_where_en TEXT;
  v_where_ms TEXT;
  v_low_key TEXT := 'low_stock:slot:' || NEW.id;
  v_empty_key TEXT := 'out_of_stock:slot:' || NEW.id;
  v_meta JSONB;
BEGIN
  -- Better again: close the alerts that no longer apply.
  IF v_new_level < 2 THEN
    PERFORM public.resolve_notification(NEW.owner_id, v_empty_key);
  END IF;
  IF v_new_level = 0 THEN
    PERFORM public.resolve_notification(NEW.owner_id, v_low_key);
  END IF;

  -- Only a change for the worse is news.
  IF v_new_level <= v_old_level THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_machine FROM public.machines WHERE id = NEW.machine_id;
  IF NOT FOUND OR v_machine.status = 'archived' THEN
    RETURN NULL;
  END IF;

  v_where_en := v_machine.name || ', slot ' || NEW.selection_code || ': '
    || NEW.current_stock || ' of ' || NEW.capacity || ' left.';
  v_where_ms := v_machine.name || ', slot ' || NEW.selection_code || ': tinggal '
    || NEW.current_stock || ' daripada ' || NEW.capacity || '.';
  v_meta := jsonb_build_object(
    'machine_name', v_machine.name,
    'slot_id', NEW.id,
    'selection_code', NEW.selection_code,
    'product_name', NEW.product_name,
    'stock', NEW.current_stock,
    'capacity', NEW.capacity
  );

  IF v_new_level = 2 THEN
    PERFORM public.create_notification(
      NEW.owner_id, 'out_of_stock', 'critical', v_empty_key,
      'Sold out: ' || NEW.product_name, 'Habis dijual: ' || NEW.product_name,
      v_where_en, v_where_ms,
      '/machines#machine-' || NEW.machine_id, NEW.machine_id, NULL, v_meta
    );
  ELSE
    PERFORM public.create_notification(
      NEW.owner_id, 'low_stock', 'high', v_low_key,
      'Running low: ' || NEW.product_name, 'Stok rendah: ' || NEW.product_name,
      v_where_en, v_where_ms,
      '/machines#machine-' || NEW.machine_id, NEW.machine_id, NULL, v_meta
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_slot_stock ON public.slots;
CREATE TRIGGER trg_notify_slot_stock
  AFTER UPDATE OF current_stock, capacity ON public.slots
  FOR EACH ROW
  WHEN (OLD.current_stock IS DISTINCT FROM NEW.current_stock OR OLD.capacity IS DISTINCT FROM NEW.capacity)
  EXECUTE FUNCTION public.notify_slot_stock_change();

-- 4b. Customer QR reports --------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_customer_report()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_push_gap CONSTANT INTERVAL := INTERVAL '30 minutes';
  v_machine public.machines%ROWTYPE;
  v_severity TEXT;
  v_title_en TEXT;
  v_title_ms TEXT;
  v_recent_push BOOLEAN;
BEGIN
  SELECT * INTO v_machine FROM public.machines WHERE id = NEW.machine_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  CASE NEW.category
    WHEN 'not_working' THEN
      v_severity := 'critical';
      v_title_en := 'Customer says the machine is not working';
      v_title_ms := 'Pelanggan kata mesin tidak berfungsi';
    WHEN 'payment' THEN
      v_severity := 'critical';
      v_title_en := 'Customer paid but got nothing';
      v_title_ms := 'Pelanggan sudah bayar tetapi tidak dapat barang';
    WHEN 'item_stuck' THEN
      v_severity := 'high';
      v_title_en := 'Customer says an item is stuck';
      v_title_ms := 'Pelanggan kata barang tersangkut';
    WHEN 'expired_damaged' THEN
      v_severity := 'high';
      v_title_en := 'Customer found an expired or damaged item';
      v_title_ms := 'Pelanggan jumpa barang luput atau rosak';
    ELSE
      v_severity := 'info';
      v_title_en := 'New customer message';
      v_title_ms := 'Mesej baharu daripada pelanggan';
  END CASE;

  -- A burst of reports on one machine (or a prank) buzzes the phone once per
  -- 30 minutes; every report still shows in the app.
  SELECT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE owner_id = NEW.owner_id
      AND machine_id = NEW.machine_id
      AND type = 'customer_report'
      AND push_status IN ('pending', 'sending', 'sent')
      AND created_at > NOW() - c_push_gap
  ) INTO v_recent_push;

  -- The note and phone number are left out on purpose: phone alerts can show
  -- on a locked screen. The owner reads them on the Machines page.
  PERFORM public.create_notification(
    NEW.owner_id, 'customer_report', v_severity, 'customer_report:' || NEW.id,
    v_title_en, v_title_ms,
    v_machine.name || ' at ' || v_machine.location_name || '. Open it to see the report.',
    v_machine.name || ' di ' || v_machine.location_name || '. Buka untuk melihat laporan.',
    '/machines#machine-' || NEW.machine_id, NEW.machine_id, NEW.id,
    jsonb_build_object('machine_name', v_machine.name, 'category', NEW.category),
    NOT v_recent_push
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_report ON public.customer_reports;
CREATE TRIGGER trg_notify_customer_report
  AFTER INSERT ON public.customer_reports
  FOR EACH ROW EXECUTE FUNCTION public.notify_customer_report();

CREATE OR REPLACE FUNCTION public.resolve_customer_report_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.resolve_notification(NEW.owner_id, 'customer_report:' || NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_resolve_customer_report_notification ON public.customer_reports;
CREATE TRIGGER trg_resolve_customer_report_notification
  AFTER UPDATE OF status ON public.customer_reports
  FOR EACH ROW
  WHEN (NEW.status = 'resolved' AND OLD.status IS DISTINCT FROM 'resolved')
  EXECUTE FUNCTION public.resolve_customer_report_notification();

-- 4c. Repair problems found by the system -------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_health_issue()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_machine public.machines%ROWTYPE;
  v_severity TEXT;
  v_problem_en TEXT;
  v_problem_ms TEXT;
BEGIN
  -- The owner typed this in themselves (or turned a customer report into it):
  -- they already know, so no alert. Problems found from an audit file upload
  -- (saved by the backend) do alert.
  IF auth.uid() IS NOT DISTINCT FROM NEW.owner_id THEN
    RETURN NULL;
  END IF;
  IF NEW.status = 'resolved' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_machine FROM public.machines WHERE id = NEW.machine_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_severity := CASE NEW.severity
    WHEN 'critical' THEN 'critical'
    WHEN 'high' THEN 'high'
    WHEN 'moderate' THEN 'warning'
    ELSE 'info'
  END;
  CASE NEW.issue_type
    WHEN 'cooling' THEN v_problem_en := 'Cooling problem'; v_problem_ms := 'Masalah penyejukan';
    WHEN 'coil_jam' THEN v_problem_en := 'Item jam'; v_problem_ms := 'Barang tersangkut';
    WHEN 'payment' THEN v_problem_en := 'Payment problem'; v_problem_ms := 'Masalah pembayaran';
    WHEN 'power' THEN v_problem_en := 'Power problem'; v_problem_ms := 'Masalah bekalan elektrik';
    ELSE v_problem_en := 'Machine problem'; v_problem_ms := 'Masalah mesin';
  END CASE;

  PERFORM public.create_notification(
    NEW.owner_id, 'maintenance', v_severity, 'maintenance:issue:' || NEW.id,
    'Needs a repair check: ' || v_machine.name, 'Perlu diperiksa untuk dibaiki: ' || v_machine.name,
    v_problem_en || ' found. Check it on your next visit.',
    v_problem_ms || ' dikesan. Periksa semasa lawatan seterusnya.',
    '/machines#machine-' || NEW.machine_id, NEW.machine_id, NULL,
    jsonb_build_object('machine_name', v_machine.name, 'issue_type', NEW.issue_type)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_health_issue ON public.health_issues;
CREATE TRIGGER trg_notify_health_issue
  AFTER INSERT ON public.health_issues
  FOR EACH ROW EXECUTE FUNCTION public.notify_health_issue();

CREATE OR REPLACE FUNCTION public.resolve_health_issue_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.resolve_notification(NEW.owner_id, 'maintenance:issue:' || NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_resolve_health_issue_notification ON public.health_issues;
CREATE TRIGGER trg_resolve_health_issue_notification
  AFTER UPDATE OF status ON public.health_issues
  FOR EACH ROW
  WHEN (NEW.status = 'resolved' AND OLD.status IS DISTINCT FROM 'resolved')
  EXECUTE FUNCTION public.resolve_health_issue_notification();

-- 4d. Approvals waiting for the owner -------------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cost TEXT := 'RM ' || to_char(NEW.estimated_cost_rm, 'FM999999990.00');
BEGIN
  -- Small plans are approved by the rules on their own (status 'approved'):
  -- nothing to ask the owner. Nothing here ever approves anything.
  IF NEW.status <> 'pending' THEN
    RETURN NULL;
  END IF;

  PERFORM public.create_notification(
    NEW.owner_id, 'approval', 'high', 'approval:' || NEW.id,
    'Waiting for your OK: ' || v_cost, 'Menunggu kelulusan anda: ' || v_cost,
    COALESCE(NULLIF(btrim(NEW.owner_summary_en), ''), 'Open Fleet to review it.'),
    COALESCE(NULLIF(btrim(NEW.owner_summary_ms), ''), 'Buka halaman Peta untuk menyemaknya.'),
    '/fleet#approval-inbox', NULL, NULL,
    jsonb_build_object('action_type', NEW.action_type, 'estimated_cost_rm', NEW.estimated_cost_rm)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_approval ON public.approvals;
CREATE TRIGGER trg_notify_approval
  AFTER INSERT ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION public.notify_approval();

CREATE OR REPLACE FUNCTION public.resolve_approval_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.resolve_notification(NEW.owner_id, 'approval:' || NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_resolve_approval_notification ON public.approvals;
CREATE TRIGGER trg_resolve_approval_notification
  AFTER UPDATE OF status ON public.approvals
  FOR EACH ROW
  WHEN (OLD.status = 'pending' AND NEW.status <> 'pending')
  EXECUTE FUNCTION public.resolve_approval_notification();

REVOKE ALL ON FUNCTION public.notify_slot_stock_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_customer_report() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_customer_report_notification() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_health_issue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_health_issue_notification() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_approval() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_approval_notification() FROM PUBLIC, anon, authenticated;

-- 5. Phone alert queue, used only by the backend (service_role) -----------------------

-- Hands the backend a batch of phone alerts that are due, and marks them
-- 'sending' so a second sender running at the same time skips them
-- (FOR UPDATE SKIP LOCKED). A batch stuck in 'sending' for 5 minutes (sender
-- crashed) is handed out again. Alerts already read or fixed are skipped.
CREATE OR REPLACE FUNCTION public.claim_push_notifications(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  severity TEXT,
  title TEXT,
  body TEXT,
  action_url TEXT,
  push_attempts INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  c_stuck_after CONSTANT INTERVAL := INTERVAL '5 minutes';
BEGIN
  UPDATE public.notifications AS n
  SET push_status = 'skipped'
  WHERE n.push_status = 'pending' AND (n.is_read OR n.resolved_at IS NOT NULL);

  RETURN QUERY
  WITH due AS (
    SELECT n.id
    FROM public.notifications AS n
    WHERE (n.push_status = 'pending' AND n.push_after <= NOW())
       OR (n.push_status = 'sending' AND n.push_claimed_at < NOW() - c_stuck_after)
    ORDER BY n.push_after
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200))
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notifications AS n
    SET push_status = 'sending', push_claimed_at = NOW(), push_attempts = n.push_attempts + 1
    FROM due
    WHERE n.id = due.id
    RETURNING n.*
  )
  SELECT
    c.id,
    c.owner_id,
    c.severity,
    CASE WHEN p.preferred_language = 'ms' THEN c.title_ms ELSE c.title_en END,
    CASE WHEN p.preferred_language = 'ms' THEN c.body_ms ELSE c.body_en END,
    c.action_url,
    c.push_attempts
  FROM claimed AS c
  LEFT JOIN public.notification_preferences AS p ON p.owner_id = c.owner_id;
END;
$$;

-- Records how sending went: 'sent', 'skipped' (no phone set up), 'failed', or
-- 'retry' (push service busy): tried again after 1, 2, 4, 8 minutes, then failed
-- after 5 tries in all.
CREATE OR REPLACE FUNCTION public.finish_push_notification(p_id UUID, p_outcome TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max_attempts CONSTANT INTEGER := 5;
BEGIN
  IF p_outcome NOT IN ('sent', 'skipped', 'failed', 'retry') THEN
    RAISE EXCEPTION 'BAD_OUTCOME' USING ERRCODE = '22023';
  END IF;

  UPDATE public.notifications AS n
  SET push_status = CASE
        WHEN p_outcome <> 'retry' THEN p_outcome
        WHEN n.push_attempts >= c_max_attempts THEN 'failed'
        ELSE 'pending'
      END,
      push_after = CASE
        WHEN p_outcome = 'retry' THEN NOW() + make_interval(mins => power(2, GREATEST(n.push_attempts - 1, 0))::INTEGER)
        ELSE n.push_after
      END,
      push_claimed_at = NULL
  WHERE n.id = p_id AND n.push_status = 'sending';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_notifications(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_push_notification(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_push_notifications(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_push_notification(UUID, TEXT) TO service_role;
