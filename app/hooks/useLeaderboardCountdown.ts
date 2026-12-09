import { useEffect, useState } from 'react';
import {
  getLeaderboardCountdown,
  getLeaderboardPeriodEnd,
  type LeaderboardCountdown,
} from '../lib/leaderboardPeriod';

/** Live countdown until the next monthly leaderboard reset (Southeast Asia time). */
export function useLeaderboardCountdown(onPeriodEnd?: () => void): LeaderboardCountdown {
  const [countdown, setCountdown] = useState(() => getLeaderboardCountdown());

  useEffect(() => {
    let prevRemainingMs = getLeaderboardPeriodEnd().getTime() - Date.now();

    const tick = () => {
      const remainingMs = getLeaderboardPeriodEnd().getTime() - Date.now();
      setCountdown(getLeaderboardCountdown());
      if (prevRemainingMs > 0 && remainingMs <= 0) {
        onPeriodEnd?.();
      }
      prevRemainingMs = remainingMs;
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [onPeriodEnd]);

  return countdown;
}
