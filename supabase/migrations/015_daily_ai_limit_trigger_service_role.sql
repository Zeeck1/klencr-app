-- Fix: Table Editor / Dashboard often uses an authenticated JWT. The previous trigger
-- blocked ALL authenticated writes to daily_ai_question_limit, so admin edits reverted
-- to NULL and the app kept the 1/day (or 5/day) tier cap.
-- Only block when the row owner (end user) updates their own profile via PostgREST.

CREATE OR REPLACE FUNCTION public.prevent_client_daily_ai_question_limit_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.daily_ai_question_limit IS DISTINCT FROM OLD.daily_ai_question_limit THEN
    IF auth.role() = 'authenticated'
       AND auth.uid() IS NOT NULL
       AND auth.uid() = NEW.id THEN
      NEW.daily_ai_question_limit := OLD.daily_ai_question_limit;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
