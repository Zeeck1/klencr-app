import { Alert } from 'react-native';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import { fetchPostById } from './api';
import { openPostInApp } from './openPostInApp';
import { supabase } from './supabase';
import type { PushNotificationData } from './pushNotifications';

function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

export async function navigateFromPushNotification(
  navigation: NavigationProp<ParamListBase>,
  data: PushNotificationData,
): Promise<void> {
  if (data.notificationId) {
    void supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', data.notificationId)
      .then(() => {});
  }

  const type = data.type;
  if (!type) {
    navigation.navigate('Main', { screen: 'Notifications' });
    return;
  }

  if (type === 'follow') {
    if (!data.actorId) {
      navigation.navigate('Main', { screen: 'Notifications' });
      return;
    }
    navigation.navigate('UserProfile', { userId: data.actorId });
    return;
  }

  if (type === 'message') {
    if (!data.actorId || !data.conversationId) {
      navigation.navigate('Main', { screen: 'Notifications' });
      return;
    }

    const { data: actor } = await supabase
      .from('users')
      .select('display_name, avatar_url')
      .eq('id', data.actorId)
      .maybeSingle();

    navigation.navigate('Main', {
      screen: 'Chat',
      params: {
        screen: 'ChatThread',
        params: {
          peerId: data.actorId,
          peerName: actor?.display_name ?? 'User',
          accentColor: accentFromId(data.actorId),
          peerAvatarUrl: actor?.avatar_url ?? null,
          conversationId: data.conversationId,
        },
      },
    });
    return;
  }

  if (type === 'payment') {
    navigation.navigate('Settings');
    return;
  }

  if (type === 'comment' || type === 'advice' || type === 'reply' || type === 'reaction') {
    if (!data.postId) {
      navigation.navigate('Main', { screen: 'Notifications' });
      return;
    }
    try {
      const post = await fetchPostById(data.postId);
      if (!post) {
        Alert.alert('Unavailable', 'This post is no longer available.');
        return;
      }
      const isAdviceNotif = type === 'comment' || type === 'advice' || type === 'reply';
      openPostInApp(navigation, post, {
        returnTo: { type: 'tab', screen: 'Notifications' },
        initialOpenAdvices: isAdviceNotif,
      });
    } catch {
      Alert.alert('Error', 'Could not open this notification. Please try again.');
    }
    return;
  }

  navigation.navigate('Main', { screen: 'Notifications' });
}
