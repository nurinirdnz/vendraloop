-- Only explicit changes create events. The current choice remains the source
-- of eligibility, so withdrawing does not erase the earlier consent record.
CREATE TABLE legal.training_preference_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  allowed BOOLEAN NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE legal.training_preference_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON legal.training_preference_events FROM PUBLIC, anon, authenticated;

CREATE FUNCTION legal.record_training_preference_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO legal.training_preference_events (owner_id, version, allowed, changed_at)
  VALUES (NEW.owner_id, NEW.version, NEW.allowed, NEW.changed_at);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION legal.record_training_preference_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_training_preference_event
AFTER INSERT OR UPDATE ON legal.training_preferences
FOR EACH ROW EXECUTE FUNCTION legal.record_training_preference_event();

-- A future approved export must check this per owner at extraction time.
-- This function returns eligibility only and grants no access to records.
CREATE FUNCTION public.can_use_owner_training_data(p_owner_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM demo_readonly.accounts WHERE owner_id = p_owner_id)
    AND EXISTS (
      SELECT 1
      FROM legal.training_preferences AS t
      JOIN legal.release AS r ON t.version = r.training_version
      JOIN legal.acceptances AS a USING (owner_id, terms_version, privacy_version)
      WHERE t.owner_id = p_owner_id AND t.allowed
    );
$$;

REVOKE ALL ON FUNCTION public.can_use_owner_training_data(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_use_owner_training_data(UUID) TO service_role;
