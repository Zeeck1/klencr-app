-- Per-user reactions (funny, smart, god) on AI answers stored in Supabase.

CREATE TABLE IF NOT EXISTS public.ai_answer_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ai_answer_id UUID NOT NULL REFERENCES public.ai_answers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('funny', 'smart', 'god')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ai_answer_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_answer_reactions_answer_id
  ON public.ai_answer_reactions(ai_answer_id);

CREATE INDEX IF NOT EXISTS idx_ai_answer_reactions_user_id
  ON public.ai_answer_reactions(user_id);

COMMENT ON TABLE public.ai_answer_reactions IS
  'Per-user reactions (funny, smart, god) on AI model answers.';

ALTER TABLE public.ai_answer_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read ai answer reactions on viewable posts" ON public.ai_answer_reactions;
CREATE POLICY "Read ai answer reactions on viewable posts"
  ON public.ai_answer_reactions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.ai_answers a
      WHERE a.id = ai_answer_reactions.ai_answer_id
        AND public.user_can_view_question(a.question_id)
    )
  );

DROP POLICY IF EXISTS "Insert own ai answer reaction on viewable post" ON public.ai_answer_reactions;
CREATE POLICY "Insert own ai answer reaction on viewable post"
  ON public.ai_answer_reactions FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.ai_answers a
      WHERE a.id = ai_answer_reactions.ai_answer_id
        AND public.user_can_view_question(a.question_id)
    )
  );

DROP POLICY IF EXISTS "Update own ai answer reaction" ON public.ai_answer_reactions;
CREATE POLICY "Update own ai answer reaction"
  ON public.ai_answer_reactions FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Delete own ai answer reaction" ON public.ai_answer_reactions;
CREATE POLICY "Delete own ai answer reaction"
  ON public.ai_answer_reactions FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_answer_reactions;

NOTIFY pgrst, 'reload schema';
