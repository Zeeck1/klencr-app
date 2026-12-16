import { useEffect, useState } from 'react';
import { subscribePostCommentCountChanged } from '../lib/postActions';

/** Keeps a post's advice/comment count live-synced across feeds and viewers. */
export function useLiveCommentCount(postId: string, initialCount: number): number {
  const [count, setCount] = useState(initialCount);

  useEffect(() => {
    setCount(initialCount);
  }, [postId, initialCount]);

  useEffect(
    () =>
      subscribePostCommentCountChanged((patch) => {
        if (patch.postId === postId) {
          setCount(patch.commentCount);
        }
      }),
    [postId],
  );

  return count;
}
