-- Post authors can list who collected their posts (insights screen).

CREATE OR REPLACE FUNCTION public.get_post_collectors_for_owner(p_post_id uuid)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  avatar_url text,
  is_premium boolean,
  collected_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id,
    u.display_name,
    u.avatar_url,
    COALESCE(u.is_premium, false),
    sp.created_at
  FROM public.saved_posts sp
  INNER JOIN public.users u ON u.id = sp.user_id
  INNER JOIN public.questions q ON q.id = sp.post_id
  WHERE sp.post_id = p_post_id
    AND q.user_id = auth.uid()
  ORDER BY sp.created_at DESC
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.get_post_collectors_for_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_post_collectors_for_owner(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_post_collectors_for_owner(uuid) IS
  'Returns users who collected a post; only callable by the post author.';
