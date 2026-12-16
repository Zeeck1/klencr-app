-- Pro users can @mention an AI model in Advices so the AI replies on their behalf.

CREATE TABLE IF NOT EXISTS public.advice_ai_mentions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  model_name TEXT NOT NULL CHECK (model_name IN ('claude', 'chatgpt', 'gemini', 'grok')),
  prompt_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id)
);

CREATE INDEX IF NOT EXISTS idx_advice_ai_mentions_comment_id
  ON public.advice_ai_mentions(comment_id);

CREATE INDEX IF NOT EXISTS idx_advice_ai_mentions_post_id
  ON public.advice_ai_mentions(post_id);

CREATE INDEX IF NOT EXISTS idx_advice_ai_mentions_user_id
  ON public.advice_ai_mentions(user_id);

COMMENT ON TABLE public.advice_ai_mentions IS
  'Tracks Pro user @mentions of AI models in Advices where the AI replies on the user behalf.';

ALTER TABLE public.advice_ai_mentions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read advice AI mentions on viewable posts" ON public.advice_ai_mentions;
CREATE POLICY "Read advice AI mentions on viewable posts"
  ON public.advice_ai_mentions FOR SELECT
  TO authenticated
  USING (public.user_can_view_question(post_id));

DROP POLICY IF EXISTS "Pro users can insert own advice AI mentions" ON public.advice_ai_mentions;
CREATE POLICY "Pro users can insert own advice AI mentions"
  ON public.advice_ai_mentions FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.user_can_view_question(post_id)
    AND EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid()
        AND COALESCE(u.is_premium, false) = true
    )
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.advice_ai_mentions;

NOTIFY pgrst, 'reload schema';
