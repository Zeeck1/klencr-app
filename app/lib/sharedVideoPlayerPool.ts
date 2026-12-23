import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  createVideoPlayer,
  type VideoPlayer,
  type VideoSource,
  type VideoThumbnail,
} from 'expo-video';
import { getLocalUri } from './videoPrefetch';

/**
 * Shared `expo-video` `VideoPlayer` pool for SmartFeed video cards ↔ full-view handoff.
 *
 * When a user taps a SmartFeed video card to open `SmartFeedVideoDetailScreen` (or swipes /
 * presses Back to return to the card), both views acquire the same native `VideoPlayer`
 * instance by `videoUrl`, but never hold two `<VideoView>` surfaces at the same time:
 * - Outgoing screen detaches its `<VideoView>` first while keeping the player warm.
 * - Incoming screen attaches on the next frame (16ms) with zero dual-surface conflict.
 * - If nobody re-acquires within `ORPHAN_PAUSE_DELAY_MS`, audio pauses cleanly (no ghost audio).
 * - The player stays buffered in memory for `ORPHAN_RELEASE_DELAY_MS` so slow swipe-back
 *   transitions still resume immediately at the exact timestamp without reloading.
 */

const ORPHAN_PAUSE_DELAY_MS = 280;
const ORPHAN_RELEASE_DELAY_MS = 2000;

type PoolEntry = {
  player: VideoPlayer;
  refCount: number;
  pauseTimer: ReturnType<typeof setTimeout> | null;
  releaseTimer: ReturnType<typeof setTimeout> | null;
};

const pool = new Map<string, PoolEntry>();

AppState.addEventListener('change', (state) => {
  if (state === 'active') return;
  for (const entry of pool.values()) {
    try {
      if (entry.player.playing) entry.player.pause();
    } catch {
      /* ignore */
    }
  }
});

function clearEntryTimers(entry: PoolEntry): void {
  if (entry.pauseTimer) {
    clearTimeout(entry.pauseTimer);
    entry.pauseTimer = null;
  }
  if (entry.releaseTimer) {
    clearTimeout(entry.releaseTimer);
    entry.releaseTimer = null;
  }
}

function disposePlayer(player: VideoPlayer): void {
  try {
    player.pause();
  } catch {
    /* ignore */
  }
  try {
    player.release();
  } catch {
    /* ignore */
  }
}

function isPlayerHealthy(player: VideoPlayer): boolean {
  try {
    return player.status !== 'error';
  } catch {
    return false;
  }
}

export function buildCachedSmartFeedVideoSource(videoUrl: string): VideoSource {
  const resolved = getLocalUri(videoUrl);
  const lower = resolved.toLowerCase();
  const useCaching =
    (lower.startsWith('http://') || lower.startsWith('https://')) &&
    !lower.includes('.m3u8');
  return { uri: resolved, useCaching };
}

function createConfiguredPlayer(videoUrl: string, muted: boolean): VideoPlayer {
  const source = buildCachedSmartFeedVideoSource(videoUrl);
  const player = createVideoPlayer(source);
  try {
    player.loop = true;
    player.muted = muted;
    player.preservesPitch = true;
    player.timeUpdateEventInterval = 0;
    player.bufferOptions = {
      preferredForwardBufferDuration: 3.5,
      minBufferForPlayback: 1,
      waitsToMinimizeStalling: false,
    };
  } catch {
    /* ignore */
  }
  return player;
}

/** Capture a single thumbnail frame from a pooled player near `targetSec` without interrupting playback. */
export async function captureSharedVideoThumbnail(
  videoUrl: string | null | undefined,
  targetSec?: number,
): Promise<VideoThumbnail | null> {
  if (!videoUrl) return null;
  const entry = pool.get(videoUrl);
  if (!entry) return null;
  try {
    const baseSec =
      typeof targetSec === 'number' && Number.isFinite(targetSec)
        ? targetSec
        : Math.max(0, entry.player.currentTime ?? 0);
    const dur = entry.player.duration;
    const clampedSec =
      typeof dur === 'number' && Number.isFinite(dur) && dur > 0
        ? Math.min(Math.max(0, baseSec), Math.max(0, dur - 0.05))
        : Math.max(0, baseSec);
    const thumbs = await entry.player.generateThumbnailsAsync([clampedSec], { maxWidth: 360 });
    return thumbs[0] ?? null;
  } catch {
    return null;
  }
}

/** Read the exact live playback position (ms) of a pooled player, if still alive. */
export function getSharedVideoPlayerCurrentTimeMs(videoUrl: string | null | undefined): number | null {
  if (!videoUrl) return null;
  const entry = pool.get(videoUrl);
  if (!entry) return null;
  try {
    const t = entry.player.currentTime;
    if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
      return Math.round(t * 1000);
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Pause every pooled player except `activeVideoUrl` so at most one card video plays at once.
 * When `rewind` is true, also resets paused players to 0:00 so revisiting starts fresh.
 */
export function pauseOtherSharedVideoPlayers(
  activeVideoUrl: string | null | undefined,
  opts?: { rewind?: boolean },
): void {
  for (const [url, entry] of pool.entries()) {
    if (activeVideoUrl && url === activeVideoUrl) continue;
    try {
      if (entry.player.playing) {
        entry.player.pause();
      }
      if (opts?.rewind) {
        if (entry.player.status === 'readyToPlay' && (entry.player.currentTime ?? 0) > 0.1) {
          entry.player.currentTime = 0;
        }
      }
    } catch {
      /* ignore */
    }
  }
}

export function acquireSharedVideoPlayer(
  videoUrl: string,
  opts?: { muted?: boolean },
): VideoPlayer {
  const existing = pool.get(videoUrl);
  if (existing) {
    if (isPlayerHealthy(existing.player)) {
      clearEntryTimers(existing);
      existing.refCount += 1;
      return existing.player;
    }
    // Evict errored / released player so incoming view never inherits a broken instance.
    clearEntryTimers(existing);
    pool.delete(videoUrl);
    disposePlayer(existing.player);
  }

  const player = createConfiguredPlayer(videoUrl, opts?.muted ?? false);
  pool.set(videoUrl, { player, refCount: 1, pauseTimer: null, releaseTimer: null });
  return player;
}

export function releaseSharedVideoPlayer(
  videoUrl: string,
  opts?: { immediatePause?: boolean },
): void {
  const entry = pool.get(videoUrl);
  if (!entry) return;

  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.refCount > 0) return;

  clearEntryTimers(entry);

  if (opts?.immediatePause) {
    try {
      entry.player.pause();
    } catch {
      /* ignore */
    }
  } else {
    entry.pauseTimer = setTimeout(() => {
      const current = pool.get(videoUrl);
      if (!current || current.refCount > 0) return;
      current.pauseTimer = null;
      try {
        current.player.pause();
      } catch {
        /* ignore */
      }
    }, ORPHAN_PAUSE_DELAY_MS);
  }

  entry.releaseTimer = setTimeout(() => {
    const current = pool.get(videoUrl);
    if (!current || current.refCount > 0) return;
    clearEntryTimers(current);
    pool.delete(videoUrl);
    disposePlayer(current.player);
  }, ORPHAN_RELEASE_DELAY_MS);
}

/**
 * Synchronously acquire a shared `VideoPlayer` on first render so `<VideoView>` attaches
 * to the live native player immediately with zero effect-cycle delay.
 */
export function useSharedVideoPlayer(
  videoUrl: string | null | undefined,
  opts?: {
    muted?: boolean;
    keepPlayingOnUnmount?: boolean;
    shouldKeepPlayingOnUnmount?: () => boolean;
  },
): VideoPlayer | null {
  const heldRef = useRef<{ url: string; player: VideoPlayer } | null>(null);
  const keepPlayingRef = useRef(opts?.keepPlayingOnUnmount ?? true);
  keepPlayingRef.current = opts?.keepPlayingOnUnmount ?? true;
  const shouldKeepPlayingGetterRef = useRef(opts?.shouldKeepPlayingOnUnmount);
  shouldKeepPlayingGetterRef.current = opts?.shouldKeepPlayingOnUnmount;

  const resolveKeepPlayingOnUnmount = () =>
    shouldKeepPlayingGetterRef.current
      ? shouldKeepPlayingGetterRef.current()
      : keepPlayingRef.current;

  if (videoUrl) {
    if (!heldRef.current || heldRef.current.url !== videoUrl) {
      if (heldRef.current) {
        releaseSharedVideoPlayer(heldRef.current.url, { immediatePause: true });
      }
      heldRef.current = {
        url: videoUrl,
        player: acquireSharedVideoPlayer(videoUrl, { muted: opts?.muted }),
      };
    }
  } else if (heldRef.current) {
    releaseSharedVideoPlayer(heldRef.current.url, {
      immediatePause: !resolveKeepPlayingOnUnmount(),
    });
    heldRef.current = null;
  }

  useEffect(() => {
    return () => {
      if (heldRef.current) {
        const url = heldRef.current.url;
        heldRef.current = null;
        releaseSharedVideoPlayer(url, { immediatePause: !resolveKeepPlayingOnUnmount() });
      }
    };
  }, []);

  return heldRef.current?.player ?? null;
}
