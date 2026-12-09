-- Profile bio + interest/role tags, plus a dedicated storage bucket for avatar images.
-- Users can set a short bio and up to 3 tags (e.g. Singer, IT Technician, Composer).

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS bio  TEXT NULL,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMENT ON COLUMN public.users.bio  IS 'Short profile bio (max ~200 chars).';
COMMENT ON COLUMN public.users.tags IS 'Up to 3 short profile tags (e.g. Singer, IT Technician).';

-- Enforce length/count constraints at the DB layer.
ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_bio_length_chk;
ALTER TABLE public.users
  ADD CONSTRAINT users_bio_length_chk
  CHECK (bio IS NULL OR char_length(bio) <= 300);

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_tags_length_chk;
ALTER TABLE public.users
  ADD CONSTRAINT users_tags_length_chk
  CHECK (
    array_length(tags, 1) IS NULL
    OR (array_length(tags, 1) <= 3 AND array_length(tags, 1) >= 1)
  );

-- -----------------------------------------------------------------------------
-- Storage bucket for user avatar images (app uploads via `uploadUserAvatarImage`).
-- If the INSERT below fails on your project, create the bucket manually:
--   Dashboard -> Storage -> New bucket
--     id/name: avatars, public, ~5MB limit, MIME jpeg/png/webp
-- then run only the policy statements below.
-- -----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "avatars_select_public" ON storage.objects;
CREATE POLICY "avatars_select_public"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
CREATE POLICY "avatars_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
CREATE POLICY "avatars_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND split_part(name, '/', 1) = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;
CREATE POLICY "avatars_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

NOTIFY pgrst, 'reload schema';
