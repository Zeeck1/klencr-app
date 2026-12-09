-- Insert questions via SQL function so image_url works even when PostgREST's
-- schema cache is stale ("Could not find the 'image_url' column ... in the schema cache").

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS image_url TEXT;

CREATE OR REPLACE FUNCTION public.create_question_for_ai(
  p_user_id uuid,
  p_question_text text,
  p_image_url text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
BEGIN
  INSERT INTO public.questions (user_id, question_text, image_url)
  VALUES (p_user_id, p_question_text, p_image_url)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_question_for_ai(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_question_for_ai(uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
