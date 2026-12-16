import { Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import Toast from 'react-native-toast-message';
import { APP_NAME } from '../constants/appBranding';
import { blockUser } from './chatService';
import { deleteQuestion } from './api';
import { supabase } from './supabase';
import type { ReactionCounts, Reaction } from '../types/database';

export type PostReportReason = 'spam' | 'harassment' | 'inappropriate' | 'other';

export type PostReactionPatch = {
  postId: string;
  reaction_counts: ReactionCounts;
  user_reaction: Reaction['reaction_type'] | null;
};

const REPORT_LABELS: Record<PostReportReason, string> = {
  spam: 'Spam',
  harassment: 'Harassment or bullying',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
};

type AuthorBlockedListener = (authorId: string) => void;
const authorBlockedListeners = new Set<AuthorBlockedListener>();

/** Subscribe to block events (e.g. home feed drops blocked authors’ posts). */
export function subscribePostAuthorBlocked(listener: AuthorBlockedListener): () => void {
  authorBlockedListeners.add(listener);
  return () => {
    authorBlockedListeners.delete(listener);
  };
}

function emitPostAuthorBlocked(authorId: string) {
  for (const listener of authorBlockedListeners) {
    listener(authorId);
  }
}

type PostDeletedListener = (postId: string) => void;
const postDeletedListeners = new Set<PostDeletedListener>();

/** Subscribe to post deletion (e.g. profile + feed drop the post immediately). */
export function subscribePostDeleted(listener: PostDeletedListener): () => void {
  postDeletedListeners.add(listener);
  return () => {
    postDeletedListeners.delete(listener);
  };
}

export function emitPostDeleted(postId: string): void {
  for (const listener of postDeletedListeners) {
    listener(postId);
  }
}

/** Optimistic delete: update UI first, then persist. */
export function confirmDeleteOwnPost(
  postId: string,
  options?: { onDeleted?: (postId: string) => void; onCloseMenu?: () => void },
): void {
  options?.onCloseMenu?.();
  Alert.alert(
    'Delete post?',
    'This will permanently remove your post, its AI answers, reactions and advices. This cannot be undone.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          options?.onDeleted?.(postId);
          emitPostDeleted(postId);
          void deleteQuestion(postId).catch((err) => {
            console.error('Delete post error:', err);
            Alert.alert('Could not delete', 'Please try again.');
          });
        },
      },
    ],
  );
}

type PostReactionListener = (patch: PostReactionPatch) => void;
const postReactionListeners = new Set<PostReactionListener>();

/** Subscribe to reaction updates (e.g. home feed + video scroll stay in sync). */
export function subscribePostReactionChanged(listener: PostReactionListener): () => void {
  postReactionListeners.add(listener);
  return () => {
    postReactionListeners.delete(listener);
  };
}

export function emitPostReactionChanged(patch: PostReactionPatch): void {
  for (const listener of postReactionListeners) {
    listener(patch);
  }
}

export type PostCommentCountPatch = {
  postId: string;
  commentCount: number;
};

type PostCommentCountListener = (patch: PostCommentCountPatch) => void;
const postCommentCountListeners = new Set<PostCommentCountListener>();

/** Subscribe to advice/comment count updates so Smart Feed cards live-update immediately. */
export function subscribePostCommentCountChanged(listener: PostCommentCountListener): () => void {
  postCommentCountListeners.add(listener);
  return () => {
    postCommentCountListeners.delete(listener);
  };
}

export function emitPostCommentCountChanged(patch: PostCommentCountPatch): void {
  for (const listener of postCommentCountListeners) {
    listener(patch);
  }
}

/** Deep link / share URL for a post (`flip://post/{id}`). */
export function getPostShareUrl(postId: string): string {
  return Linking.createURL(`post/${postId}`);
}

export async function copyPostLink(postId: string): Promise<void> {
  const url = getPostShareUrl(postId);
  await Clipboard.setStringAsync(url);
  Toast.show({
    type: 'success',
    text1: 'Link copied',
    text2: url,
    position: 'bottom',
    visibilityTime: 2200,
  });
}

export async function reportPost(postId: string, reason: PostReportReason): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase.from('post_reports').insert({
    reporter_id: session.user.id,
    post_id: postId,
    reason,
  });

  if (error) {
    if (error.code === '23505') {
      throw new Error('You already reported this post.');
    }
    throw error;
  }
}

/** Block the post author and notify feed listeners. */
export async function blockPostAuthor(authorId: string): Promise<void> {
  if (!authorId) throw new Error('Unknown author');
  try {
    await blockUser(authorId);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.toLowerCase().includes('duplicate')) {
      throw e;
    }
  }
  emitPostAuthorBlocked(authorId);
}

export async function reportAdvice(adviceId: string, reason: PostReportReason): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase.from('advice_reports').insert({
    reporter_id: session.user.id,
    advice_id: adviceId,
    reason,
  });

  if (error) {
    if (error.code === '23505') {
      throw new Error('You already reported this advice.');
    }
    throw error;
  }
}

export function promptReportAdvice(adviceId: string, onComplete?: () => void) {
  const reasons = Object.keys(REPORT_LABELS) as PostReportReason[];
  Alert.alert(
    'Report advice',
    'Why are you reporting this advice? Our team will review it.',
    [
      ...reasons.map((key) => ({
        text: REPORT_LABELS[key],
        onPress: () => {
          void (async () => {
            try {
              await reportAdvice(adviceId, key);
              Toast.show({
                type: 'success',
                text1: 'Report submitted',
                text2: `Thanks for helping keep ${APP_NAME} safe.`,
                position: 'bottom',
              });
            } catch (e) {
              Alert.alert(
                'Could not report',
                e instanceof Error ? e.message : 'Please try again.',
              );
            } finally {
              onComplete?.();
            }
          })();
        },
      })),
      { text: 'Cancel', style: 'cancel', onPress: onComplete },
    ],
  );
}

export function promptReportPost(postId: string, onComplete?: () => void) {
  const reasons = Object.keys(REPORT_LABELS) as PostReportReason[];
  Alert.alert(
    'Report post',
    'Why are you reporting this post? Our team will review it.',
    [
      ...reasons.map((key) => ({
        text: REPORT_LABELS[key],
        onPress: () => {
          void (async () => {
            try {
              await reportPost(postId, key);
              Toast.show({
                type: 'success',
                text1: 'Report submitted',
                text2: `Thanks for helping keep ${APP_NAME} safe.`,
                position: 'bottom',
              });
            } catch (e) {
              Alert.alert(
                'Could not report',
                e instanceof Error ? e.message : 'Please try again.',
              );
            } finally {
              onComplete?.();
            }
          })();
        },
      })),
      { text: 'Cancel', style: 'cancel', onPress: onComplete },
    ],
  );
}

export function confirmBlockPostAuthor(
  authorId: string,
  displayName: string,
  callbacks?: { onBlocked?: () => void },
) {
  const name = displayName.trim() || 'this person';
  Alert.alert(
    `Block ${name}?`,
    'You won’t see their posts in your feed and you can’t message each other. You can unblock them later in Settings → Blocked people.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await blockPostAuthor(authorId);
              Toast.show({
                type: 'success',
                text1: 'Blocked',
                text2: `You won’t see posts from ${name}.`,
                position: 'bottom',
              });
              callbacks?.onBlocked?.();
            } catch (e) {
              Alert.alert(
                'Could not block',
                e instanceof Error ? e.message : 'Please try again.',
              );
            }
          })();
        },
      },
    ],
  );
}
