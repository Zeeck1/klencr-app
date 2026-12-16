-- Advice (comment) likes stored in Supabase with RLS and realtime.

CREATE TABLE IF NOT EXISTS public.comment_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_likes_comment_id
  ON public.comment_likes(comment_id);

CREATE INDEX IF NOT EXISTS idx_comment_likes_user_id
  ON public.comment_likes(user_id);

COMMENT ON TABLE public.comment_likes IS
  'Per-user likes on advices (comments).';

ALTER TABLE public.comment_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read comment likes on viewable posts" ON public.comment_likes;
CREATE POLICY "Read comment likes on viewable posts"
  ON public.comment_likes FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.comments c
      WHERE c.id = comment_likes.comment_id
        AND public.user_can_view_question(c.post_id)
    )
  );

DROP POLICY IF EXISTS "Insert own comment like on viewable post" ON public.comment_likes;
CREATE POLICY "Insert own comment like on viewable post"
  ON public.comment_likes FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.comments c
      WHERE c.id = comment_likes.comment_id
        AND public.user_can_view_question(c.post_id)
    )
  );

DROP POLICY IF EXISTS "Delete own comment like" ON public.comment_likes;
CREATE POLICY "Delete own comment like"
  ON public.comment_likes FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

ALTER PUBLICATION supabase_realtime ADD TABLE public.comment_likes;

NOTIFY pgrst, 'reload schema';
