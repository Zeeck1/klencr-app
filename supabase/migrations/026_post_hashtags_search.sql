-- Extract hashtags from post body for reliable search (with or without leading # in the search box).

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS hashtags TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

COMMENT ON COLUMN public.questions.hashtags IS
  'Lowercase tokens from #hashtag in question_text (alphanumeric + underscore), max 30; maintained by trigger.';

CREATE OR REPLACE FUNCTION public.set_question_hashtags_from_text()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.hashtags := COALESCE(
    (
      SELECT array_agg(z.tag ORDER BY z.tag)
      FROM (
        SELECT DISTINCT u.tag
        FROM (
          SELECT lower((rm)[1]) AS tag
          FROM regexp_matches(
            COALESCE(NEW.question_text, ''),
            '#([A-Za-z0-9_]{1,50})',
            'g'
          ) AS rm
        ) u
        WHERE u.tag IS NOT NULL AND u.tag <> ''
        ORDER BY u.tag
        LIMIT 30
      ) z
    ),
    ARRAY[]::TEXT[]
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS questions_set_hashtags ON public.questions;
CREATE TRIGGER questions_set_hashtags
  BEFORE INSERT OR UPDATE OF question_text
  ON public.questions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_question_hashtags_from_text();

-- Backfill existing rows
UPDATE public.questions
SET question_text = question_text
WHERE true;

CREATE OR REPLACE FUNCTION public.search_published_post_ids(
  p_query TEXT,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (id UUID)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_q TEXT := trim(BOTH FROM COALESCE(p_query, ''));
  v_tag TEXT := nullif(lower(regexp_replace(v_q, '^#+', '')), '');
BEGIN
  IF length(v_q) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT q.id
  FROM public.questions q
  WHERE q.is_published = true
    AND (
      q.question_text ILIKE '%' || v_q || '%'
      OR (
        v_tag IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM unnest(q.hashtags) AS h(tag)
          WHERE h.tag ILIKE '%' || v_tag || '%'
        )
      )
    )
  ORDER BY q.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_published_post_ids(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_published_post_ids(TEXT, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
