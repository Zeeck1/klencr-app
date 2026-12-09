import * as FileSystem from 'expo-file-system/legacy';
import { Audio } from './expoAvCompat';
import { SMART_FEED_VIDEO_PREFETCH_MAX } from '../constants/mediaEgress';
import { prefetchImageBatch } from './cdn';

const VIDEO_CACHE_DIR = `${FileSystem.cacheDirectory ?? ''}flip_videos/`;

/** remote URL → local file:// URI once downloaded */
export const localUriCache = new Map<string, string>();
/** remote URLs currently being downloaded */
const inFlight = new Set<string>();

let cacheDirReady = false;
async function ensureCacheDir(): Promise<void> {
  if (cacheDirReady) return;
  const info = await FileSystem.getInfoAsync(VIDEO_CACHE_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(VIDEO_CACHE_DIR, { intermediates: true });
  }
  cacheDirReady = true;
}

/**
 * Configure expo-av so video audio plays (including when the iOS silent switch is on).
 *
 * The audio session config never changes, so we apply it once and reuse the promise.
 * Reconfiguring the iOS audio session is a blocking main-thread call (~100ms) — doing
 * it on every card swipe caused visible mid-swipe stalls in the Smart Feed.
 */
let audioModePromise: Promise<void> | null = null;
export function configureVideoAudioMode(): Promise<void> {
  if (!audioModePromise) {
    audioModePromise = Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    }).catch((err) => {
      // Allow a retry on the next call instead of caching the failure.
      audioModePromise = null;
      throw err;
    });
  }
  return audioModePromise;
}

/** Clears cached playback audio mode so speech input can reconfigure the iOS session safely. */
export function resetVideoAudioModeCache(): void {
  audioModePromise = null;
}

/**
 * Call once at app boot. Warms the audio session and the cache directory so
 * the very first video play doesn't stall on OS setup or directory creation.
 */
export function warmVideoSubsystem(): void {
  void configureVideoAudioMode().catch(() => { });
  void ensureCacheDir();
}

function cacheFilename(remoteUri: string): string {
  const base = remoteUri.split('/').pop()?.split('?')[0] ?? 'video';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

/**
 * Download a remote video to the local cache so it can be played from a
 * file:// URI with zero network latency. Safe to call multiple times for the
 * same URI — duplicate calls are deduplicated.
 *
 * Prefer {@link prefetchVideoForPlayback} at call sites so full MP4 downloads
 * only happen when the user is about to watch.
 */
export async function prefetchVideo(remoteUri: string): Promise<void> {
  if (!remoteUri) return;
  if (localUriCache.has(remoteUri) || inFlight.has(remoteUri)) return;
  inFlight.add(remoteUri);
  try {
    await ensureCacheDir();
    const localUri = `${VIDEO_CACHE_DIR}${cacheFilename(remoteUri)}`;
    const info = await FileSystem.getInfoAsync(localUri);
    if (info.exists && 'size' in info && (info.size ?? 0) > 0) {
      localUriCache.set(remoteUri, localUri);
      return;
    }
    // Delete any incomplete file before re-downloading
    if (info.exists) {
      await FileSystem.deleteAsync(localUri, { idempotent: true });
    }
    const result = await FileSystem.downloadAsync(remoteUri, localUri);
    if (result.status === 200) {
      localUriCache.set(remoteUri, result.uri);
    }
  } catch {
    /* non-fatal — falls back to remote URI */
  } finally {
    inFlight.delete(remoteUri);
  }
}

/** On-demand full video download — use when playback is imminent. */
export function prefetchVideoForPlayback(remoteUri: string | null | undefined): void {
  if (!remoteUri) return;
  void prefetchVideo(remoteUri);
}

/** Return the local cached URI if available, otherwise the remote URI. */
export function getLocalUri(remoteUri: string): string {
  return localUriCache.get(remoteUri) ?? remoteUri;
}

type PostMediaRef = {
  video_url?: string | null;
  video_thumbnail_url?: string | null;
  image_url?: string | null;
  user?: { avatar_url?: string | null } | null;
};

/** Prefetch thumbnails/posters only — never full MP4s (reduces Supabase egress). */
export function prefetchPostThumbnailsBatch(posts: PostMediaRef[]): void {
  const urls: string[] = [];
  for (const post of posts) {
    if (post.video_thumbnail_url) urls.push(post.video_thumbnail_url);
    if (post.image_url) urls.push(post.image_url);
    if (post.user?.avatar_url) urls.push(post.user.avatar_url);
  }
  prefetchImageBatch(urls);
}

/** Prefetch full videos only for the active playback window (default: active ± 1). */
export function prefetchActiveVideosForPlayback(
  uris: (string | null | undefined)[],
  maxCount = SMART_FEED_VIDEO_PREFETCH_MAX,
): void {
  const unique = [...new Set(uris.filter((u): u is string => !!u))].slice(0, maxCount);
  for (const uri of unique) {
    prefetchVideoForPlayback(uri);
  }
}

/**
 * @deprecated Use {@link prefetchPostThumbnailsBatch} or {@link prefetchActiveVideosForPlayback}.
 * Kept as thumbnail-only batch to avoid accidental full-video downloads.
 */
export function prefetchVideoBatch(uris: (string | null | undefined)[]): void {
  void uris;
}
