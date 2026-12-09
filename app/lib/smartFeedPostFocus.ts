import type { QuestionWithAnswers } from '../types/database';
import { consumeSmartFeedVideoHandoff } from './smartFeedVideoHandoff';

export type SmartFeedPostFocusReturnTo =
  | { type: 'tab'; screen: 'Notifications' | 'AIStudio' | 'Chat' };

/** Handoff from Profile / Search / Notifications → Smart Feed single-card focus. */
export type SmartFeedPostFocus = {
  post: QuestionWithAnswers;
  returnTo?: SmartFeedPostFocusReturnTo;
};

type PostFocusListener = () => void;

let pending: SmartFeedPostFocus | null = null;
const listeners = new Set<PostFocusListener>();

export function setSmartFeedPostFocus(
  post: QuestionWithAnswers,
  returnTo?: SmartFeedPostFocusReturnTo,
): void {
  // Explicit navigation to a specific post supersedes any stale video-resume handoff.
  consumeSmartFeedVideoHandoff();
  pending = { post, returnTo };
  for (const listener of listeners) {
    listener();
  }
}

/** Returns and clears the pending focus, if any. */
export function consumeSmartFeedPostFocus(): SmartFeedPostFocus | null {
  const next = pending;
  pending = null;
  return next;
}

/** Subscribe to new post-focus requests (handles cases where SmartFeed is already focused). */
export function subscribeSmartFeedPostFocus(listener: PostFocusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
