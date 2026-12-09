import { useCallback, useEffect, useState } from 'react';
import { checkIsFollowing, followUser, unfollowUser } from '../lib/api';
import type { QuestionWithAnswers } from '../types/database';

export function useSmartFeedAuthorFollow(
  post: QuestionWithAnswers,
  viewerUserId?: string | null,
) {
  const followTargetId = post.user?.id;
  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const hasFollowSeed = typeof post.user?.is_following === 'boolean';

  const [following, setFollowing] = useState(() => post.user?.is_following === true);
  const [followReady, setFollowReady] = useState(hasFollowSeed);
  const [followBusy, setFollowBusy] = useState(false);

  useEffect(() => {
    if (typeof post.user?.is_following === 'boolean') {
      setFollowing(post.user.is_following);
      setFollowReady(true);
      return;
    }

    if (!followTargetId || isOwnPost || !viewerUserId) {
      setFollowReady(false);
      return;
    }

    let cancelled = false;
    setFollowReady(false);
    void checkIsFollowing(followTargetId).then((value) => {
      if (!cancelled) {
        setFollowing(value);
        setFollowReady(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [post.id, post.user?.is_following, followTargetId, isOwnPost, viewerUserId]);

  const canToggleFollow = Boolean(followTargetId && !isOwnPost && viewerUserId && followReady);

  const onToggleFollow = useCallback(async () => {
    if (!followTargetId || !canToggleFollow || followBusy) return;
    setFollowBusy(true);
    const next = !following;
    setFollowing(next);
    try {
      if (next) await followUser(followTargetId);
      else await unfollowUser(followTargetId);
    } catch {
      setFollowing(!next);
    } finally {
      setFollowBusy(false);
    }
  }, [followTargetId, canToggleFollow, followBusy, following]);

  return { following, followBusy, canToggleFollow, onToggleFollow };
}
