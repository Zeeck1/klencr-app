import { useState, useCallback, useEffect } from 'react';
import {
  followUser,
  unfollowUser,
  getFollowCounts,
  checkIsFollowing,
} from '../lib/api';

export function useFollow(targetUserId: string, currentUserId?: string) {
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!targetUserId) return;

    const [counts, following] = await Promise.all([
      getFollowCounts(targetUserId),
      currentUserId && currentUserId !== targetUserId
        ? checkIsFollowing(targetUserId)
        : Promise.resolve(false),
    ]);

    setFollowerCount(counts.followerCount);
    setFollowingCount(counts.followingCount);
    setIsFollowing(following);
  }, [targetUserId, currentUserId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toggleFollow = useCallback(async () => {
    if (!targetUserId || loading) return;
    setLoading(true);

    try {
      if (isFollowing) {
        await unfollowUser(targetUserId);
        setIsFollowing(false);
        setFollowerCount((c) => Math.max(0, c - 1));
      } else {
        await followUser(targetUserId);
        setIsFollowing(true);
        setFollowerCount((c) => c + 1);
      }
    } catch (err) {
      console.error('Follow error:', err);
    } finally {
      setLoading(false);
    }
  }, [targetUserId, isFollowing, loading]);

  return {
    isFollowing,
    followerCount,
    followingCount,
    loading,
    toggleFollow,
    refresh,
  };
}
