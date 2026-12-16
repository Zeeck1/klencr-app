-- User reports on advices stored in Supabase.

DROP TABLE IF EXISTS public.comment_reports CASCADE;

CREATE TABLE IF NOT EXISTS public.advice_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  advice_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, advice_id)
);

CREATE INDEX IF NOT EXISTS idx_advice_reports_advice
  ON public.advice_reports(advice_id);

CREATE INDEX IF NOT EXISTS idx_advice_reports_created
  ON public.advice_reports(created_at DESC);

ALTER TABLE public.advice_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can create advice reports" ON public.advice_reports;
CREATE POLICY "Users can create advice reports"
  ON public.advice_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "Users can view own advice reports" ON public.advice_reports;
CREATE POLICY "Users can view own advice reports"
  ON public.advice_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid());

NOTIFY pgrst, 'reload schema';
