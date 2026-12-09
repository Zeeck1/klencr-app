/**
 * Coordinates which single video card is "active" across a scrolling list.
 *
 * Multiple video cards can be partly visible at once (e.g. one leaving the top
 * while another enters the bottom). T
 */

export type VideoVisibility = {
  /** Fraction of the card visible on screen (0–1). */
  ratio: number;
  /** Absolute distance (px) between the card center and the viewport center. */
  centerDistance: number;
};

type Entry = VideoVisibility & { id: string };

const entries = new Map<string, Entry>();
const listeners = new Set<(activeId: string | null) => void>();

let activeId: string | null = null;

/** Minimum visible fraction before a card is even eligible to play. */
const MIN_VISIBLE_RATIO = 0.5;

function recomputeActive(): void {
  let best: Entry | null = null;

  for (const entry of entries.values()) {
    if (entry.ratio < MIN_VISIBLE_RATIO) continue;
    if (!best) {
      best = entry;
      continue;
    }
    // Prefer the more visible card; on a near-tie prefer the more centered one.
    const ratioDelta = entry.ratio - best.ratio;
    if (ratioDelta > 0.08) {
      best = entry;
    } else if (Math.abs(ratioDelta) <= 0.08 && entry.centerDistance < best.centerDistance) {
      best = entry;
    }
  }

  const nextActive = best?.id ?? null;
  if (nextActive === activeId) return;
  activeId = nextActive;
  for (const listener of listeners) listener(activeId);
}

export function reportVideoVisibility(id: string, visibility: VideoVisibility): void {
  entries.set(id, { id, ...visibility });
  recomputeActive();
}

export function unregisterVideo(id: string): void {
  if (!entries.has(id)) return;
  entries.delete(id);
  recomputeActive();
}

export function getActiveVideoId(): string | null {
  return activeId;
}

export function subscribeActiveVideo(listener: (activeId: string | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
