import { useState, useCallback, useEffect } from 'react';
import { Alert, Linking } from 'react-native';
import { createCheckoutSession, getSubscriptionStatus } from '../lib/stripe';

export function useSubscription(isPremium: boolean) {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{
    isPremium: boolean;
    currentPeriodEnd?: string;
  }>({ isPremium });

  useEffect(() => {
    setStatus((prev) => ({ ...prev, isPremium }));
  }, [isPremium]);

  const checkStatus = useCallback(async () => {
    try {
      const s = await getSubscriptionStatus();
      setStatus(s);
    } catch {
      // ignore
    }
  }, []);

  const subscribe = useCallback(async () => {
    setLoading(true);
    try {
      const { url } = await createCheckoutSession();
      if (url) {
        await Linking.openURL(url);
      }
    } catch (err: any) {
      Alert.alert('Payment Error', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    ...status,
    loading,
    subscribe,
    checkStatus,
  };
}
