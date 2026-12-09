-- Keep the Messages > Recent preview live from the database side.
-- This avoids relying on the sender client to update conversations after insert.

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
    last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id
    AND (
      last_message_at IS NULL
      OR last_message_at <= NEW.created_at
    );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_message_update_conversation_preview ON public.messages;
CREATE TRIGGER on_message_update_conversation_preview
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.update_conversation_preview_on_message();
