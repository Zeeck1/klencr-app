import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import {
  parsePushNotificationData,
  registerForPushNotificationsAsync,
  type PushNotificationData,
} from '../lib/pushNotifications';
import { navigateFromPushNotification } from '../lib/notificationNavigation';
import {
  consumePendingPushNavigation,
  navigationRef,
  queuePushNavigation,
} from '../navigation/navigationRef';

function handlePushNavigation(data: PushNotificationData): void {
  if (navigationRef.isReady()) {
    void navigateFromPushNotification(navigationRef, data);
    return;
  }
  queuePushNavigation(data);
}

export function usePushNotifications(userId: string | undefined): void {
  const handledColdStartRef = useRef(false);

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;
    void registerForPushNotificationsAsync(userId).then((token) => {
      if (cancelled || !token) return;
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = parsePushNotificationData(
        response.notification.request.content.data as Record<string, unknown>,
      );
      handlePushNavigation(data);
    });

    return () => {
      responseSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!userId || handledColdStartRef.current) return;

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response || handledColdStartRef.current) return;
      handledColdStartRef.current = true;
      const data = parsePushNotificationData(
        response.notification.request.content.data as Record<string, unknown>,
      );
      handlePushNavigation(data);
    });
  }, [userId]);
}

export function flushPendingPushNavigation(): void {
  const pending = consumePendingPushNavigation();
  if (pending && navigationRef.isReady()) {
    void navigateFromPushNotification(navigationRef, pending);
  }
}
