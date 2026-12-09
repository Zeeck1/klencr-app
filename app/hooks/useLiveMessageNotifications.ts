import { useEffect } from 'react';
import Toast from 'react-native-toast-message';
import { supabase } from '../lib/supabase';
import { getActiveChatConversationId } from '../lib/activeChatThread';
import type { Notification } from '../types/database';

function toastTitleForType(type: string): string {
  switch (type) {
    case 'message':
      return 'New message';
    case 'comment':
      return 'New advice';
    case 'reaction':
      return 'New reaction';
    case 'follow':
      return 'New follower';
    case 'payment':
      return 'Subscription update';
    default:
      return 'New notification';
  }
}

/** In-app toast for incoming notifications while the app is open. */
export function useLiveMessageNotifications(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`live-notif-${userId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notification = payload.new as Notification;

          if (
            notification.type === 'message' &&
            notification.conversation_id &&
            notification.conversation_id === getActiveChatConversationId()
          ) {
            return;
          }

          Toast.show({
            type: 'info',
            text1: toastTitleForType(notification.type),
            text2: notification.message,
            position: 'top',
            visibilityTime: 3500,
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);
}
