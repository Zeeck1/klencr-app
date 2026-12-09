import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  getConversations,
  getConversationById,
  getConversationUnreadCounts,
  fetchPeerProfiles,
  conversationRowToListItem,
  type ConversationRow,
  type ConversationWithPeer,
  type MessageRow,
} from '../lib/chatService';
import {
  applyConversationRow,
  applyMessageToConversations,
  mergeUnreadCounts,
} from '../lib/chatListState';
import { subscribeChatMessages } from '../lib/chatMessageEvents';
import {
  mergeAllConversationPreviewPatches,
  patchConversationPreviewFromMessage,
  subscribeConversationPreviewPatches,
} from '../lib/chatListPreviewCache';

interface UseChatListReturn {
  conversations: ConversationWithPeer[];
  filtered: ConversationWithPeer[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  refresh: () => Promise<void>;
  refreshUnreadCounts: () => Promise<void>;
  sync: () => Promise<void>;
}

function debounce(fn: () => void, ms: number, timerRef: { current: ReturnType<typeof setTimeout> | null }) {
  if (timerRef.current) clearTimeout(timerRef.current);
  timerRef.current = setTimeout(() => {
    timerRef.current = null;
    fn();
  }, ms);
}

export function useChatList(userId: string | undefined): UseChatListReturn {
  const [conversations, setConversations] = useState<ConversationWithPeer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const unreadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerCacheRef = useRef(new Map<string, ConversationWithPeer['peer']>());
  const seenMessageIdsRef = useRef(new Set<string>());

  const refreshUnreadCounts = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    try {
      const counts = await getConversationUnreadCounts(uid);
      setConversations((prev) => mergeUnreadCounts(prev, counts));
    } catch {
      // RPC may not be deployed yet
    }
  }, []);

  const fetchConversations = useCallback(async (silent = false) => {
    const uid = userIdRef.current;
    if (!uid) return;
    if (!silent) setLoading(true);
    setError(null);

    try {
      const data = await getConversations(uid);
      for (const convo of data) {
        peerCacheRef.current.set(convo.peer.id, convo.peer);
      }
      setConversations(mergeAllConversationPreviewPatches(data));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load conversations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchConversationsRef = useRef(fetchConversations);
  fetchConversationsRef.current = fetchConversations;

  const refreshUnreadCountsRef = useRef(refreshUnreadCounts);
  refreshUnreadCountsRef.current = refreshUnreadCounts;

  const scheduleUnreadRefresh = useCallback(() => {
    debounce(
      () => {
        void refreshUnreadCountsRef.current();
      },
      180,
      unreadTimerRef,
    );
  }, []);

  const scheduleResync = useCallback(() => {
    debounce(
      () => {
        void fetchConversationsRef.current(true);
      },
      350,
      resyncTimerRef,
    );
  }, []);

  const addConversationFromRow = useCallback(async (row: ConversationRow) => {
    const uid = userIdRef.current;
    if (!uid) return;
    if (row.user1_id !== uid && row.user2_id !== uid) return;

    const peerId = row.user1_id === uid ? row.user2_id : row.user1_id;
    let peer = peerCacheRef.current.get(peerId);
    if (!peer) {
      try {
        const profiles = await fetchPeerProfiles([peerId]);
        peer = profiles.get(peerId);
        if (peer) peerCacheRef.current.set(peerId, peer);
      } catch {
        scheduleResync();
        return;
      }
    }

    if (!peer) {
      scheduleResync();
      return;
    }

    setConversations((prev) => {
      if (prev.some((convo) => convo.id === row.id)) return prev;
      return [conversationRowToListItem(row, peer!), ...prev];
    });
  }, [scheduleResync]);

  const addConversationFromId = useCallback(async (conversationId: string, message?: MessageRow) => {
    try {
      const row = await getConversationById(conversationId);
      if (!row) return;

      await addConversationFromRow(row);

      if (message) {
        const uid = userIdRef.current;
        if (!uid) return;
        setConversations((prev) => applyMessageToConversations(prev, uid, message).conversations);
      }
    } catch {
      scheduleResync();
    }
  }, [addConversationFromRow, scheduleResync]);

  const applyLiveMessage = useCallback((message: MessageRow) => {
    const uid = userIdRef.current;
    if (!uid) return;
    if (seenMessageIdsRef.current.has(message.id)) return;
    seenMessageIdsRef.current.add(message.id);

    patchConversationPreviewFromMessage(message);

    setConversations((prev) => {
      const result = applyMessageToConversations(prev, uid, message);
      if (result.needsResync) {
        void addConversationFromId(message.conversation_id, message);
        return prev;
      }
      return mergeAllConversationPreviewPatches(result.conversations);
    });

    if (message.sender_id !== uid) {
      scheduleUnreadRefresh();
    }
  }, [addConversationFromId, scheduleUnreadRefresh]);

  useEffect(() => {
    void fetchConversations(false);
  }, [fetchConversations, userId]);

  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`chat-list-live-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'conversations' },
        (payload) => {
          const row = payload.new as ConversationRow;
          void addConversationFromRow(row);
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversations' },
        (payload) => {
          const uid = userIdRef.current;
          if (!uid) return;
          const row = payload.new as ConversationRow;
          setConversations((prev) => {
            const result = applyConversationRow(prev, row, uid);
            if (result.needsResync) {
              scheduleResync();
              return prev;
            }
            return result.conversations;
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          applyLiveMessage(payload.new as MessageRow);
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        () => {
          scheduleUnreadRefresh();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_conversation_clears',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          scheduleResync();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_chat_mutes',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          scheduleUnreadRefresh();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_blocks',
          filter: `blocker_id=eq.${userId}`,
        },
        () => {
          scheduleResync();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_blocks',
          filter: `blocked_id=eq.${userId}`,
        },
        () => {
          scheduleResync();
        },
      )
      .subscribe();

    return () => {
      if (unreadTimerRef.current) clearTimeout(unreadTimerRef.current);
      if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [userId, addConversationFromRow, applyLiveMessage, scheduleResync, scheduleUnreadRefresh]);

  const conversationIdsKey = conversations
    .map((conversation) => conversation.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!userId || !conversationIdsKey) return;

    const conversationIds = conversationIdsKey.split(',').filter(Boolean);
    let channel = supabase.channel(`chat-list-known-messages-${userId}-${Date.now()}`);

    for (const conversationId of conversationIds) {
      channel = channel.on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          applyLiveMessage(payload.new as MessageRow);
        },
      );
    }

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, conversationIdsKey, applyLiveMessage]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await fetchConversations(true);
  }, [fetchConversations]);

  const sync = useCallback(async () => {
    await fetchConversations(true);
  }, [fetchConversations]);

  useEffect(() => {
    if (!userId) return;

    return subscribeConversationPreviewPatches(() => {
      setConversations((prev) => mergeAllConversationPreviewPatches(prev));
    });
  }, [userId]);

  useEffect(() => {
    if (!userId) return;

    return subscribeChatMessages((message) => {
      applyLiveMessage(message);
    });
  }, [userId, applyLiveMessage]);

  const filtered = searchQuery.trim()
    ? conversations.filter((c) =>
        c.peer.display_name
          .toLowerCase()
          .includes(searchQuery.trim().toLowerCase()),
      )
    : conversations;

  return {
    conversations,
    filtered,
    loading,
    refreshing,
    error,
    searchQuery,
    setSearchQuery,
    refresh,
    refreshUnreadCounts,
    sync,
  };
}
