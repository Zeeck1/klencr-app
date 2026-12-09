-- 057: User profile reports (moderation queue) and profile share logs.

CREATE TABLE IF NOT EXISTS public.user_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reported_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (reporter_id <> reported_user_id),
  UNIQUE (reporter_id, reported_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_reports_reported_user ON public.user_reports(reported_user_id);
CREATE INDEX IF NOT EXISTS idx_user_reports_created ON public.user_reports(created_at DESC);

ALTER TABLE public.user_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can create user reports" ON public.user_reports;
CREATE POLICY "Users can create user reports"
  ON public.user_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid() AND reported_user_id <> auth.uid());

DROP POLICY IF EXISTS "Users can view own user reports" ON public.user_reports;
CREATE POLICY "Users can view own user reports"
  ON public.user_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.profile_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sharer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  shared_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'share_sheet' CHECK (channel IN ('share_sheet', 'copy_link')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profile_shares_shared_user ON public.profile_shares(shared_user_id);
CREATE INDEX IF NOT EXISTS idx_profile_shares_created ON public.profile_shares(created_at DESC);

ALTER TABLE public.profile_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can log own profile shares" ON public.profile_shares;
CREATE POLICY "Users can log own profile shares"
  ON public.profile_shares FOR INSERT TO authenticated
  WITH CHECK (sharer_id = auth.uid());

DROP POLICY IF EXISTS "Users can view own profile shares" ON public.profile_shares;
CREATE POLICY "Users can view own profile shares"
  ON public.profile_shares FOR SELECT TO authenticated
  USING (sharer_id = auth.uid());
