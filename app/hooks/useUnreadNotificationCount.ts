import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';

/** Lightweight unread count for tab badge — avoids loading full notification rows on every tab switch. */
export function useUnreadNotificationCount(userId?: string) {
  const [unreadCount, setUnreadCount] = useState(0);
  const refreshCountRef = useRef<() => Promise<void>>(async () => {});

  const refreshCount = useCallback(async () => {
    if (!userId) return;
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    if (!error && count !== null) setUnreadCount(count);
  }, [userId]);

  refreshCountRef.current = refreshCount;

  useEffect(() => {
    if (!userId) {
      setUnreadCount(0);
      return;
    }
    void refreshCount();
  }, [userId, refreshCount]);

  useEffect(() => {
    if (!userId) return;

    const channelName = `notif-unread-${userId}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => {
          void refreshCountRef.current();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return unreadCount;
}
