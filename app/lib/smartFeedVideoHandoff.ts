/** Handoff from SmartFeedVideoDetail → Smart Feed card player on back navigation. */
export type SmartFeedVideoHandoff = {
  postId: string;
  positionMs: number;
};

let pending: SmartFeedVideoHandoff | null = null;

export function setSmartFeedVideoHandoff(postId: string, positionMs: number): void {
  pending = {
    postId,
    positionMs: Math.max(0, Math.round(positionMs)),
  };
}

/** Returns and clears the pending handoff, if any. */
export function consumeSmartFeedVideoHandoff(): SmartFeedVideoHandoff | null {
  const next = pending;
  pending = null;
  return next;
}
