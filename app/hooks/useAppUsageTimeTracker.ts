import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

const FLUSH_INTERVAL_MS = 60_000;
const MIN_FLUSH_SECONDS = 5;

/**
 * Tracks active foreground usage time for the signed-in user and periodically
 * flushes elapsed seconds to Supabase (`record_app_usage_time`).
 */
export function useAppUsageTimeTracker(): void {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const activeStartRef = useRef<number | null>(null);
  const needsSessionCountRef = useRef(true);

  useEffect(() => {
    if (!userId) {
      activeStartRef.current = null;
      return;
    }

    const flush = async (forceSession = false) => {
      const startedAt = activeStartRef.current;
      const now = Date.now();
      const elapsedSec =
        startedAt != null ? Math.min(300, Math.floor((now - startedAt) / 1000)) : 0;

      if (elapsedSec < MIN_FLUSH_SECONDS && !forceSession) {
        return;
      }

      if (startedAt != null && elapsedSec >= MIN_FLUSH_SECONDS) {
        activeStartRef.current = now;
      }

      const isNewSession = needsSessionCountRef.current;
      if (isNewSession) {
        needsSessionCountRef.current = false;
      }

      try {
        await supabase.rpc('record_app_usage_time', {
          p_seconds: elapsedSec >= MIN_FLUSH_SECONDS ? elapsedSec : 0,
          p_is_new_session: isNewSession,
        });
      } catch {
        // Best-effort telemetry; never interrupt app UX.
      }
    };

    if (AppState.currentState === 'active') {
      activeStartRef.current = Date.now();
      needsSessionCountRef.current = true;
      void flush(true);
    }

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        activeStartRef.current = Date.now();
        needsSessionCountRef.current = true;
        void flush(true);
      } else {
        void flush(false);
        activeStartRef.current = null;
      }
    });

    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        void flush(false);
      }
    }, FLUSH_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      sub.remove();
      void flush(false);
      activeStartRef.current = null;
    };
  }, [userId]);
}
