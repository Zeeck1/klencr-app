-- Threaded thoughts: optional parent comment on the same post

ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_comments_parent_id ON public.comments(parent_id) WHERE parent_id IS NOT NULL;

COMMENT ON COLUMN public.comments.parent_id IS 'Direct parent thought; null = top-level. Replies must share post_id with parent.';

-- Tighten insert: parent (if set) must belong to same post as this row
DROP POLICY IF EXISTS "Insert own comment on viewable post" ON public.comments;

CREATE POLICY "Insert own comment on viewable post"
  ON public.comments FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.user_can_view_question(post_id)
    AND (
      parent_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.comments AS pc
        WHERE pc.id = comments.parent_id
          AND pc.post_id = comments.post_id
      )
    )
  );

NOTIFY pgrst, 'reload schema';
