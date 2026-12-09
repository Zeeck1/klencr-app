-- 031: Storage buckets for Pro video posts (fixes "Bucket not found" on upload).

-- Full video files (mp4 / mov) — paths: `{user_id}/{timestamp}.mp4`
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-videos',
  'question-videos',
  true,
  26214400,
  ARRAY['video/mp4', 'video/quicktime']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "question_videos_select_public" ON storage.objects;
CREATE POLICY "question_videos_select_public"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'question-videos');

DROP POLICY IF EXISTS "question_videos_insert_own" ON storage.objects;
CREATE POLICY "question_videos_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'question-videos'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "question_videos_update_own" ON storage.objects;
CREATE POLICY "question_videos_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'question-videos'
    AND split_part(name, '/', 1) = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'question-videos'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "question_videos_delete_own" ON storage.objects;
CREATE POLICY "question_videos_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'question-videos'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

-- JPEG poster frames — paths: `{user_id}/{timestamp}-thumb.jpg`
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-video-thumbnails',
  'question-video-thumbnails',
  true,
  2097152,
  ARRAY['image/jpeg']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "question_video_thumbnails_select_public" ON storage.objects;
CREATE POLICY "question_video_thumbnails_select_public"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'question-video-thumbnails');

DROP POLICY IF EXISTS "question_video_thumbnails_insert_own" ON storage.objects;
CREATE POLICY "question_video_thumbnails_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'question-video-thumbnails'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "question_video_thumbnails_update_own" ON storage.objects;
CREATE POLICY "question_video_thumbnails_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'question-video-thumbnails'
    AND split_part(name, '/', 1) = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'question-video-thumbnails'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "question_video_thumbnails_delete_own" ON storage.objects;
CREATE POLICY "question_video_thumbnails_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'question-video-thumbnails'
    AND split_part(name, '/', 1) = auth.uid()::text
  );
