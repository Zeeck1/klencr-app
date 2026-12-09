-- Per-user thumbs up/down on AI Studio responses (keyed by studio question + model).

CREATE TABLE public.ai_studio_response_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  model_name TEXT NOT NULL CHECK (model_name IN ('claude', 'chatgpt', 'gemini', 'grok')),
  feedback TEXT NOT NULL CHECK (feedback IN ('up', 'down')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_id, model_name)
);

CREATE INDEX idx_ai_studio_response_feedback_user
  ON public.ai_studio_response_feedback (user_id, updated_at DESC);

ALTER TABLE public.ai_studio_response_feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own AI Studio feedback"
  ON public.ai_studio_response_feedback FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own AI Studio feedback"
  ON public.ai_studio_response_feedback FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own AI Studio feedback"
  ON public.ai_studio_response_feedback FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own AI Studio feedback"
  ON public.ai_studio_response_feedback FOR DELETE
  USING (auth.uid() = user_id);
