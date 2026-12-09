import { useCallback, useRef, useState } from 'react';
import { REWARDED_ADS_REQUIRED_FOR_MEDIA_AI } from '../constants/rewardedAds';

type GateResolver = (watched: number) => void;

export function useRewardedAdsGate() {
  const [visible, setVisible] = useState(false);
  const [required, setRequired] = useState(0);
  const resolverRef = useRef<GateResolver | null>(null);

  const requestRewardedAds = useCallback((modelCount: number): Promise<number> => {
    const count = Math.max(0, modelCount);
    if (count === 0) return Promise.resolve(0);

    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setRequired(count);
      setVisible(true);
    });
  }, []);

  const handleComplete = useCallback((watched: number) => {
    setVisible(false);
    resolverRef.current?.(watched);
    resolverRef.current = null;
  }, []);

  const handleCancel = useCallback(() => {
    setVisible(false);
    resolverRef.current?.(0);
    resolverRef.current = null;
  }, []);

  return {
    visible,
    required,
    requestRewardedAds,
    handleComplete,
    handleCancel,
  };
}

/** Free users with a media upload must watch one ad per selected AI model (when enabled). */
export function requiresRewardedAdsForUpload(
  isPremium: boolean,
  hasMediaUpload: boolean,
): boolean {
  if (!REWARDED_ADS_REQUIRED_FOR_MEDIA_AI) return false;
  return !isPremium && hasMediaUpload;
}
