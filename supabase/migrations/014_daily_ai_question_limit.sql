-- Per-user override for how many AI questions count against the daily quota (text asks).
-- NULL = use tier default (1 for free, 5 for Pro). Non-null = explicit cap (0..999).
-- Clients cannot change this; edit in Supabase Dashboard (SQL) or with service role.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS daily_ai_question_limit INTEGER NULL;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_daily_ai_question_limit_range;

ALTER TABLE public.users
  ADD CONSTRAINT users_daily_ai_question_limit_range
  CHECK (
    daily_ai_question_limit IS NULL
    OR (daily_ai_question_limit >= 0 AND daily_ai_question_limit <= 999)
  );

COMMENT ON COLUMN public.users.daily_ai_question_limit IS
  'Override for max AI questions per day (same window as get_daily_question_count). NULL = tier default (1 free / 5 Pro). Not updatable by authenticated API clients.';

CREATE OR REPLACE FUNCTION public.prevent_client_daily_ai_question_limit_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.daily_ai_question_limit IS DISTINCT FROM OLD.daily_ai_question_limit THEN
    IF auth.role() IN ('authenticated', 'anon') THEN
      NEW.daily_ai_question_limit := OLD.daily_ai_question_limit;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_prevent_client_daily_ai_limit_change ON public.users;
CREATE TRIGGER users_prevent_client_daily_ai_limit_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_daily_ai_question_limit_change();
