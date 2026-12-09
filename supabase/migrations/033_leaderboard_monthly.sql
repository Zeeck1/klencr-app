-- Leaderboard counts reactions from the current UTC calendar month only.
CREATE OR REPLACE FUNCTION public.get_leaderboard_public_posts(p_limit integer DEFAULT 3)
RETURNS TABLE (
  post_id uuid,
  reaction_total bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sub.post_id, sub.reaction_total
  FROM (
    SELECT
      r.post_id,
      COUNT(*)::bigint AS reaction_total
    FROM public.reactions r
    INNER JOIN public.questions q ON q.id = r.post_id
    WHERE q.is_published = true
      AND q.visibility = 'public'
      AND r.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC')
    GROUP BY r.post_id
  ) sub
  ORDER BY sub.reaction_total DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 3), 1), 50);
$$;

COMMENT ON FUNCTION public.get_leaderboard_public_posts IS
  'Returns public published post ids ordered by reactions received in the current UTC calendar month.';

NOTIFY pgrst, 'reload schema';
