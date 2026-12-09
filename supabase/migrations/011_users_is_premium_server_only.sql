-- Flip Pro / blue mark: `is_premium` must be set only by server (Stripe webhook + service role),
-- not by authenticated users updating their own row (prevents forging premium status).

COMMENT ON COLUMN public.users.is_premium IS
  'Flip Pro subscriber; drives quotas, Stripe billing, and the in-app Pro blue mark. Updated by Edge Functions using the service role (e.g. stripe-webhook).';

CREATE OR REPLACE FUNCTION public.prevent_client_is_premium_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.is_premium IS DISTINCT FROM OLD.is_premium THEN
    -- PostgREST: anon / authenticated JWTs cannot change premium; service_role (Edge Functions) can.
    -- NULL role (e.g. maintenance SQL) is allowed so support can correct data if needed.
    IF auth.role() IN ('authenticated', 'anon') THEN
      NEW.is_premium := OLD.is_premium;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_prevent_client_premium_toggle ON public.users;
CREATE TRIGGER users_prevent_client_premium_toggle
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_is_premium_change();
