import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { fetchNotifications, markNotificationsRead, deleteNotification, fetchNotificationById } from '../lib/api';
import type { Notification } from '../types/database';

export function useNotifications(userId?: string) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await fetchNotifications();
      setNotifications(data as Notification[]);
      setUnreadCount(data.filter((n: any) => !n.is_read).length);
    } catch {
      // ignore
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!userId) return;

    // Remove any previous channel before creating a new one
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    const channelName = `notif-${userId}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const newNotif = payload.new as Notification;
          void (async () => {
            try {
              const enriched = await fetchNotificationById(newNotif.id);
              setNotifications((prev) => [(enriched ?? newNotif) as Notification, ...prev]);
            } catch {
              setNotifications((prev) => [newNotif, ...prev]);
            }
            setUnreadCount((c) => c + 1);
          })();
        },
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [userId]);

  const markRead = useCallback(async () => {
    await markNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
  }, []);

  const remove = useCallback(async (id: string) => {
    let removed: Notification | undefined;
    setNotifications((prev) => {
      removed = prev.find((n) => n.id === id);
      return prev.filter((n) => n.id !== id);
    });
    if (removed && !removed.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    try {
      await deleteNotification(id);
    } catch (err) {
      if (removed) {
        setNotifications((prev) => [removed as Notification, ...prev]);
        if (!removed.is_read) setUnreadCount((c) => c + 1);
      }
      throw err;
    }
  }, []);

  const removeMany = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    let removed: Notification[] = [];
    setNotifications((prev) => {
      removed = prev.filter((n) => idSet.has(n.id));
      return prev.filter((n) => !idSet.has(n.id));
    });
    const unreadRemoved = removed.filter((n) => !n.is_read).length;
    if (unreadRemoved > 0) {
      setUnreadCount((c) => Math.max(0, c - unreadRemoved));
    }
    try {
      await Promise.all(ids.map((id) => deleteNotification(id)));
    } catch (err) {
      if (removed.length > 0) {
        setNotifications((prev) => {
          const merged = [...removed, ...prev];
          merged.sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
          );
          return merged;
        });
        setUnreadCount((c) => c + unreadRemoved);
      }
      throw err;
    }
  }, []);

  return { notifications, unreadCount, markRead, remove, removeMany, refresh: load };
}
