import { useSyncExternalStore } from 'react';

/** Active horizontal pager index — updated during scroll without re-rendering the whole FlatList. */
let activeSlideIndex = 0;
const listeners = new Set<() => void>();

export function setSmartFeedActiveSlideIndex(index: number): void {
  if (index < 0 || activeSlideIndex === index) return;
  activeSlideIndex = index;
  for (const listener of listeners) listener();
}

export function getSmartFeedActiveSlideIndex(): number {
  return activeSlideIndex;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when this slide index is the focused pager card. */
export function useSmartFeedIsActiveSlide(index: number): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getSmartFeedActiveSlideIndex() === index,
    () => false,
  );
}
