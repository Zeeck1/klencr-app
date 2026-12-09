-- ============================================
-- 009: Per-user block (bidirectional messaging ban) and mute (hide + unread)
-- ============================================

CREATE TABLE public.user_blocks (
  blocker_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id != blocked_id)
);

CREATE TABLE public.user_chat_mutes (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  peer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, peer_id),
  CHECK (user_id != peer_id)
);

CREATE INDEX idx_user_blocks_blocked ON public.user_blocks(blocked_id);
CREATE INDEX idx_user_chat_mutes_peer ON public.user_chat_mutes(peer_id);

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_chat_mutes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own blocks"
  ON public.user_blocks FOR SELECT TO authenticated
  USING (blocker_id = auth.uid() OR blocked_id = auth.uid());

CREATE POLICY "Users can create blocks"
  ON public.user_blocks FOR INSERT TO authenticated
  WITH CHECK (blocker_id = auth.uid());

CREATE POLICY "Users can remove own blocks"
  ON public.user_blocks FOR DELETE TO authenticated
  USING (blocker_id = auth.uid());

CREATE POLICY "Users can view own mutes"
  ON public.user_chat_mutes FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can mute peers"
  ON public.user_chat_mutes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can unmute"
  ON public.user_chat_mutes FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- get_or_create_conversation: reject if either user has blocked the other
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

  IF EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = v_me AND b.blocked_id = p_peer_id)
       OR (b.blocker_id = p_peer_id AND b.blocked_id = v_me)
  ) THEN
    RAISE EXCEPTION 'You can’t message this user' USING ERRCODE = 'P0001';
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

-- Sending: peer must not have disabled incoming; no block in either direction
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
    AND NOT EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = auth.uid() AND b.blocked_id = (
          CASE WHEN c.user1_id = auth.uid() THEN c.user2_id ELSE c.user1_id END
        ))
        OR (b.blocker_id = (
          CASE WHEN c.user1_id = auth.uid() THEN c.user2_id ELSE c.user1_id END
        ) AND b.blocked_id = auth.uid())
      )
    )
  );

-- Unread badge: ignore messages from users you have muted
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
    );
$$;
