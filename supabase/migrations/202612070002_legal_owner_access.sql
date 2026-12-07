-- Add a legal gate to the existing owner and demo policies. The check reveals
-- only the caller's status and keeps public QR RPCs outside the owner gate.
CREATE FUNCTION public.has_current_legal_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM demo_readonly.accounts WHERE owner_id = auth.uid())
    OR EXISTS (
      SELECT 1
      FROM legal.acceptances AS a
      JOIN legal.release AS r USING (terms_version, privacy_version)
      WHERE a.owner_id = auth.uid()
    )
  );
$$;

REVOKE ALL ON FUNCTION public.has_current_legal_access() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_current_legal_access() TO authenticated;

DO $$
DECLARE
  relation TEXT;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'machines', 'slots', 'sales_logs', 'restock_logs', 'health_issues',
    'dispatch_plans', 'approvals', 'audit_logs', 'dex_uploads', 'prediction_logs',
    'owner_settings', 'customer_reports', 'notifications', 'notification_preferences',
    'push_subscriptions'
  ]
  LOOP
    EXECUTE format(
      'CREATE POLICY current_legal_access ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
       USING ((SELECT public.has_current_legal_access()))
       WITH CHECK ((SELECT public.has_current_legal_access()))',
      relation
    );
  END LOOP;
END;
$$;

-- Existing push RPC uses definer privileges to upsert an endpoint. Check the
-- signed-in caller there as well, while allowing service-side maintenance.
CREATE FUNCTION legal.require_push_owner_acceptance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_current_legal_access() THEN
    RAISE EXCEPTION 'Current legal documents have not been acknowledged'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION legal.require_push_owner_acceptance() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_push_owner_acceptance
BEFORE INSERT OR UPDATE ON public.push_subscriptions
FOR EACH ROW EXECUTE FUNCTION legal.require_push_owner_acceptance();
