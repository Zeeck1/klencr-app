-- Surprised! posts: flag for feed badge (S near author name)
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS is_surprised BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.questions.is_surprised IS 'User published with Surprised! mode — answers were hidden until publish';

NOTIFY pgrst, 'reload schema';
