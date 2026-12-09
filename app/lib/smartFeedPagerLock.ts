type PagerLockListener = (locked: boolean) => void;

const listeners = new Set<PagerLockListener>();
let lockCount = 0;

/**
 * Temporarily lock/unlock the outer Smart Feed horizontal pager while an inner
 * horizontal swipe (e.g. swiping between AI response tabs) is active.
 */
export function setSmartFeedPagerLocked(locked: boolean): void {
  const prev = lockCount > 0;
  lockCount = locked ? lockCount + 1 : Math.max(0, lockCount - 1);
  const next = lockCount > 0;
  if (prev === next) return;
  for (const listener of listeners) {
    listener(next);
  }
}

export function subscribeSmartFeedPagerLock(listener: PagerLockListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
