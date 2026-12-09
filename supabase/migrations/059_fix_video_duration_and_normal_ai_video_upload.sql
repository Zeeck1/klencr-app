-- Migration 059: Align public.questions video duration constraints (5 min / 300s)
-- and video upload trigger with app & ask-ai Edge Function rules (Normal AI Smart Feed videos).

-- 1. Update duration check constraints from legacy 60s cap to 5 minutes (300s + rounding headroom).
ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_video_duration_range,
  DROP CONSTRAINT IF EXISTS questions_video_duration_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_video_duration_range
    CHECK (video_duration_sec IS NULL OR (video_duration_sec >= 0 AND video_duration_sec <= 301)),
  ADD CONSTRAINT questions_video_duration_check
    CHECK (video_duration_ms IS NULL OR (video_duration_ms >= 0 AND video_duration_ms <= 301000));

-- 2. Allow Smart Feed Normal AI video posts for all accounts (quota-gated by ask-ai),
--    while keeping Pro-only gating for Latest AI / non-Normal video posts.
CREATE OR REPLACE FUNCTION public.questions_enforce_premium_video()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_is_premium BOOLEAN;
  v_is_smartfeed_normal BOOLEAN;
BEGIN
  IF NEW.video_url IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_smartfeed_normal :=
    COALESCE(NEW.ask_source, 'smartfeed') = 'smartfeed'
    AND COALESCE(NEW.ai_model_tier, 'normal') = 'normal';

  IF v_is_smartfeed_normal THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(is_premium, FALSE) INTO v_is_premium
  FROM public.users
  WHERE id = NEW.user_id;

  IF NOT v_is_premium THEN
    RAISE EXCEPTION 'Video posts require klencr Pro.';
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Safely round p_video_duration_sec into integer column in create_question_for_ai.
CREATE OR REPLACE FUNCTION public.create_question_for_ai(
  p_user_id uuid,
  p_question_text text,
  p_image_url text DEFAULT NULL::text,
  p_video_url text DEFAULT NULL::text,
  p_video_thumbnail_url text DEFAULT NULL::text,
  p_video_duration_sec real DEFAULT NULL::real,
  p_ask_source text DEFAULT 'smartfeed'::text,
  p_ai_model_tier text DEFAULT 'normal'::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  new_id UUID;
  v_ask_source TEXT;
  v_ai_model_tier TEXT;
  v_duration_sec INTEGER;
BEGIN
  v_ask_source := CASE
    WHEN p_ask_source IN ('smartfeed', 'chat') THEN p_ask_source
    ELSE 'smartfeed'
  END;
  v_ai_model_tier := CASE
    WHEN p_ai_model_tier IN ('normal', 'latest') THEN p_ai_model_tier
    ELSE 'normal'
  END;
  v_duration_sec := CASE
    WHEN p_video_duration_sec IS NOT NULL THEN GREATEST(0, ROUND(p_video_duration_sec)::INTEGER)
    ELSE NULL
  END;

  INSERT INTO public.questions (
    user_id,
    question_text,
    image_url,
    video_url,
    video_thumbnail_url,
    video_duration_sec,
    ask_source,
    ai_model_tier
  )
  VALUES (
    p_user_id,
    p_question_text,
    p_image_url,
    p_video_url,
    p_video_thumbnail_url,
    v_duration_sec,
    v_ask_source,
    v_ai_model_tier
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

NOTIFY pgrst, 'reload schema';
