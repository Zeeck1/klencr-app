-- Per-user override for how many video posts count against the daily quota.
-- NULL = use tier default (0 for free, 3 for Pro). Non-null = explicit cap (0..999).
-- Clients cannot change this; edit in Supabase Dashboard (SQL) or with service role.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS daily_video_post_limit INTEGER NULL;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_daily_video_post_limit_range;

ALTER TABLE public.users
  ADD CONSTRAINT users_daily_video_post_limit_range
  CHECK (
    daily_video_post_limit IS NULL
    OR (daily_video_post_limit >= 0 AND daily_video_post_limit <= 999)
  );

COMMENT ON COLUMN public.users.daily_video_post_limit IS
  'Override for max video posts per UTC day. NULL = tier default (0 free / 3 Pro). Not updatable by end users via API.';

CREATE OR REPLACE FUNCTION public.prevent_client_daily_video_post_limit_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.daily_video_post_limit IS DISTINCT FROM OLD.daily_video_post_limit THEN
    IF auth.role() = 'authenticated'
       AND auth.uid() IS NOT NULL
       AND auth.uid() = NEW.id THEN
      NEW.daily_video_post_limit := OLD.daily_video_post_limit;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_prevent_client_daily_video_limit_change ON public.users;
CREATE TRIGGER users_prevent_client_daily_video_limit_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_daily_video_post_limit_change();
