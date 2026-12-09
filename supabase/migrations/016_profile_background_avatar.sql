-- Cover / banner image URL for profile header (uploaded by user).

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS background_avatar_url TEXT NULL;

COMMENT ON COLUMN public.users.background_avatar_url IS
  'Public URL of profile header background image (Supabase Storage: profile-backgrounds bucket).';

-- Storage bucket for cover images (app uploads via `uploadProfileBackgroundImage` → this bucket).
-- If INSERT below fails on your project, create bucket manually: Dashboard → Storage → New bucket
--   id/name: profile-backgrounds, public, ~5MB limit, MIME jpeg/png/webp — then run the policies only.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-backgrounds',
  'profile-backgrounds',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "profile_backgrounds_select_public" ON storage.objects;
CREATE POLICY "profile_backgrounds_select_public"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'profile-backgrounds');

DROP POLICY IF EXISTS "profile_backgrounds_insert_own" ON storage.objects;
CREATE POLICY "profile_backgrounds_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'profile-backgrounds'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "profile_backgrounds_update_own" ON storage.objects;
CREATE POLICY "profile_backgrounds_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'profile-backgrounds'
    AND split_part(name, '/', 1) = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'profile-backgrounds'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "profile_backgrounds_delete_own" ON storage.objects;
CREATE POLICY "profile_backgrounds_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'profile-backgrounds'
    AND split_part(name, '/', 1) = auth.uid()::text
  );
