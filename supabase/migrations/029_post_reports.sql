-- 029: User reports on published posts (moderation queue / abuse handling).

CREATE TABLE public.post_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, post_id)
);

CREATE INDEX idx_post_reports_post ON public.post_reports(post_id);
CREATE INDEX idx_post_reports_created ON public.post_reports(created_at DESC);

ALTER TABLE public.post_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can create post reports"
  ON public.post_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid());

CREATE POLICY "Users can view own post reports"
  ON public.post_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid());
