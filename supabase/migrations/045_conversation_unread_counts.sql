-- Per-conversation unread incoming message counts for the Messages list.

CREATE OR REPLACE FUNCTION public.get_conversation_unread_counts(p_user_id UUID)
RETURNS TABLE(conversation_id UUID, unread_count INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    m.conversation_id,
    COUNT(*)::INTEGER AS unread_count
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
    )
  GROUP BY m.conversation_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_conversation_unread_counts(UUID) TO authenticated;
