-- 043: Premium AI usage breakdown by source (AI Studio / Smart Feed) and model.

DROP FUNCTION IF EXISTS public.get_my_premium_ai_billable_usage();

CREATE OR REPLACE FUNCTION public.get_my_premium_ai_billable_usage()
RETURNS TABLE (
  billable_used_usd NUMERIC,
  billable_limit_usd NUMERIC,
  percent_used NUMERIC,
  is_exhausted BOOLEAN,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  ai_studio_billable_usd NUMERIC,
  smartfeed_billable_usd NUMERIC,
  model_breakdown JSONB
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
  scoped AS (
    SELECT l.source, l.app_model, l.billable_cost_usd
    FROM public.openrouter_usage_logs l, bounds b
    WHERE l.user_id = auth.uid()
      AND l.source IN ('chat', 'smartfeed')
      AND l.created_at >= b.start_utc
      AND l.created_at < b.end_utc
  ),
  usage AS (
    SELECT COALESCE(SUM(billable_cost_usd), 0)::NUMERIC AS used
    FROM scoped
  ),
  by_source AS (
    SELECT
      COALESCE(SUM(billable_cost_usd) FILTER (WHERE source = 'chat'), 0)::NUMERIC AS ai_studio,
      COALESCE(SUM(billable_cost_usd) FILTER (WHERE source = 'smartfeed'), 0)::NUMERIC AS smartfeed
    FROM scoped
  ),
  by_model AS (
    SELECT
      source,
      app_model,
      COALESCE(SUM(billable_cost_usd), 0)::NUMERIC AS billable_usd,
      COUNT(*)::BIGINT AS requests
    FROM scoped
    GROUP BY source, app_model
  )
  SELECT
    u.used AS billable_used_usd,
    15::NUMERIC AS billable_limit_usd,
    LEAST(100, ROUND((u.used / 15) * 100, 2)) AS percent_used,
    (u.used >= 15) AS is_exhausted,
    b.start_utc AS period_start,
    b.end_utc AS period_end,
    s.ai_studio AS ai_studio_billable_usd,
    s.smartfeed AS smartfeed_billable_usd,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'source', m.source,
            'app_model', m.app_model,
            'billable_usd', m.billable_usd,
            'requests', m.requests
          )
          ORDER BY m.source, m.app_model
        )
        FROM by_model m
      ),
      '[]'::jsonb
    ) AS model_breakdown
  FROM usage u, bounds b, by_source s;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_premium_ai_billable_usage() TO authenticated;
