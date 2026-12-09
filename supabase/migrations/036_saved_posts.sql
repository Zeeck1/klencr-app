-- Saved posts (bookmarks) + profile privacy for the Saved tab.

CREATE TABLE IF NOT EXISTS public.saved_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_posts_user_created
  ON public.saved_posts(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_posts_post
  ON public.saved_posts(post_id);

COMMENT ON TABLE public.saved_posts IS
  'User bookmarks for published posts; shown on profile Saved tab when allowed.';

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS saved_posts_hidden BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.users.saved_posts_hidden IS
  'When true, only the owner can see the Saved tab and saved posts on their profile.';

ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own saved posts"
  ON public.saved_posts FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Read others public saved posts"
  ON public.saved_posts FOR SELECT
  TO authenticated
  USING (
    user_id IS DISTINCT FROM auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = saved_posts.user_id
        AND NOT COALESCE(u.saved_posts_hidden, false)
    )
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.saved_posts;
