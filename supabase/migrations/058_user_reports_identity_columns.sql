-- 058: Store reported & reporter username and email address directly on user_reports.

ALTER TABLE public.user_reports
  ADD COLUMN IF NOT EXISTS reported_username TEXT,
  ADD COLUMN IF NOT EXISTS reported_email TEXT,
  ADD COLUMN IF NOT EXISTS reporter_username TEXT,
  ADD COLUMN IF NOT EXISTS reporter_email TEXT;

CREATE OR REPLACE FUNCTION public.populate_user_report_identities()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_reported_name TEXT;
  v_reported_email TEXT;
  v_reporter_name TEXT;
  v_reporter_email TEXT;
BEGIN
  SELECT
    COALESCE(NULLIF(trim(u.display_name), ''), NEW.reported_username),
    COALESCE(NULLIF(trim(u.email), ''), NULLIF(trim(au.email), ''), NEW.reported_email)
  INTO v_reported_name, v_reported_email
  FROM public.users u
  LEFT JOIN auth.users au ON au.id = u.id
  WHERE u.id = NEW.reported_user_id;

  SELECT
    COALESCE(NULLIF(trim(u.display_name), ''), NEW.reporter_username),
    COALESCE(NULLIF(trim(u.email), ''), NULLIF(trim(au.email), ''), NEW.reporter_email)
  INTO v_reporter_name, v_reporter_email
  FROM public.users u
  LEFT JOIN auth.users au ON au.id = u.id
  WHERE u.id = NEW.reporter_id;

  NEW.reported_username := COALESCE(v_reported_name, NEW.reported_username);
  NEW.reported_email := COALESCE(v_reported_email, NEW.reported_email);
  NEW.reporter_username := COALESCE(v_reporter_name, NEW.reporter_username);
  NEW.reporter_email := COALESCE(v_reporter_email, NEW.reporter_email);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_populate_user_report_identities ON public.user_reports;
CREATE TRIGGER trg_populate_user_report_identities
  BEFORE INSERT ON public.user_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.populate_user_report_identities();

-- Backfill any existing rows in user_reports.
UPDATE public.user_reports ur
SET
  reported_username = COALESCE(NULLIF(trim(ur.reported_username), ''), NULLIF(trim(ru.display_name), '')),
  reported_email = COALESCE(NULLIF(trim(ur.reported_email), ''), NULLIF(trim(ru.email), ''), NULLIF(trim(rau.email), '')),
  reporter_username = COALESCE(NULLIF(trim(ur.reporter_username), ''), NULLIF(trim(me.display_name), '')),
  reporter_email = COALESCE(NULLIF(trim(ur.reporter_email), ''), NULLIF(trim(me.email), ''), NULLIF(trim(mau.email), ''))
FROM public.users ru
LEFT JOIN auth.users rau ON rau.id = ru.id,
public.users me
LEFT JOIN auth.users mau ON mau.id = me.id
WHERE ur.reported_user_id = ru.id
  AND ur.reporter_id = me.id
  AND (
    ur.reported_username IS NULL
    OR ur.reported_email IS NULL
    OR ur.reporter_username IS NULL
    OR ur.reporter_email IS NULL
  );
