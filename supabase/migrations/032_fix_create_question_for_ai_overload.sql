-- 032: Remove duplicate create_question_for_ai overloads (integer vs real on p_video_duration_sec).

DROP FUNCTION IF EXISTS public.create_question_for_ai(uuid, text, text);
DROP FUNCTION IF EXISTS public.create_question_for_ai(uuid, text, text, text, text, real);
DROP FUNCTION IF EXISTS public.create_question_for_ai(uuid, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.create_question_for_ai(uuid, text, text, text, text, double precision);

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS video_thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS video_duration_sec REAL;

CREATE OR REPLACE FUNCTION public.create_question_for_ai(
  p_user_id uuid,
  p_question_text text,
  p_image_url text DEFAULT NULL,
  p_video_url text DEFAULT NULL,
  p_video_thumbnail_url text DEFAULT NULL,
  p_video_duration_sec real DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
BEGIN
  INSERT INTO public.questions (
    user_id,
    question_text,
    image_url,
    video_url,
    video_thumbnail_url,
    video_duration_sec
  )
  VALUES (
    p_user_id,
    p_question_text,
    p_image_url,
    p_video_url,
    p_video_thumbnail_url,
    p_video_duration_sec
  )
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_question_for_ai(uuid, text, text, text, text, real) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_question_for_ai(uuid, text, text, text, text, real) TO service_role;

NOTIFY pgrst, 'reload schema';
