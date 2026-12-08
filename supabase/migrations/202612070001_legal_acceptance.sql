-- Versioned owner acceptance. The API can read or record only its signed-in
-- owner's choices. The private tables and timestamps are never client-writable.
CREATE SCHEMA legal;
REVOKE ALL ON SCHEMA legal FROM PUBLIC, anon, authenticated;

CREATE TABLE legal.release (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  terms_version TEXT NOT NULL,
  privacy_version TEXT NOT NULL,
  training_version TEXT NOT NULL
);

INSERT INTO legal.release (terms_version, privacy_version, training_version)
VALUES ('1.0', '1.0', '1.0');

CREATE TABLE legal.acceptances (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  privacy_version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (owner_id, terms_version, privacy_version)
);

CREATE TABLE legal.training_preferences (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  allowed BOOLEAN NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);

REVOKE ALL ON ALL TABLES IN SCHEMA legal FROM PUBLIC, anon, authenticated;
ALTER TABLE legal.release ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal.acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal.training_preferences ENABLE ROW LEVEL SECURITY;

-- Record a new account's decision in the database transaction that creates it.
-- Later edits to user metadata never alter this receipt. This also works before
-- email confirmation, when Supabase has created the user but has no session yet.
CREATE FUNCTION legal.record_signup_acceptance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_release legal.release%ROWTYPE;
  receipt JSONB := NEW.raw_user_meta_data -> 'legal_acceptance';
BEGIN
  SELECT * INTO STRICT current_release FROM legal.release FOR SHARE;

  IF receipt -> 'accepted' IS DISTINCT FROM 'true'::JSONB
    OR receipt ->> 'terms_version' IS DISTINCT FROM current_release.terms_version
    OR receipt ->> 'privacy_version' IS DISTINCT FROM current_release.privacy_version THEN
    RAISE EXCEPTION 'Current terms and privacy notice must be acknowledged'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO legal.acceptances (owner_id, terms_version, privacy_version)
  VALUES (NEW.id, current_release.terms_version, current_release.privacy_version);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION legal.record_signup_acceptance() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_signup_acceptance
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION legal.record_signup_acceptance();

CREATE FUNCTION public.get_legal_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner UUID := auth.uid();
  current_release legal.release%ROWTYPE;
  receipt_time TIMESTAMPTZ;
  training_choice BOOLEAN;
BEGIN
  IF owner IS NULL THEN
    RAISE EXCEPTION 'Sign-in required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT current_release FROM legal.release;
  SELECT a.accepted_at INTO receipt_time
  FROM legal.acceptances a
  WHERE a.owner_id = owner AND a.terms_version = current_release.terms_version
    AND a.privacy_version = current_release.privacy_version;
  SELECT t.allowed INTO training_choice
  FROM legal.training_preferences t
  WHERE t.owner_id = owner AND t.version = current_release.training_version;

  RETURN jsonb_build_object(
    'terms_version', current_release.terms_version,
    'privacy_version', current_release.privacy_version,
    'training_version', current_release.training_version,
    'accepted_at', receipt_time,
    'is_demo', EXISTS (SELECT 1 FROM demo_readonly.accounts d WHERE d.owner_id = owner),
    'training_allowed', COALESCE(training_choice, FALSE)
  );
END;
$$;

CREATE FUNCTION public.accept_legal_documents(p_terms_version TEXT, p_privacy_version TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner UUID := auth.uid();
  current_release legal.release%ROWTYPE;
BEGIN
  IF owner IS NULL OR EXISTS (SELECT 1 FROM demo_readonly.accounts d WHERE d.owner_id = owner) THEN
    RAISE EXCEPTION 'Owner account required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT current_release FROM legal.release FOR SHARE;
  IF p_terms_version IS DISTINCT FROM current_release.terms_version
    OR p_privacy_version IS DISTINCT FROM current_release.privacy_version THEN
    RAISE EXCEPTION 'Legal document versions have changed' USING ERRCODE = '22023';
  END IF;

  INSERT INTO legal.acceptances (owner_id, terms_version, privacy_version)
  VALUES (owner, current_release.terms_version, current_release.privacy_version)
  ON CONFLICT (owner_id, terms_version, privacy_version) DO NOTHING;

  RETURN public.get_legal_status();
END;
$$;

CREATE FUNCTION public.set_model_training_preference(p_version TEXT, p_allowed BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner UUID := auth.uid();
  current_release legal.release%ROWTYPE;
BEGIN
  IF owner IS NULL OR EXISTS (SELECT 1 FROM demo_readonly.accounts d WHERE d.owner_id = owner) THEN
    RAISE EXCEPTION 'Owner account required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT current_release FROM legal.release FOR SHARE;
  IF p_version IS DISTINCT FROM current_release.training_version OR p_allowed IS NULL THEN
    RAISE EXCEPTION 'Current training choice required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM legal.acceptances a
    WHERE a.owner_id = owner AND a.terms_version = current_release.terms_version
      AND a.privacy_version = current_release.privacy_version
  ) THEN
    RAISE EXCEPTION 'Current legal documents have not been acknowledged'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO legal.training_preferences (owner_id, version, allowed)
  VALUES (owner, current_release.training_version, p_allowed)
  ON CONFLICT (owner_id) DO UPDATE
    SET version = EXCLUDED.version, allowed = EXCLUDED.allowed, changed_at = EXCLUDED.changed_at
    WHERE (training_preferences.version, training_preferences.allowed)
      IS DISTINCT FROM (EXCLUDED.version, EXCLUDED.allowed);

  RETURN public.get_legal_status();
END;
$$;

REVOKE ALL ON FUNCTION public.get_legal_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_legal_documents(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_model_training_preference(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_legal_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_legal_documents(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_model_training_preference(TEXT, BOOLEAN) TO authenticated;
