-- If you added image_url manually or PostgREST still errors with
-- "Could not find the 'image_url' column ... in the schema cache", run this
-- in the Supabase SQL Editor (or apply via migration).

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Tell PostgREST to reload its schema cache (fixes stale API layer)
NOTIFY pgrst, 'reload schema';
