-- Run only against an isolated database after applying the migrations.
-- All fixtures and release changes are rolled back.
BEGIN;

DO $$
BEGIN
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
       '{"legal_acceptance":{"accepted":true,"terms_version":"outdated","privacy_version":"1.0"}}');
    RAISE EXCEPTION 'Signup with an outdated document succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

INSERT INTO auth.users (id, raw_user_meta_data) VALUES
  ('99000000-0000-4000-8000-000000000001',
   '{"legal_acceptance":{"accepted":true,"terms_version":"1.0","privacy_version":"1.0","accepted_at":"1900-01-01"}}'),
  ('99000000-0000-4000-8000-000000000002',
   '{"legal_acceptance":{"accepted":true,"terms_version":"1.0","privacy_version":"1.0"}}'),
  ('99000000-0000-4000-8000-000000000003',
   '{"legal_acceptance":{"accepted":true,"terms_version":"1.0","privacy_version":"1.0"}}');

INSERT INTO demo_readonly.accounts (owner_id)
VALUES ('99000000-0000-4000-8000-000000000003');

SET LOCAL ROLE anon;
DO $$
BEGIN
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

  second_receipt := public.accept_legal_documents('1.0', '1.0');
  IF second_receipt ->> 'accepted_at' IS DISTINCT FROM first_receipt ->> 'accepted_at' THEN
    RAISE EXCEPTION 'The original timestamp changed on repeated acceptance';
  END IF;

  BEGIN
    UPDATE legal.acceptances SET accepted_at = '1900-01-01';
    RAISE EXCEPTION 'Client could edit acceptance records directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.accept_legal_documents('outdated', '1.0');
    RAISE EXCEPTION 'Client could accept an outdated version';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  IF public.set_model_training_preference('1.0', TRUE) -> 'training_allowed' IS DISTINCT FROM 'true'::JSONB
    OR public.set_model_training_preference('1.0', FALSE) -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB
    OR public.get_legal_status() ->> 'accepted_at' IS NULL THEN
    RAISE EXCEPTION 'Training choice was not independent of mandatory acceptance';
  END IF;

  PERFORM public.set_model_training_preference('1.0', TRUE);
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

UPDATE legal.release SET terms_version = 'next-terms', training_version = 'next-training';
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '99000000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF public.get_legal_status() ->> 'accepted_at' IS NOT NULL
    OR public.get_legal_status() -> 'training_allowed' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'A previous release remained current';
  END IF;
  BEGIN
    PERFORM public.set_model_training_preference('next-training', TRUE);
    RAISE EXCEPTION 'Owner with outdated terms could opt in';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF public.accept_legal_documents('next-terms', '1.0') ->> 'accepted_at' IS NULL THEN
    RAISE EXCEPTION 'Owner could not accept the new release';
  END IF;
END;
$$;
RESET ROLE;

ROLLBACK;
