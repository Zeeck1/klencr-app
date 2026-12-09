import { useState, useCallback, useEffect } from 'react';
import { fetchLeaderboardPosts } from '../lib/api';

export type LeaderboardRank = 1 | 2 | 3;

/** Maps post id → podium rank (1–3) from monthly public leaderboard. */
export function useLeaderboardRanks() {
  const [rankByPostId, setRankByPostId] = useState<Partial<Record<string, LeaderboardRank>>>({});

  const refreshLeaderboardRanks = useCallback(async () => {
    try {
      const posts = await fetchLeaderboardPosts(3);
      const next: Partial<Record<string, LeaderboardRank>> = {};
      posts.forEach((p, i) => {
        next[p.id] = (i + 1) as LeaderboardRank;
      });
      setRankByPostId(next);
    } catch {
      setRankByPostId({});
    }
  }, []);

  useEffect(() => {
    void refreshLeaderboardRanks();
  }, [refreshLeaderboardRanks]);

  return { rankByPostId, refreshLeaderboardRanks };
}
