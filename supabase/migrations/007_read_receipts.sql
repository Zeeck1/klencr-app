-- ============================================
-- 007: Read receipts + unread count support
-- ============================================

-- Add read_at to messages (NULL = unread by recipient)
ALTER TABLE public.messages
  ADD COLUMN read_at TIMESTAMPTZ DEFAULT NULL;

-- Index for fast unread counting
CREATE INDEX idx_messages_unread
  ON public.messages(conversation_id, sender_id, read_at)
  WHERE read_at IS NULL;

-- Allow recipients to update read_at on messages in their conversations
CREATE POLICY "Recipients can mark messages as read"
  ON public.messages FOR UPDATE
  TO authenticated
  USING (
    -- Only allow updating messages sent by the OTHER user (not your own)
    sender_id != auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
    )
  )
  WITH CHECK (
    sender_id != auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
    )
  );

-- RPC: Mark all unread messages from peer as read in one conversation
CREATE OR REPLACE FUNCTION public.mark_messages_read(p_conversation_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.messages
  SET read_at = now()
  WHERE conversation_id = p_conversation_id
    AND sender_id != auth.uid()
    AND read_at IS NULL;
END;
$$;

-- RPC: Count total unread messages across all conversations for a user
CREATE OR REPLACE FUNCTION public.get_unread_chat_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(COUNT(*), 0)::INTEGER
  FROM public.messages m
  INNER JOIN public.conversations c ON c.id = m.conversation_id
  WHERE (c.user1_id = p_user_id OR c.user2_id = p_user_id)
    AND m.sender_id != p_user_id
    AND m.read_at IS NULL;
$$;
