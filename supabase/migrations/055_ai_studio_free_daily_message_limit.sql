-- AI Studio daily message quota for free users (editable in Supabase `app_settings`).

INSERT INTO public.app_settings (key, value)
VALUES ('ai_studio_free_daily_message_limit', '5'::jsonb)
ON CONFLICT (key) DO NOTHING;

COMMENT ON TABLE public.app_settings IS
  'Platform-wide settings (edit in Supabase Dashboard). Keys include smartfeed_normal_ai_weekly_post_limit, smartfeed_normal_ai_window_days, ai_studio_free_daily_message_limit.';

CREATE OR REPLACE FUNCTION public.get_ai_studio_free_daily_message_limit()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(0, LEAST(999, FLOOR(public.get_app_setting_number(
    'ai_studio_free_daily_message_limit',
    5
  ))::INTEGER));
$$;

CREATE OR REPLACE FUNCTION public.get_ai_studio_daily_message_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(*)::INTEGER
  FROM public.questions q
  WHERE q.user_id = p_user_id
    AND q.ask_source = 'chat'
    AND q.created_at >= date_trunc('day', now() AT TIME ZONE 'UTC');
$$;

CREATE OR REPLACE FUNCTION public.get_my_ai_studio_daily_quota()
RETURNS JSON
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_is_premium BOOLEAN := false;
  v_limit INTEGER;
  v_used INTEGER;
  v_override INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object(
      'used', 0,
      'limit', public.get_ai_studio_free_daily_message_limit(),
      'remaining', public.get_ai_studio_free_daily_message_limit(),
      'is_premium', false
    );
  END IF;

  SELECT u.is_premium, u.daily_ai_question_limit
  INTO v_is_premium, v_override
  FROM public.users u
  WHERE u.id = v_user_id;

  v_is_premium := COALESCE(v_is_premium, false);
  v_used := public.get_ai_studio_daily_message_count(v_user_id);

  IF v_is_premium THEN
    IF v_override IS NOT NULL AND v_override >= 0 THEN
      v_limit := LEAST(v_override, 999);
    ELSE
      v_limit := 5;
    END IF;
  ELSE
    v_limit := public.get_ai_studio_free_daily_message_limit();
  END IF;

  RETURN json_build_object(
    'used', v_used,
    'limit', v_limit,
    'remaining', GREATEST(0, v_limit - v_used),
    'is_premium', v_is_premium
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ai_studio_free_daily_message_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_studio_free_daily_message_limit() TO service_role;

REVOKE ALL ON FUNCTION public.get_ai_studio_daily_message_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_studio_daily_message_count(UUID) TO service_role;

GRANT EXECUTE ON FUNCTION public.get_my_ai_studio_daily_quota() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_ai_studio_daily_quota() TO service_role;

NOTIFY pgrst, 'reload schema';
