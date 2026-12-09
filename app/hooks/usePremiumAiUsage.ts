import { useCallback, useEffect, useState } from 'react';
import { fetchMyPremiumAiBillableUsage } from '../lib/api';
import type { PremiumAiBillableUsage } from '../types/database';

export function usePremiumAiUsage(enabled: boolean) {
  const [usage, setUsage] = useState<PremiumAiBillableUsage | null>(null);
  const [loading, setLoading] = useState(enabled);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setUsage(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchMyPremiumAiBillableUsage();
      setUsage(data);
    } catch {
      setUsage(null);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    usage,
    loading,
    refresh,
    isExhausted: usage?.is_exhausted ?? false,
    percentUsed: usage?.percent_used ?? 0,
  };
}
