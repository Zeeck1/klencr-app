-- Fix replies: in INSERT WITH CHECK, unqualified column names inside EXISTS matched the
-- inner alias `parent` first (wrong). Qualify INSERT-row columns using the policy table name.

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
