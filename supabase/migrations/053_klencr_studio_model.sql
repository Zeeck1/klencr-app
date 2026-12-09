-- AI Studio uses the klencr assistant as a first-class model id.

ALTER TABLE public.ai_answers
  DROP CONSTRAINT IF EXISTS ai_answers_model_name_check;

ALTER TABLE public.ai_answers
  ADD CONSTRAINT ai_answers_model_name_check
  CHECK (model_name IN ('claude', 'chatgpt', 'gemini', 'grok', 'klencr'));

ALTER TABLE public.ai_studio_response_feedback
  DROP CONSTRAINT IF EXISTS ai_studio_response_feedback_model_name_check;

ALTER TABLE public.ai_studio_response_feedback
  ADD CONSTRAINT ai_studio_response_feedback_model_name_check
  CHECK (model_name IN ('claude', 'chatgpt', 'gemini', 'grok', 'klencr'));
