-- Privacy: hide Followers / Following lists and counts from other users when enabled.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS follow_lists_hidden BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.users.follow_lists_hidden IS
  'When true, others see follower/following totals but not the member lists (who those users are).';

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

CREATE OR REPLACE FUNCTION public.get_followers_for_profile(p_profile_id uuid)
RETURNS TABLE (
  id uuid,
  display_name text,
  avatar_url text,
  is_premium boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_profile_id
      AND COALESCE(u.follow_lists_hidden, false)
      AND p_profile_id IS DISTINCT FROM auth.uid()
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT u.id, u.display_name, u.avatar_url, u.is_premium
  FROM public.follows f
  INNER JOIN public.users u ON u.id = f.follower_id
  WHERE f.following_id = p_profile_id
  ORDER BY u.display_name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_following_for_profile(p_profile_id uuid)
RETURNS TABLE (
  id uuid,
  display_name text,
  avatar_url text,
  is_premium boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_profile_id
      AND COALESCE(u.follow_lists_hidden, false)
      AND p_profile_id IS DISTINCT FROM auth.uid()
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT u.id, u.display_name, u.avatar_url, u.is_premium
  FROM public.follows f
  INNER JOIN public.users u ON u.id = f.following_id
  WHERE f.follower_id = p_profile_id
  ORDER BY u.display_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_follow_counts_for_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_followers_for_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_following_for_profile(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_follow_counts_for_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_followers_for_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_following_for_profile(uuid) TO authenticated;

-- Follow rows are only readable if you are part of the relationship; list/count access for others goes through RPCs above.
DROP POLICY IF EXISTS "Anyone can read follows" ON public.follows;

CREATE POLICY "Users can read own follow relationships"
  ON public.follows FOR SELECT
  TO authenticated
  USING (follower_id = auth.uid() OR following_id = auth.uid());
