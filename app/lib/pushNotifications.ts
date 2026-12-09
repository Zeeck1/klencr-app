import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from './supabase';

export type PushNotificationData = {
  notificationId?: string;
  type?: string;
  conversationId?: string;
  postId?: string;
  actorId?: string;
};

let handlerConfigured = false;

/** Configure foreground push presentation (system banner when a remote push arrives). */
export function configurePushNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

function getEasProjectId(): string | null {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  return projectId?.trim() || null;
}

export async function registerForPushNotificationsAsync(userId: string): Promise<string | null> {
  configurePushNotificationHandler();

  if (!Device.isDevice) {
    console.log('[push] Push registration skipped — not a physical device.');
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') {
    console.log('[push] Notification permission not granted.');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const projectId = getEasProjectId();
  if (!projectId) {
    console.error('[push] Missing EAS projectId in app config.');
    return null;
  }

  const { data: tokenData } = await Notifications.getExpoPushTokenAsync({ projectId });
  const token = tokenData.trim();
  if (!token) return null;

  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown';
  const { error } = await supabase.from('user_push_tokens').upsert(
    {
      user_id: userId,
      expo_push_token: token,
      platform,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,expo_push_token' },
  );

  if (error) {
    console.error('[push] Failed to save push token:', error.message);
  }

  return token;
}

export async function unregisterAllPushTokensForUser(userId: string): Promise<void> {
  const { error } = await supabase.from('user_push_tokens').delete().eq('user_id', userId);
  if (error) {
    console.error('[push] Failed to remove push tokens:', error.message);
  }
}

export function parsePushNotificationData(
  data: Record<string, unknown> | undefined,
): PushNotificationData {
  if (!data) return {};
  return {
    notificationId: typeof data.notificationId === 'string' ? data.notificationId : undefined,
    type: typeof data.type === 'string' ? data.type : undefined,
    conversationId:
      typeof data.conversationId === 'string' && data.conversationId.length > 0
        ? data.conversationId
        : undefined,
    postId: typeof data.postId === 'string' && data.postId.length > 0 ? data.postId : undefined,
    actorId: typeof data.actorId === 'string' && data.actorId.length > 0 ? data.actorId : undefined,
  };
}
