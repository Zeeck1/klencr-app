-- ============================================================
-- Migration 002: Image upload support for questions
-- ============================================================

-- 1. Add image_url column to questions
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS image_url TEXT;

-- 2. Storage bucket and RLS policies are created manually via Supabase dashboard.
--    See README for instructions:
--    Dashboard → Storage → New bucket → "question-images" (public, 10MB limit)
--    Dashboard → SQL Editor → run the three CREATE POLICY statements for storage.objects
