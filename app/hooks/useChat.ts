import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  getMessages,
  sendMessage as sendMessageApi,
  markMessagesAsRead,
  displayMessageText,
  type MessageRow,
} from '../lib/chatService';

export interface UseChatOptions {
  /** Hide their messages, skip read receipts, ignore their realtime inserts (mute). */
  suppressIncomingFromPeer?: boolean;
  peerId?: string;
}

interface UseChatReturn {
  messages: MessageRow[];
  loading: boolean;
  sending: boolean;
  error: string | null;
  send: (text: string, replyToMessageId?: string | null) => Promise<void>;
  loadMore: () => Promise<void>;
  hasMore: boolean;
}

const PAGE_SIZE = 50;

export function useChat(
  conversationId: string | null,
  currentUserId: string,
  options: UseChatOptions = {},
): UseChatReturn {
  const { suppressIncomingFromPeer = false, peerId } = options;
  const hideFromPeer = !!(suppressIncomingFromPeer && peerId);

  const filterPeerIncoming = useCallback(
    (rows: MessageRow[]) =>
      hideFromPeer && peerId ? rows.filter((m) => m.sender_id !== peerId) : rows,
    [hideFromPeer, peerId],
  );

  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const optimisticIds = useRef(new Set<string>());
  const clearedAtRef = useRef<string | null>(null);

  const normalizeMessages = useCallback(
    (rows: MessageRow[]) =>
      filterPeerIncoming(rows).map((m) => ({
        ...m,
        text: displayMessageText(m.text),
      })),
    [filterPeerIncoming],
  );

  // --- Initial fetch + mark as read ---
  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setLoading(false);
      clearedAtRef.current = null;
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    clearedAtRef.current = null;

    (async () => {
      try {
        let cleared: string | null = null;
        if (currentUserId) {
          const { data: clearRow } = await supabase
            .from('user_conversation_clears')
            .select('cleared_at')
            .eq('user_id', currentUserId)
            .eq('conversation_id', conversationId)
            .maybeSingle();
          cleared = (clearRow as { cleared_at?: string } | null)?.cleared_at ?? null;
        }
        if (cancelled) return;
        clearedAtRef.current = cleared;

        const rows = await getMessages(
          conversationId,
          PAGE_SIZE,
          undefined,
          currentUserId || undefined,
          cleared,
        );
        if (cancelled) return;
        setMessages(normalizeMessages(rows));
        setHasMore(rows.length >= PAGE_SIZE);

        if (!hideFromPeer) {
          markMessagesAsRead(conversationId);
        }
      } catch (err: any) {
        if (cancelled) return;
        setError(err.message ?? 'Failed to load messages');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [conversationId, currentUserId, hideFromPeer, normalizeMessages]);

  // --- Realtime subscription ---
  useEffect(() => {
    if (!conversationId) return;

    const channel = supabase
      .channel(`chat:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const newMsg = payload.new as MessageRow;

          const cut = clearedAtRef.current;
          if (
            cut &&
            new Date(newMsg.created_at).getTime() <= new Date(cut).getTime()
          ) {
            return;
          }

          if (hideFromPeer && peerId && newMsg.sender_id === peerId) {
            return;
          }

          if (optimisticIds.current.has(newMsg.id)) {
            optimisticIds.current.delete(newMsg.id);
            return;
          }

          const normalized = {
            ...newMsg,
            text: displayMessageText(newMsg.text),
          };

          setMessages((prev) => {
            if (prev.some((m) => m.id === normalized.id)) return prev;
            return [...prev, normalized];
          });

          if (newMsg.sender_id !== currentUserId && !hideFromPeer) {
            markMessagesAsRead(conversationId);
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const updated = payload.new as MessageRow;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, read_at: updated.read_at } : m)),
          );
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, currentUserId, hideFromPeer, peerId]);

  const send = useCallback(
    async (text: string, replyToMessageId?: string | null) => {
      const trimmed = text.trim();
      if (!trimmed || !conversationId) return;

      setSending(true);
      setError(null);

      const optimisticId = `optimistic-${Date.now()}`;
      const optimistic: MessageRow = {
        id: optimisticId,
        conversation_id: conversationId,
        sender_id: currentUserId,
        text: trimmed,
        created_at: new Date().toISOString(),
        read_at: null,
        reply_to_message_id: replyToMessageId ?? null,
      };
      setMessages((prev) => [...prev, optimistic]);

      try {
        const real = await sendMessageApi(conversationId, currentUserId, trimmed, replyToMessageId);
        optimisticIds.current.add(real.id);

        setMessages((prev) => {
          const withoutOptimistic = prev.filter((m) => m.id !== optimisticId);
          const normalized = { ...real, text: displayMessageText(real.text) };
          return withoutOptimistic.some((m) => m.id === normalized.id)
            ? withoutOptimistic
            : [...withoutOptimistic, normalized];
        });
      } catch (err: any) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        let msg = err?.message ?? 'Failed to send';
        if (typeof msg === 'string' && msg.toLowerCase().includes('row-level security')) {
          msg = 'You can’t send messages in this conversation.';
        }
        setError(msg);
      } finally {
        setSending(false);
      }
    },
    [conversationId, currentUserId],
  );

  const loadMore = useCallback(async () => {
    if (!conversationId || !hasMore || loading) return;

    const oldest = messages[0];
    if (!oldest) return;

    try {
      const older = await getMessages(
        conversationId,
        PAGE_SIZE,
        oldest.created_at,
        currentUserId || undefined,
        clearedAtRef.current,
      );
      setHasMore(older.length >= PAGE_SIZE);
      setMessages((prev) => [...normalizeMessages(older), ...prev]);
    } catch (err: any) {
      setError(err.message ?? 'Failed to load older messages');
    }
  }, [conversationId, hasMore, loading, messages, normalizeMessages, currentUserId]);

  return { messages, loading, sending, error, send, loadMore, hasMore };
}
