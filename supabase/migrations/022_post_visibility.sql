-- Post audience: public (everyone), followers (only users who follow the author), private (only author).
-- RLS enforces who can read questions, answers, comments, and reactions.

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public'
  CONSTRAINT questions_visibility_check CHECK (visibility IN ('public', 'followers', 'private'));

COMMENT ON COLUMN public.questions.visibility IS
  'public = anyone; followers = only users following the author; private = only the author.';

-- Helper: can the current user read this post (including drafts for owner)?
CREATE OR REPLACE FUNCTION public.user_can_view_question(p_question_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.questions q
    WHERE q.id = p_question_id
    AND (
      q.user_id = v_user
      OR (
        q.is_published
        AND (
          q.visibility = 'public'
          OR (
            q.visibility = 'followers'
            AND EXISTS (
              SELECT 1 FROM public.follows f
              WHERE f.follower_id = v_user
              AND f.following_id = q.user_id
            )
          )
        )
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.user_can_view_question(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_can_view_question(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_can_view_question(uuid) TO service_role;

-- === QUESTIONS: replace SELECT policy ===
DROP POLICY IF EXISTS "Anyone can read published questions" ON public.questions;

CREATE POLICY "Read questions with visibility and drafts for owner"
  ON public.questions FOR SELECT
  TO authenticated
  USING (public.user_can_view_question(id));

-- === AI_ANSWERS ===
DROP POLICY IF EXISTS "Anyone can read answers for published questions" ON public.ai_answers;

CREATE POLICY "Read answers when question is viewable"
  ON public.ai_answers FOR SELECT
  TO authenticated
  USING (public.user_can_view_question(question_id));

-- === REACTIONS ===
DROP POLICY IF EXISTS "Anyone can read reactions" ON public.reactions;

CREATE POLICY "Read reactions for viewable posts"
  ON public.reactions FOR SELECT
  TO authenticated
  USING (public.user_can_view_question(post_id));

DROP POLICY IF EXISTS "Users can insert own reactions" ON public.reactions;

CREATE POLICY "Insert own reaction on viewable post"
  ON public.reactions FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.user_can_view_question(post_id)
  );

-- === COMMENTS ===
DROP POLICY IF EXISTS "Anyone can read comments" ON public.comments;

CREATE POLICY "Read comments for viewable posts"
  ON public.comments FOR SELECT
  TO authenticated
  USING (public.user_can_view_question(post_id));

DROP POLICY IF EXISTS "Users can insert own comments" ON public.comments;

CREATE POLICY "Insert own comment on viewable post"
  ON public.comments FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.user_can_view_question(post_id)
  );

NOTIFY pgrst, 'reload schema';
