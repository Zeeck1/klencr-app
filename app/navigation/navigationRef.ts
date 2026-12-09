import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './types';
import type { PushNotificationData } from '../lib/pushNotifications';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

let pendingPushNavigation: PushNotificationData | null = null;

export function queuePushNavigation(data: PushNotificationData): void {
  pendingPushNavigation = data;
}

export function consumePendingPushNavigation(): PushNotificationData | null {
  const data = pendingPushNavigation;
  pendingPushNavigation = null;
  return data;
}
