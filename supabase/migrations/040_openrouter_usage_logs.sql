-- 040: Per-user OpenRouter API usage logs (mirrors OpenRouter generation history).

CREATE TABLE public.openrouter_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  question_id UUID REFERENCES public.questions(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'smartfeed' CHECK (source IN ('chat', 'smartfeed', 'moderation')),
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'error')),
  app_model TEXT NOT NULL CHECK (app_model IN ('claude', 'chatgpt', 'gemini', 'grok', 'unknown')),
  openrouter_model TEXT,
  provider TEXT,
  generation_id TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  cost_usd NUMERIC(14, 8),
  generation_speed_tps NUMERIC(10, 2),
  finish_reason TEXT,
  api_key_label TEXT,
  has_vision BOOLEAN NOT NULL DEFAULT false,
  latency_ms INTEGER,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_openrouter_usage_logs_user_created
  ON public.openrouter_usage_logs (user_id, created_at DESC);

CREATE INDEX idx_openrouter_usage_logs_question
  ON public.openrouter_usage_logs (question_id)
  WHERE question_id IS NOT NULL;

CREATE INDEX idx_openrouter_usage_logs_created
  ON public.openrouter_usage_logs (created_at DESC);

ALTER TABLE public.openrouter_usage_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY openrouter_usage_logs_select_own
  ON public.openrouter_usage_logs
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

COMMENT ON TABLE public.openrouter_usage_logs IS
  'OpenRouter API call history per user. Inserts are server-only (ask-ai edge function).';

-- Summary for the signed-in user (Settings → AI usage).
CREATE OR REPLACE FUNCTION public.get_my_openrouter_usage_summary(p_days INTEGER DEFAULT 30)
RETURNS TABLE (
  total_requests BIGINT,
  successful_requests BIGINT,
  failed_requests BIGINT,
  total_prompt_tokens BIGINT,
  total_completion_tokens BIGINT,
  total_tokens BIGINT,
  total_cost_usd NUMERIC,
  avg_speed_tps NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    COUNT(*)::BIGINT AS total_requests,
    COUNT(*) FILTER (WHERE status = 'success')::BIGINT AS successful_requests,
    COUNT(*) FILTER (WHERE status = 'error')::BIGINT AS failed_requests,
    COALESCE(SUM(prompt_tokens), 0)::BIGINT AS total_prompt_tokens,
    COALESCE(SUM(completion_tokens), 0)::BIGINT AS total_completion_tokens,
    COALESCE(SUM(total_tokens), 0)::BIGINT AS total_tokens,
    COALESCE(SUM(cost_usd), 0)::NUMERIC AS total_cost_usd,
    ROUND(AVG(generation_speed_tps) FILTER (WHERE generation_speed_tps IS NOT NULL), 2) AS avg_speed_tps
  FROM public.openrouter_usage_logs
  WHERE user_id = auth.uid()
    AND created_at >= now() - make_interval(days => GREATEST(p_days, 1));
$$;

GRANT EXECUTE ON FUNCTION public.get_my_openrouter_usage_summary(INTEGER) TO authenticated;

-- Paginated log rows for the signed-in user.
CREATE OR REPLACE FUNCTION public.get_my_openrouter_usage_logs(
  p_limit INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS SETOF public.openrouter_usage_logs
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT *
  FROM public.openrouter_usage_logs
  WHERE user_id = auth.uid()
  ORDER BY created_at DESC
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 50), 200), 1)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$$;

GRANT EXECUTE ON FUNCTION public.get_my_openrouter_usage_logs(INTEGER, INTEGER) TO authenticated;

-- Admin / Supabase SQL editor: usage grouped by user.
CREATE OR REPLACE VIEW public.openrouter_usage_by_user AS
SELECT
  u.id AS user_id,
  u.email,
  u.display_name,
  COUNT(l.id)::BIGINT AS total_requests,
  COUNT(l.id) FILTER (WHERE l.status = 'success')::BIGINT AS successful_requests,
  COALESCE(SUM(l.prompt_tokens), 0)::BIGINT AS total_prompt_tokens,
  COALESCE(SUM(l.completion_tokens), 0)::BIGINT AS total_completion_tokens,
  COALESCE(SUM(l.cost_usd), 0)::NUMERIC AS total_cost_usd,
  MAX(l.created_at) AS last_request_at
FROM public.users u
LEFT JOIN public.openrouter_usage_logs l ON l.user_id = u.id
GROUP BY u.id, u.email, u.display_name;

COMMENT ON VIEW public.openrouter_usage_by_user IS
  'Aggregate OpenRouter usage per user — query in Supabase SQL editor (service role).';

REVOKE ALL ON public.openrouter_usage_by_user FROM anon, authenticated;
