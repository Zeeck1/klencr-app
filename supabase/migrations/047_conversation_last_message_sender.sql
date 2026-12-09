-- Track who sent the latest message so Messages > Recent can show "You: ...".

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS last_message_sender_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_last_sender
  ON public.conversations(last_message_sender_id);

COMMENT ON COLUMN public.conversations.last_message_sender_id IS
  'Sender of the message represented by last_message_text / last_message_at.';

CREATE OR REPLACE FUNCTION public.update_conversation_preview_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_preview TEXT;
BEGIN
  v_preview := left(NEW.text, 300);

  UPDATE public.conversations
  SET
    last_message_text = v_preview,
    last_message_sender_id = NEW.sender_id,
    last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id
    AND (
      last_message_at IS NULL
      OR last_message_at <= NEW.created_at
    );

  RETURN NEW;
END;
$$;

UPDATE public.conversations c
SET
  last_message_text = left(m.text, 300),
  last_message_sender_id = m.sender_id,
  last_message_at = m.created_at
FROM (
  SELECT DISTINCT ON (conversation_id)
    conversation_id,
    sender_id,
    text,
    created_at
  FROM public.messages
  ORDER BY conversation_id, created_at DESC
) m
WHERE c.id = m.conversation_id
  AND (
    c.last_message_at IS NULL
    OR c.last_message_at <= m.created_at
    OR c.last_message_sender_id IS NULL
  );
