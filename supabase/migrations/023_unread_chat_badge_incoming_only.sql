-- Chat tab badge: only conversations where someone else sent a message you have not read.
-- - Incoming only (excludes your own sent messages: sender_id != viewer).
-- - Excludes peer relationships where either side blocked the other.
-- - Respects mutes and per-user "clear history" (existing rules).
-- - One unit per thread: COUNT(DISTINCT conversation_id), not total message count.

CREATE OR REPLACE FUNCTION public.get_unread_chat_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(COUNT(DISTINCT m.conversation_id), 0)::INTEGER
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
$$;
