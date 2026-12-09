-- ============================================
-- 010: Per-user "delete chat" — hide all messages before cleared_at for that viewer only
-- ============================================

CREATE TABLE public.user_conversation_clears (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conversation_id)
);

CREATE INDEX idx_user_conversation_clears_user ON public.user_conversation_clears(user_id);

ALTER TABLE public.user_conversation_clears ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own conversation clears"
  ON public.user_conversation_clears FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can upsert own conversation clears"
  ON public.user_conversation_clears FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own conversation clears"
  ON public.user_conversation_clears FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can remove own conversation clears"
  ON public.user_conversation_clears FOR DELETE TO authenticated
  USING (user_id = auth.uid());

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.user_conversation_clears;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Only mark as read messages that are still "visible" after a clear
CREATE OR REPLACE FUNCTION public.mark_messages_read(p_conversation_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cleared TIMESTAMPTZ;
BEGIN
  SELECT uc.cleared_at INTO v_cleared
  FROM public.user_conversation_clears uc
  WHERE uc.user_id = auth.uid()
    AND uc.conversation_id = p_conversation_id;

  UPDATE public.messages m
  SET read_at = now()
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_id != auth.uid()
    AND m.read_at IS NULL
    AND (v_cleared IS NULL OR m.created_at > v_cleared);
END;
$$;

-- Unread badge: exclude messages before this user's clear for that thread
CREATE OR REPLACE FUNCTION public.get_unread_chat_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(COUNT(*), 0)::INTEGER
  FROM public.messages m
  INNER JOIN public.conversations c ON c.id = m.conversation_id
  WHERE (c.user1_id = p_user_id OR c.user2_id = p_user_id)
    AND m.sender_id != p_user_id
    AND m.read_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_chat_mutes mute
      WHERE mute.user_id = p_user_id
        AND mute.peer_id = m.sender_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_conversation_clears uc
      WHERE uc.user_id = p_user_id
        AND uc.conversation_id = m.conversation_id
        AND m.created_at <= uc.cleared_at
    );
$$;
