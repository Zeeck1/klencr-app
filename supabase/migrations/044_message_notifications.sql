-- Live message notifications: insert a row when someone receives a DM.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_notifications_conversation_id
  ON public.notifications(conversation_id);

COMMENT ON COLUMN public.notifications.conversation_id IS
  'DM thread for message notifications. Nullable for non-chat notifications.';

CREATE OR REPLACE FUNCTION public.notify_recipient_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv public.conversations%ROWTYPE;
  v_recipient_id UUID;
  v_sender_name TEXT;
  v_preview TEXT;
BEGIN
  SELECT * INTO v_conv FROM public.conversations WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.sender_id = v_conv.user1_id THEN
    v_recipient_id := v_conv.user2_id;
  ELSE
    v_recipient_id := v_conv.user1_id;
  END IF;

  IF v_recipient_id IS NULL OR v_recipient_id = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = v_recipient_id AND b.blocked_id = NEW.sender_id)
       OR (b.blocker_id = NEW.sender_id AND b.blocked_id = v_recipient_id)
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_chat_mutes m
    WHERE m.user_id = v_recipient_id AND m.peer_id = NEW.sender_id
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_conversation_clears c
    WHERE c.user_id = v_recipient_id
      AND c.conversation_id = NEW.conversation_id
      AND NEW.created_at <= c.cleared_at
  ) THEN
    RETURN NEW;
  END IF;

  SELECT display_name INTO v_sender_name
  FROM public.users WHERE id = NEW.sender_id;

  v_preview := left(regexp_replace(trim(NEW.text), E'[\\n\\r]+', ' ', 'g'), 80);
  IF v_preview = '' OR v_preview LIKE 'e2e:%' THEN
    v_preview := 'Sent you a message';
  END IF;

  INSERT INTO public.notifications (user_id, type, message, actor_id, conversation_id)
  VALUES (
    v_recipient_id,
    'message',
    coalesce(nullif(trim(v_sender_name), ''), 'Someone') || ': ' || v_preview,
    NEW.sender_id,
    NEW.conversation_id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_message_notify_recipient ON public.messages;
CREATE TRIGGER on_message_notify_recipient
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_recipient_on_message();
