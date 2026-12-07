-- Run only against an isolated database after applying the migrations.
-- All fixtures and release changes are rolled back.
BEGIN;

DO $$
BEGIN
  -- Dashboard Add user creates an Auth user without the app's acknowledgement.
  BEGIN
    INSERT INTO auth.users (id) VALUES ('99000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Dashboard-style account without acknowledgement metadata succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('99000000-0000-4000-8000-000000000001', '{}');
    RAISE EXCEPTION 'Signup without acknowledgement succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('99000000-0000-4000-8000-000000000001',
       '{"legal_acceptance":{"accepted":true,"terms_version":"outdated","privacy_version":"2.0"}}');
    RAISE EXCEPTION 'Signup with an outdated document succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

INSERT INTO auth.users (id, raw_user_meta_data) VALUES
  ('99000000-0000-4000-8000-000000000001',
   '{"legal_acceptance":{"accepted":true,"terms_version":"2.0","privacy_version":"2.0","accepted_at":"1900-01-01"}}'),
  ('99000000-0000-4000-8000-000000000002',
   '{"legal_acceptance":{"accepted":true,"terms_version":"2.0","privacy_version":"2.0"}}'),
  ('99000000-0000-4000-8000-000000000003',
   '{"legal_acceptance":{"accepted":true,"terms_version":"2.0","privacy_version":"2.0"}}');

-- An owner with a stored machine and an older receipt must still be blocked.
INSERT INTO public.machines (owner_id, machine_code, name, location_name, report_token)
VALUES
  ('99000000-0000-4000-8000-000000000001', 'LEGAL-1', 'Legal test machine', 'Test site', '9876543210abcdef9876543210abcdef'),
  ('99000000-0000-4000-8000-000000000002', 'LEGAL-2', 'Other test machine', 'Test site', '0123456789abcdef0123456789abcdef');
-- Register the shared demo after creating its sample row.
INSERT INTO public.machines (owner_id, machine_code, name, location_name)
VALUES ('99000000-0000-4000-8000-000000000003', 'LEGAL-DEMO', 'Demo test machine', 'Test site');
INSERT INTO demo_readonly.accounts (owner_id)
VALUES ('99000000-0000-4000-8000-000000000003');

SET LOCAL ROLE anon;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.get_report_machine('9876543210abcdef9876543210abcdef')) <> 1 THEN
    RAISE EXCEPTION 'Public QR lookup was blocked';
  END IF;
  PERFORM public.submit_customer_report('9876543210abcdef9876543210abcdef', 'item_stuck');
  BEGIN
    PERFORM public.get_legal_status();
    RAISE EXCEPTION 'Anonymous status access succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000001';

DO $$
DECLARE
  first_receipt JSONB := public.get_legal_status();
  second_receipt JSONB;
BEGIN
  IF (first_receipt ->> 'accepted_at')::TIMESTAMPTZ IS NULL
    OR (first_receipt ->> 'accepted_at')::TIMESTAMPTZ < transaction_timestamp()
    OR first_receipt -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'Signup receipt or default training preference is incorrect';
  END IF;

  IF NOT public.has_current_legal_access()
    OR (SELECT count(*) FROM public.machines WHERE machine_code LIKE 'LEGAL-%') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.machines WHERE machine_code = 'LEGAL-1')
    OR NOT EXISTS (SELECT 1 FROM public.customer_reports WHERE category = 'item_stuck') THEN
    RAISE EXCEPTION 'Current acceptance changed owner isolation or blocked a valid QR report';
  END IF;

  second_receipt := public.accept_legal_documents('2.0', '2.0');
  IF second_receipt ->> 'accepted_at' IS DISTINCT FROM first_receipt ->> 'accepted_at' THEN
    RAISE EXCEPTION 'The original timestamp changed on repeated acceptance';
  END IF;

  BEGIN
    UPDATE legal.acceptances SET accepted_at = '1900-01-01';
    RAISE EXCEPTION 'Client could edit acceptance records directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.accept_legal_documents('outdated', '2.0');
    RAISE EXCEPTION 'Client could accept an outdated version';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  IF public.set_model_training_preference('1.0', TRUE) -> 'training_allowed' IS DISTINCT FROM 'true'::JSONB
    OR public.set_model_training_preference('1.0', FALSE) -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB
    OR public.get_legal_status() ->> 'accepted_at' IS NULL THEN
    RAISE EXCEPTION 'Training choice was not independent of mandatory acceptance';
  END IF;

  PERFORM public.set_model_training_preference('1.0', TRUE);
  PERFORM public.set_model_training_preference('1.0', TRUE);
  BEGIN
    PERFORM public.can_use_owner_training_data(auth.uid());
    RAISE EXCEPTION 'Client could access the service-only training eligibility check';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000002';
DO $$
BEGIN
  IF public.get_legal_status() -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'One owner can see another owner''s training choice';
  END IF;
END;
$$;

SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000003';
DO $$
BEGIN
  IF public.get_legal_status() -> 'is_demo' IS DISTINCT FROM 'true'::JSONB THEN
    RAISE EXCEPTION 'Shared sample account was not detected';
  END IF;
  BEGIN
    PERFORM public.set_model_training_preference('1.0', TRUE);
    RAISE EXCEPTION 'Shared sample account could opt in';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$
BEGIN
  IF NOT public.can_use_owner_training_data('99000000-0000-4000-8000-000000000001')
    OR public.can_use_owner_training_data('99000000-0000-4000-8000-000000000002')
    OR public.can_use_owner_training_data('99000000-0000-4000-8000-000000000003') THEN
    RAISE EXCEPTION 'Training eligibility must require an explicit, current owner opt-in';
  END IF;
END;
$$;
RESET ROLE;

UPDATE legal.release SET terms_version = 'next-terms', training_version = 'next-training';
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF public.get_legal_status() ->> 'accepted_at' IS NOT NULL
    OR public.get_legal_status() -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB
    OR public.has_current_legal_access()
    OR EXISTS (SELECT 1 FROM public.machines WHERE machine_code = 'LEGAL-1') THEN
    RAISE EXCEPTION 'A previous release remained current';
  END IF;
  BEGIN
    INSERT INTO public.machines (owner_id, machine_code, name, location_name)
    VALUES (auth.uid(), 'LEGAL-NO', 'Forbidden machine', 'Test site');
    RAISE EXCEPTION 'Direct owner write bypassed the legal gate';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.save_push_subscription('https://test.invalid/endpoint', 'test-key', 'test-auth');
    RAISE EXCEPTION 'Definer push RPC bypassed the legal gate';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- A signed-in customer with an outdated receipt can still report an issue.
  PERFORM public.submit_customer_report('0123456789abcdef0123456789abcdef', 'item_stuck');
  BEGIN
    PERFORM public.set_model_training_preference('next-training', TRUE);
    RAISE EXCEPTION 'Owner with outdated terms could opt in';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF public.accept_legal_documents('next-terms', '2.0') ->> 'accepted_at' IS NULL THEN
    RAISE EXCEPTION 'Owner could not accept the new release';
  END IF;
  IF NOT public.has_current_legal_access()
    OR NOT EXISTS (SELECT 1 FROM public.machines WHERE machine_code = 'LEGAL-1') THEN
    RAISE EXCEPTION 'The new receipt did not restore owner access';
  END IF;
  PERFORM public.set_model_training_preference('next-training', TRUE);
  PERFORM public.set_model_training_preference('next-training', FALSE);
END;
$$;

SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000003';
DO $$
BEGIN
  IF NOT public.has_current_legal_access()
    OR NOT EXISTS (SELECT 1 FROM public.machines WHERE machine_code = 'LEGAL-DEMO') THEN
    RAISE EXCEPTION 'Shared demo lost access after a version change';
  END IF;
  BEGIN
    UPDATE public.machines SET name = 'Forbidden edit' WHERE machine_code = 'LEGAL-DEMO';
    RAISE EXCEPTION 'Shared demo gained write access';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM legal.acceptances WHERE owner_id = '99000000-0000-4000-8000-000000000001') <> 2
    OR (SELECT count(*) FROM legal.training_preference_events
        WHERE owner_id = '99000000-0000-4000-8000-000000000001') <> 5
    OR public.can_use_owner_training_data('99000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'Consent history or withdrawal was not preserved';
  END IF;
END;
$$;

ROLLBACK;
