-- 041: Split OpenRouter usage source into AI Studio (chat) vs Smart Feed posts (smartfeed).

ALTER TABLE public.openrouter_usage_logs
  DROP CONSTRAINT IF EXISTS openrouter_usage_logs_source_check;

ALTER TABLE public.openrouter_usage_logs
  ADD CONSTRAINT openrouter_usage_logs_source_check
  CHECK (source IN ('chat', 'smartfeed', 'moderation'));

COMMENT ON COLUMN public.openrouter_usage_logs.source IS
  'chat = AI Studio; smartfeed = Smart Feed create-post flow; moderation = vision moderation calls.';
