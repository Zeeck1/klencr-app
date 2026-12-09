-- Smart Feed Normal AI: switch from rolling weekly window to UTC calendar day (3 asks/day default).

INSERT INTO public.app_settings (key, value)
VALUES ('smartfeed_normal_ai_daily_post_limit', '3'::jsonb)
ON CONFLICT (key) DO NOTHING;

UPDATE public.app_settings
SET value = '1'::jsonb, updated_at = now()
WHERE key = 'smartfeed_normal_ai_window_days';

COMMENT ON TABLE public.app_settings IS
  'Platform-wide settings (edit in Supabase Dashboard). Keys include smartfeed_normal_ai_daily_post_limit, ai_studio_free_daily_message_limit.';

CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_daily_post_limit()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(0, LEAST(999, FLOOR(COALESCE(
    public.get_app_setting_number('smartfeed_normal_ai_daily_post_limit', NULL),
    public.get_app_setting_number('smartfeed_normal_ai_weekly_post_limit', 3)
  ))::INTEGER));
$$;

CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_daily_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(*)::INTEGER
  FROM public.questions q
  WHERE q.user_id = p_user_id
    AND q.ask_source = 'smartfeed'
    AND q.ai_model_tier = 'normal'
    AND q.created_at >= date_trunc('day', now() AT TIME ZONE 'UTC');
$$;

-- Backward-compatible alias used by older edge deployments.
CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_weekly_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_smartfeed_normal_ai_daily_count(p_user_id);
$$;

CREATE OR REPLACE FUNCTION public.get_my_smartfeed_normal_ai_quota()
RETURNS JSON
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_limit INTEGER;
  v_used INTEGER;
BEGIN
  v_limit := public.get_smartfeed_normal_ai_daily_post_limit();

  IF v_user_id IS NULL THEN
    RETURN json_build_object(
      'used', 0,
      'limit', v_limit,
      'window_days', 1,
      'remaining', v_limit
    );
  END IF;

  v_used := public.get_smartfeed_normal_ai_daily_count(v_user_id);

  RETURN json_build_object(
    'used', v_used,
    'limit', v_limit,
    'window_days', 1,
    'remaining', GREATEST(0, v_limit - v_used)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_smartfeed_normal_ai_daily_post_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_smartfeed_normal_ai_daily_post_limit() TO service_role;

REVOKE ALL ON FUNCTION public.get_smartfeed_normal_ai_daily_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_smartfeed_normal_ai_daily_count(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
