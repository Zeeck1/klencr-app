import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { supabase } from '../lib/supabase';

/**
 * Tab badge: number of **conversations** with at least one **unread incoming**
 * message (from the other person). Not your own sent messages, not read threads,
 * and excludes muted / cleared / blocked relationships — see
 * `get_unread_chat_count` in migrations.
 * Listens to `messages` and `user_blocks` (blocking doesn’t create a new message) and
 * re-fetches when the app returns to the foreground.
 */
export function useUnreadChatCount(userId: string | undefined): number {
  const [count, setCount] = useState(0);
  const appState = useRef(AppState.currentState);
  const fetchCountRef = useRef<() => Promise<void>>(async () => {});

  const fetchCount = useCallback(async () => {
    if (!userId) return;
    try {
      const { data, error } = await supabase.rpc('get_unread_chat_count', {
        p_user_id: userId,
      });
      if (!error && data != null) {
        setCount(data as number);
      }
    } catch {
      // silently ignore
    }
  }, [userId]);

  fetchCountRef.current = fetchCount;

  // Initial fetch
  useEffect(() => {
    fetchCount();
  }, [fetchCount]);

  // Re-fetch when the app comes back to foreground
  useEffect(() => {
    const handleChange = (next: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && next === 'active') {
        fetchCount();
      }
      appState.current = next;
    };
    const sub = AppState.addEventListener('change', handleChange);
    return () => sub.remove();
  }, [fetchCount]);

  // Realtime: messages (new / read), and user_blocks (block/unblock has no new message).
  useEffect(() => {
    if (!userId) return;

    const channelName = `unread-chat-badge-${userId}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        () => {
          void fetchCountRef.current();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        () => {
          void fetchCountRef.current();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_blocks', filter: `blocker_id=eq.${userId}` },
        () => {
          void fetchCountRef.current();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_blocks', filter: `blocked_id=eq.${userId}` },
        () => {
          void fetchCountRef.current();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
