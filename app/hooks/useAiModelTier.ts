import { useCallback, useEffect, useState } from 'react';
import {
  loadAiModelTierPreference,
  saveAiModelTierPreference,
  type AiModelTier,
} from '../constants/aiModelTier';

/** Persists the user's Normal vs Latest AI preference (Latest requires Pro). */
export function useAiModelTier(isPremium: boolean) {
  const [tier, setTierState] = useState<AiModelTier>('normal');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadAiModelTierPreference().then((saved) => {
      if (!cancelled) {
        setTierState(saved === 'latest' && isPremium ? 'latest' : 'normal');
        setHydrated(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isPremium]);

  useEffect(() => {
    if (!hydrated) return;
    if (!isPremium && tier === 'latest') {
      setTierState('normal');
      void saveAiModelTierPreference('normal');
    }
  }, [isPremium, tier, hydrated]);

  const setTier = useCallback(
    (next: AiModelTier) => {
      if (next === 'latest' && !isPremium) return;
      setTierState(next);
      void saveAiModelTierPreference(next);
    },
    [isPremium],
  );

  return { tier, setTier, hydrated };
};
