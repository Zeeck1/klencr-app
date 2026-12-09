-- 042: Premium AI billable usage (cost_usd * 2) with $15/month cap for AI Studio + Smart Feed.

ALTER TABLE public.openrouter_usage_logs
  ADD COLUMN IF NOT EXISTS billable_cost_usd NUMERIC(14, 8);

UPDATE public.openrouter_usage_logs
SET billable_cost_usd = COALESCE(cost_usd, 0) * 2
WHERE billable_cost_usd IS NULL;

ALTER TABLE public.openrouter_usage_logs
  ALTER COLUMN billable_cost_usd SET DEFAULT 0;

COMMENT ON COLUMN public.openrouter_usage_logs.billable_cost_usd IS
  'Billable AI usage charge stored as cost_usd * 2 (counts toward Premium monthly cap).';

CREATE OR REPLACE FUNCTION public.set_openrouter_billable_cost_usd()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.billable_cost_usd := COALESCE(NEW.cost_usd, 0) * 2;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS openrouter_usage_logs_billable_cost ON public.openrouter_usage_logs;
CREATE TRIGGER openrouter_usage_logs_billable_cost
  BEFORE INSERT OR UPDATE OF cost_usd
  ON public.openrouter_usage_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_openrouter_billable_cost_usd();

-- Premium monthly billable usage (AI Studio + Smart Feed only), UTC calendar month.
CREATE OR REPLACE FUNCTION public.get_my_premium_ai_billable_usage()
RETURNS TABLE (
  billable_used_usd NUMERIC,
  billable_limit_usd NUMERIC,
  percent_used NUMERIC,
  is_exhausted BOOLEAN,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH bounds AS (
    SELECT
      (date_trunc('month', timezone('utc', now())) AT TIME ZONE 'UTC') AS start_utc,
      ((date_trunc('month', timezone('utc', now())) + interval '1 month') AT TIME ZONE 'UTC') AS end_utc
  ),
  usage AS (
    SELECT COALESCE(SUM(l.billable_cost_usd), 0)::NUMERIC AS used
    FROM public.openrouter_usage_logs l, bounds b
    WHERE l.user_id = auth.uid()
      AND l.source IN ('chat', 'smartfeed')
      AND l.created_at >= b.start_utc
      AND l.created_at < b.end_utc
  )
  SELECT
    u.used AS billable_used_usd,
    15::NUMERIC AS billable_limit_usd,
    LEAST(100, ROUND((u.used / 15) * 100, 2)) AS percent_used,
    (u.used >= 15) AS is_exhausted,
    b.start_utc AS period_start,
    b.end_utc AS period_end
  FROM usage u, bounds b;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_premium_ai_billable_usage() TO authenticated;

DROP FUNCTION IF EXISTS public.get_my_openrouter_usage_summary(INTEGER);

CREATE OR REPLACE FUNCTION public.get_my_openrouter_usage_summary(p_days INTEGER DEFAULT 30)
RETURNS TABLE (
  total_requests BIGINT,
  successful_requests BIGINT,
  failed_requests BIGINT,
  total_prompt_tokens BIGINT,
  total_completion_tokens BIGINT,
  total_tokens BIGINT,
  total_cost_usd NUMERIC,
  total_billable_cost_usd NUMERIC,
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
    COALESCE(SUM(billable_cost_usd), 0)::NUMERIC AS total_billable_cost_usd,
    ROUND(AVG(generation_speed_tps) FILTER (WHERE generation_speed_tps IS NOT NULL), 2) AS avg_speed_tps
  FROM public.openrouter_usage_logs
  WHERE user_id = auth.uid()
    AND created_at >= now() - make_interval(days => GREATEST(p_days, 1));
$$;

GRANT EXECUTE ON FUNCTION public.get_my_openrouter_usage_summary(INTEGER) TO authenticated;

-- Must drop first: CREATE OR REPLACE cannot insert a column before last_request_at.
DROP VIEW IF EXISTS public.openrouter_usage_by_user;

CREATE VIEW public.openrouter_usage_by_user AS
SELECT
  u.id AS user_id,
  u.email,
  u.display_name,
  COUNT(l.id)::BIGINT AS total_requests,
  COUNT(l.id) FILTER (WHERE l.status = 'success')::BIGINT AS successful_requests,
  COALESCE(SUM(l.prompt_tokens), 0)::BIGINT AS total_prompt_tokens,
  COALESCE(SUM(l.completion_tokens), 0)::BIGINT AS total_completion_tokens,
  COALESCE(SUM(l.cost_usd), 0)::NUMERIC AS total_cost_usd,
  COALESCE(SUM(l.billable_cost_usd), 0)::NUMERIC AS total_billable_cost_usd,
  MAX(l.created_at) AS last_request_at
FROM public.users u
LEFT JOIN public.openrouter_usage_logs l ON l.user_id = u.id
GROUP BY u.id, u.email, u.display_name;

COMMENT ON VIEW public.openrouter_usage_by_user IS
  'Aggregate OpenRouter usage per user — query in Supabase SQL editor (service role).';

REVOKE ALL ON public.openrouter_usage_by_user FROM anon, authenticated;
