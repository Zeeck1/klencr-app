-- Smart Feed Normal AI weekly post quota (global defaults editable in Supabase Dashboard).

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_settings IS
  'Platform-wide settings (edit in Supabase Dashboard). Keys: smartfeed_normal_ai_weekly_post_limit, smartfeed_normal_ai_window_days.';

INSERT INTO public.app_settings (key, value)
VALUES
  ('smartfeed_normal_ai_weekly_post_limit', '3'::jsonb),
  ('smartfeed_normal_ai_window_days', '7'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read app settings" ON public.app_settings;
CREATE POLICY "Authenticated read app settings"
  ON public.app_settings FOR SELECT
  TO authenticated
  USING (true);

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS ask_source TEXT,
  ADD COLUMN IF NOT EXISTS ai_model_tier TEXT;

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_ask_source_check;
ALTER TABLE public.questions
  ADD CONSTRAINT questions_ask_source_check
  CHECK (ask_source IS NULL OR ask_source IN ('smartfeed', 'chat'));

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_ai_model_tier_check;
ALTER TABLE public.questions
  ADD CONSTRAINT questions_ai_model_tier_check
  CHECK (ai_model_tier IS NULL OR ai_model_tier IN ('normal', 'latest'));

COMMENT ON COLUMN public.questions.ask_source IS
  'Where the AI ask originated: smartfeed (feed post) or chat (AI Studio). Set by ask-ai edge function.';
COMMENT ON COLUMN public.questions.ai_model_tier IS
  'AI model tier used for this ask: normal or latest. Used for Smart Feed Normal AI weekly quota.';

CREATE OR REPLACE FUNCTION public.get_app_setting_number(p_key TEXT, p_default NUMERIC)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT (s.value #>> '{}')::NUMERIC
      FROM public.app_settings s
      WHERE s.key = p_key
    ),
    p_default
  );
$$;

CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_window_days()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(1, LEAST(365, FLOOR(public.get_app_setting_number(
    'smartfeed_normal_ai_window_days',
    7
  ))::INTEGER));
$$;

CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_weekly_post_limit()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(0, LEAST(999, FLOOR(public.get_app_setting_number(
    'smartfeed_normal_ai_weekly_post_limit',
    3
  ))::INTEGER));
$$;

CREATE OR REPLACE FUNCTION public.get_smartfeed_normal_ai_weekly_count(p_user_id UUID)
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
    AND q.created_at >= (now() AT TIME ZONE 'UTC') - (
      public.get_smartfeed_normal_ai_window_days() || ' days'
    )::INTERVAL;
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
  v_window_days INTEGER;
  v_used INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object(
      'used', 0,
      'limit', public.get_smartfeed_normal_ai_weekly_post_limit(),
      'window_days', public.get_smartfeed_normal_ai_window_days(),
      'remaining', public.get_smartfeed_normal_ai_weekly_post_limit()
    );
  END IF;

  v_limit := public.get_smartfeed_normal_ai_weekly_post_limit();
  v_window_days := public.get_smartfeed_normal_ai_window_days();
  v_used := public.get_smartfeed_normal_ai_weekly_count(v_user_id);

  RETURN json_build_object(
    'used', v_used,
    'limit', v_limit,
    'window_days', v_window_days,
    'remaining', GREATEST(0, v_limit - v_used)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_app_setting_number(TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_app_setting_number(TEXT, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.get_smartfeed_normal_ai_window_days() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_smartfeed_normal_ai_window_days() TO service_role;

REVOKE ALL ON FUNCTION public.get_smartfeed_normal_ai_weekly_post_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_smartfeed_normal_ai_weekly_post_limit() TO service_role;

REVOKE ALL ON FUNCTION public.get_smartfeed_normal_ai_weekly_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_smartfeed_normal_ai_weekly_count(UUID) TO service_role;

GRANT EXECUTE ON FUNCTION public.get_my_smartfeed_normal_ai_quota() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_smartfeed_normal_ai_quota() TO service_role;

DROP FUNCTION IF EXISTS public.create_question_for_ai(uuid, text, text, text, text, real);

CREATE OR REPLACE FUNCTION public.create_question_for_ai(
  p_user_id UUID,
  p_question_text TEXT,
  p_image_url TEXT DEFAULT NULL,
  p_video_url TEXT DEFAULT NULL,
  p_video_thumbnail_url TEXT DEFAULT NULL,
  p_video_duration_sec REAL DEFAULT NULL,
  p_ask_source TEXT DEFAULT 'smartfeed',
  p_ai_model_tier TEXT DEFAULT 'normal'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id UUID;
  v_ask_source TEXT;
  v_ai_model_tier TEXT;
BEGIN
  v_ask_source := CASE
    WHEN p_ask_source IN ('smartfeed', 'chat') THEN p_ask_source
    ELSE 'smartfeed'
  END;
  v_ai_model_tier := CASE
    WHEN p_ai_model_tier IN ('normal', 'latest') THEN p_ai_model_tier
    ELSE 'normal'
  END;

  INSERT INTO public.questions (
    user_id,
    question_text,
    image_url,
    video_url,
    video_thumbnail_url,
    video_duration_sec,
    ask_source,
    ai_model_tier
  )
  VALUES (
    p_user_id,
    p_question_text,
    p_image_url,
    p_video_url,
    p_video_thumbnail_url,
    p_video_duration_sec,
    v_ask_source,
    v_ai_model_tier
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_question_for_ai(uuid, text, text, text, text, real, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_question_for_ai(uuid, text, text, text, text, real, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
