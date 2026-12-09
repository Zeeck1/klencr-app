-- Fix chat tab badge: must ignore unread in threads where a block exists (either direction).
-- Also require p_user_id = auth.uid() so the RPC can’t count another user’s rows.
-- user_blocks: enable realtime so clients can re-fetch the badge when block/mute state changes
-- (no new message is inserted when only a block is added).

CREATE OR REPLACE FUNCTION public.get_unread_chat_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INTEGER;
BEGIN
  -- Only the signed-in user can request their own count (and auth context must be present).
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(COUNT(DISTINCT m.conversation_id), 0)::INTEGER
  INTO n
  FROM public.messages m
  INNER JOIN public.conversations c ON c.id = m.conversation_id
  WHERE (c.user1_id = p_user_id OR c.user2_id = p_user_id)
    AND m.sender_id != p_user_id
    AND m.read_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_blocks b
      WHERE (b.blocker_id = p_user_id AND b.blocked_id = m.sender_id)
         OR (b.blocker_id = m.sender_id AND b.blocked_id = p_user_id)
    )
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

  RETURN n;
END;
$$;

-- Ensure authenticated app users can run the RPC (idempotent)
GRANT EXECUTE ON FUNCTION public.get_unread_chat_count(UUID) TO authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.user_blocks;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
