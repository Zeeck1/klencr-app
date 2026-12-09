-- Follower/following counts stay public; only the member lists stay private when follow_lists_hidden is on.

COMMENT ON COLUMN public.users.follow_lists_hidden IS
  'When true, others still see follower/following totals on your profile, but not who those people are (lists are empty via RPC).';

CREATE OR REPLACE FUNCTION public.get_follow_counts_for_profile(p_user_id uuid)
RETURNS TABLE (follower_count bigint, following_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN QUERY SELECT 0::bigint, 0::bigint;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    (SELECT COUNT(*)::bigint FROM public.follows f WHERE f.following_id = p_user_id),
    (SELECT COUNT(*)::bigint FROM public.follows f WHERE f.follower_id = p_user_id);
END;
$$;
