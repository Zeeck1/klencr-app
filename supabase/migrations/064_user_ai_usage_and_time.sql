-- 064: Per-user AI model usage counts & daily app usage time tracking.

CREATE TABLE IF NOT EXISTS public.user_ai_model_usage (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ai_model TEXT NOT NULL CHECK (ai_model IN ('claude', 'chatgpt', 'gemini', 'grok', 'klencr')),
  usage_count BIGINT NOT NULL DEFAULT 0,
  total_response_ms BIGINT NOT NULL DEFAULT 0,
  first_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ai_model)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_model_usage_user
  ON public.user_ai_model_usage (user_id, usage_count DESC);

ALTER TABLE public.user_ai_model_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own AI model usage" ON public.user_ai_model_usage;
CREATE POLICY "Users can view own AI model usage"
  ON public.user_ai_model_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.increment_user_ai_model_usage(
  p_user_id UUID,
  p_ai_model TEXT,
  p_latency_ms INTEGER DEFAULT 0
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_latency BIGINT := GREATEST(0, COALESCE(p_latency_ms, 0));
BEGIN
  IF p_user_id IS NULL OR p_ai_model NOT IN ('claude', 'chatgpt', 'gemini', 'grok', 'klencr') THEN
    RETURN;
  END IF;

  INSERT INTO public.user_ai_model_usage (
    user_id,
    ai_model,
    usage_count,
    total_response_ms,
    first_used_at,
    last_used_at
  )
  VALUES (
    p_user_id,
    p_ai_model,
    1,
    v_latency,
    now(),
    now()
  )
  ON CONFLICT (user_id, ai_model)
  DO UPDATE SET
    usage_count = public.user_ai_model_usage.usage_count + 1,
    total_response_ms = public.user_ai_model_usage.total_response_ms + v_latency,
    last_used_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.increment_user_ai_model_usage(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_user_ai_model_usage(UUID, TEXT, INTEGER) TO service_role;

-- Backfill existing successful AI usage counts from openrouter_usage_logs
INSERT INTO public.user_ai_model_usage (
  user_id,
  ai_model,
  usage_count,
  total_response_ms,
  first_used_at,
  last_used_at
)
SELECT
  l.user_id,
  l.app_model,
  COUNT(*)::BIGINT,
  COALESCE(SUM(GREATEST(0, COALESCE(l.latency_ms, 0))), 0)::BIGINT,
  MIN(l.created_at),
  MAX(l.created_at)
FROM public.openrouter_usage_logs l
WHERE l.status = 'success'
  AND l.app_model IN ('claude', 'chatgpt', 'gemini', 'grok', 'klencr')
GROUP BY l.user_id, l.app_model
ON CONFLICT (user_id, ai_model) DO NOTHING;

-- Daily active app usage time per user (seconds spent in foreground)
CREATE TABLE IF NOT EXISTS public.user_daily_app_usage (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  active_seconds INTEGER NOT NULL DEFAULT 0 CHECK (active_seconds >= 0 AND active_seconds <= 86400),
  session_count INTEGER NOT NULL DEFAULT 0 CHECK (session_count >= 0),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_user_daily_app_usage_date
  ON public.user_daily_app_usage (usage_date DESC, active_seconds DESC);

ALTER TABLE public.user_daily_app_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own daily app usage" ON public.user_daily_app_usage;
CREATE POLICY "Users can view own daily app usage"
  ON public.user_daily_app_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.record_app_usage_time(
  p_seconds INTEGER,
  p_is_new_session BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_seconds INTEGER := LEAST(300, GREATEST(0, COALESCE(p_seconds, 0)));
  v_session_inc INTEGER := CASE WHEN p_is_new_session THEN 1 ELSE 0 END;
BEGIN
  IF v_uid IS NULL OR (v_seconds = 0 AND v_session_inc = 0) THEN
    RETURN;
  END IF;

  INSERT INTO public.user_daily_app_usage (
    user_id,
    usage_date,
    active_seconds,
    session_count,
    last_active_at
  )
  VALUES (
    v_uid,
    CURRENT_DATE,
    v_seconds,
    v_session_inc,
    now()
  )
  ON CONFLICT (user_id, usage_date)
  DO UPDATE SET
    active_seconds = LEAST(86400, public.user_daily_app_usage.active_seconds + v_seconds),
    session_count = public.user_daily_app_usage.session_count + v_session_inc,
    last_active_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.record_app_usage_time(INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_app_usage_time(INTEGER, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_user_top_ai_models(
  p_user_id UUID,
  p_limit INTEGER DEFAULT 3
)
RETURNS TABLE (
  ai_model TEXT,
  usage_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.ai_model, u.usage_count
  FROM public.user_ai_model_usage u
  WHERE u.user_id = p_user_id
    AND u.usage_count > 0
  ORDER BY u.usage_count DESC, u.last_used_at DESC
  LIMIT LEAST(10, GREATEST(1, COALESCE(p_limit, 3)));
$$;

REVOKE ALL ON FUNCTION public.get_user_top_ai_models(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_top_ai_models(UUID, INTEGER) TO authenticated;
