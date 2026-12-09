-- ============================================
-- 008: Per-user preference to block incoming DMs
-- ============================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS incoming_messages_disabled BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.users.incoming_messages_disabled IS
  'When true, other users cannot create a new conversation with this user or send them new messages (RLS + RPC).';

-- Replace 2-arg RPC with 1-arg version that uses auth.uid() as the requester
DROP FUNCTION IF EXISTS public.get_or_create_conversation(uuid, uuid);

CREATE OR REPLACE FUNCTION public.get_or_create_conversation(p_peer_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me UUID := auth.uid();
  v_u1 UUID;
  v_u2 UUID;
  v_id UUID;
  v_blocked BOOLEAN;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF v_me = p_peer_id THEN
    RAISE EXCEPTION 'Invalid peer';
  END IF;

  SELECT COALESCE(incoming_messages_disabled, false) INTO v_blocked
  FROM public.users
  WHERE id = p_peer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  IF v_blocked THEN
    RAISE EXCEPTION 'This user is not accepting messages' USING ERRCODE = 'P0001';
  END IF;

  IF v_me < p_peer_id THEN
    v_u1 := v_me;
    v_u2 := p_peer_id;
  ELSE
    v_u1 := p_peer_id;
    v_u2 := v_me;
  END IF;

  SELECT id INTO v_id FROM public.conversations
  WHERE user1_id = v_u1 AND user2_id = v_u2;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.conversations (user1_id, user2_id)
  VALUES (v_u1, v_u2)
  ON CONFLICT (user1_id, user2_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.conversations
    WHERE user1_id = v_u1 AND user2_id = v_u2;
  END IF;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_or_create_conversation(UUID) TO authenticated;

-- Block inserts when the recipient (peer) has disabled incoming messages
DROP POLICY IF EXISTS "Users can send messages in own conversations" ON public.messages;

CREATE POLICY "Users can send messages in own conversations"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.conversations c
      INNER JOIN public.users u ON u.id = (
        CASE
          WHEN c.user1_id = auth.uid() THEN c.user2_id
          ELSE c.user1_id
        END
      )
      WHERE c.id = conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
      AND COALESCE(u.incoming_messages_disabled, false) = true
    )
  );
