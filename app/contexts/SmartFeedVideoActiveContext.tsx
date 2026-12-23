import React, { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export type SmartFeedVideoResume = {
  postId: string;
  positionMs: number;
  token: number;
};

export type SmartFeedHeroRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
};

type SmartFeedVideoStore = {
  activePostId: string | null;
  playbackEnabled: boolean;
  videoResume: SmartFeedVideoResume | null;
  /**
   * Post ids allowed to keep a live native video player mounted (active card ± 1).
   * iOS has a hard cap on concurrent AVPlayer decode pipelines — mounting a player
   * per rendered card exhausts it and later videos render black / never play.
   */
  mountPostIds: string[];
  /**
   * When true, feed cards must not keep native players (e.g. full-screen scroll is open).
   * Prevents two AVPlayers decoding the same clip — the main source of open lag.
   */
  streamSuspended: boolean;
  /** Shared mute preference across Smart Feed video cards (persists as you swipe). */
  muted: boolean;
  /** Shared clean-view state across all Smart Feed photo cards (persists as you swipe). */
  photoCleanMode: boolean;
};

let store: SmartFeedVideoStore = {
  activePostId: null,
  playbackEnabled: false,
  videoResume: null,
  mountPostIds: [],
  streamSuspended: false,
  muted: false,
  photoCleanMode: false,
};

const listeners = new Set<() => void>();
const heroRects = new Map<string, SmartFeedHeroRect>();
const heroAspects = new Map<string, number>();
const firstFrameListeners = new Map<string, Set<() => void>>();
const readyCardPostIds = new Set<string>();

const NEIGHBOR_MOUNT_RESUME_DELAY_MS = 420;
let neighborMountDeferred = false;
let neighborMountTimer: ReturnType<typeof setTimeout> | null = null;

function clearNeighborMountTimer(): void {
  if (neighborMountTimer) {
    clearTimeout(neighborMountTimer);
    neighborMountTimer = null;
  }
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function updateSmartFeedVideoStore(partial: Partial<SmartFeedVideoStore>): void {
  const next: SmartFeedVideoStore = { ...store, ...partial };
  if (
    next.activePostId === store.activePostId &&
    next.playbackEnabled === store.playbackEnabled &&
    next.videoResume === store.videoResume &&
    next.streamSuspended === store.streamSuspended &&
    next.muted === store.muted &&
    next.photoCleanMode === store.photoCleanMode &&
    sameIds(next.mountPostIds, store.mountPostIds)
  ) {
    return;
  }
  store = next;
  emit();
}

export function setSmartFeedHeroRect(postId: string, rect: SmartFeedHeroRect): void {
  heroRects.set(postId, rect);
}

export function getSmartFeedHeroRect(postId: string): SmartFeedHeroRect | null {
  return heroRects.get(postId) ?? null;
}

export function setSmartFeedHeroAspect(uri: string, aspect: number): void {
  if (uri && Number.isFinite(aspect) && aspect > 0.05) {
    heroAspects.set(uri, aspect);
  }
}

export function getSmartFeedHeroAspect(uri?: string | null): number | undefined {
  if (!uri) return undefined;
  return heroAspects.get(uri);
}

export function subscribeSmartFeedCardFirstFrame(postId: string, listener: () => void): () => void {
  let set = firstFrameListeners.get(postId);
  if (!set) {
    set = new Set();
    firstFrameListeners.set(postId, set);
  }
  set.add(listener);
  return () => {
    const current = firstFrameListeners.get(postId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      firstFrameListeners.delete(postId);
    }
  };
}

export function emitSmartFeedCardFirstFrame(postId: string): void {
  readyCardPostIds.add(postId);
  const set = firstFrameListeners.get(postId);
  if (!set) return;
  for (const listener of [...set]) {
    listener();
  }
}

export function clearSmartFeedCardFirstFrame(postId: string): void {
  readyCardPostIds.delete(postId);
}

export function isSmartFeedCardFirstFrameReady(postId: string): boolean {
  return readyCardPostIds.has(postId);
}

export function toggleSmartFeedVideoMuted(): boolean {
  const next = !store.muted;
  updateSmartFeedVideoStore({ muted: next });
  return next;
}

export function useSmartFeedVideoMuted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => store.muted,
    () => false,
  );
}

/** True while full-screen video owns playback and Smart Feed cards are suspended. */
export function isSmartFeedStreamSuspended(): boolean {
  return store.streamSuspended;
}

/** Release all Smart Feed card players so full-screen view can own the stream. */
export function suspendSmartFeedVideoStream(): void {
  clearNeighborMountTimer();
  neighborMountDeferred = true;
  updateSmartFeedVideoStore({
    streamSuspended: true,
  });
}

/**
 * Allow Smart Feed card players again after leaving full-screen view cleanly without seeking.
 * Defers neighbor card player creation briefly so returning to the active card has zero JS/codec lag.
 */
export function resumeSmartFeedVideoStream(): void {
  clearNeighborMountTimer();
  neighborMountDeferred = true;
  updateSmartFeedVideoStore({
    streamSuspended: false,
    videoResume: null,
  });
  neighborMountTimer = setTimeout(() => {
    neighborMountTimer = null;
    neighborMountDeferred = false;
    emit();
  }, NEIGHBOR_MOUNT_RESUME_DELAY_MS);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Only the active + previously active video heroes re-render when the active card changes. */
export function useSmartFeedVideoIsActive(postId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !store.streamSuspended && store.playbackEnabled && store.activePostId === postId,
    () => false,
  );
}

/** True only for the active card while it is currently expanded in Full View. */
export function useSmartFeedVideoInFullView(postId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => store.streamSuspended && store.activePostId === postId,
    () => false,
  );
}

/** Whether this card may keep a live native video player mounted (active ± 1). */
export function useSmartFeedVideoShouldMount(postId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      (Platform.OS === 'ios' && store.streamSuspended && store.activePostId === postId) ||
      (!store.streamSuspended &&
        (store.activePostId === postId ||
          (!neighborMountDeferred && store.mountPostIds.includes(postId)))),
    () => false,
  );
}

export function useSmartFeedVideoResume(postId: string): SmartFeedVideoResume | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      const resume = store.videoResume;
      return resume?.postId === postId ? resume : null;
    },
    () => null,
  );
}

export function useSmartFeedPhotoCleanMode(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => store.photoCleanMode,
    () => false,
  );
}

export function toggleSmartFeedPhotoCleanMode(): boolean {
  const next = !store.photoCleanMode;
  updateSmartFeedVideoStore({ photoCleanMode: next });
  return next;
}

/** @deprecated Provider removed — SmartFeedScreen syncs via updateSmartFeedVideoStore. */
export function SmartFeedVideoActiveProvider({
  children,
}: {
  children: React.ReactNode;
  value?: unknown;
}) {
  return children;
}

/** @deprecated Use useSmartFeedVideoIsActive + useSmartFeedVideoResume. */
export function useSmartFeedVideoActive() {
  return {
    activeVideoPostId: store.activePostId,
    playbackEnabled: store.playbackEnabled,
    videoResume: store.videoResume,
  };
}
