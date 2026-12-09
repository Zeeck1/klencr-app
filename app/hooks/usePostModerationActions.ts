import { useCallback } from 'react';
import {
  copyPostLink,
  promptReportPost,
  confirmBlockPostAuthor,
} from '../lib/postActions';

export function usePostModerationActions(options: {
  postId: string;
  authorId: string | undefined;
  authorDisplayName?: string;
  onMenuClose: () => void;
  /** Called after a successful block (feed can remove this author’s posts). */
  onAuthorBlocked?: (authorId: string) => void;
}) {
  const { postId, authorId, authorDisplayName, onMenuClose, onAuthorBlocked } = options;

  const handleCopyLink = useCallback(() => {
    onMenuClose();
    void (async () => {
      try {
        await copyPostLink(postId);
      } catch {
        // copyPostLink shows toast on success; alert on rare failure
      }
    })();
  }, [postId, onMenuClose]);

  const handleReport = useCallback(() => {
    onMenuClose();
    promptReportPost(postId);
  }, [postId, onMenuClose]);

  const handleBlock = useCallback(() => {
    if (!authorId) return;
    onMenuClose();
    confirmBlockPostAuthor(authorId, authorDisplayName ?? 'User', {
      onBlocked: () => onAuthorBlocked?.(authorId),
    });
  }, [authorId, authorDisplayName, onMenuClose, onAuthorBlocked]);

  return {
    handleCopyLink,
    handleReport,
    handleBlock,
    canBlock: Boolean(authorId),
  };
}
