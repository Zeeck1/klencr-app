import * as FileSystem from 'expo-file-system/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { EXTRACT_VIDEO_POSTER_FROM_REMOTE_FILE } from '../constants/mediaEgress';
import { prefetchImageBatch } from './cdn';
import { getLocalUri, prefetchVideo } from './videoPrefetch';

const THUMB_CACHE_DIR = `${FileSystem.cacheDirectory ?? ''}flip_video_thumbs/`;
/** Try several offsets — avoids black intro frames. */
const THUMB_TIMES_MS = [1000, 500, 2000, 150, 0];

const thumbUriCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

let cacheDirReady = false;

async function ensureCacheDir(): Promise<void> {
  if (cacheDirReady) return;
  const info = await FileSystem.getInfoAsync(THUMB_CACHE_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(THUMB_CACHE_DIR, { intermediates: true });
  }
  cacheDirReady = true;
}

function cacheFilename(videoUrl: string): string {
  const base = videoUrl.split('/').pop()?.split('?')[0] ?? 'video';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) + '.jpg';
}

async function readCachedThumb(videoUrl: string): Promise<string | null> {
  await ensureCacheDir();
  const localUri = `${THUMB_CACHE_DIR}${cacheFilename(videoUrl)}`;
  const info = await FileSystem.getInfoAsync(localUri);
  if (info.exists && 'size' in info && (info.size ?? 0) > 0) {
    thumbUriCache.set(videoUrl, localUri);
    return localUri;
  }
  return null;
}

async function generateThumb(sourceUri: string): Promise<string | null> {
  for (const time of THUMB_TIMES_MS) {
    try {
      const { uri } = await VideoThumbnails.getThumbnailAsync(sourceUri, {
        time,
        quality: 0.88,
      });
      if (uri) return uri;
    } catch {
      /* try next offset */
    }
  }
  return null;
}

/** Extract a poster frame from a local or remote video file (upload / AI vision). */
export async function generateLocalVideoThumbnail(localVideoUri: string): Promise<string | null> {
  if (!localVideoUri) return null;
  if (/^https?:\/\//i.test(localVideoUri)) {
    const cached = await readCachedThumb(localVideoUri);
    if (cached) return cached;
    try {
      await prefetchVideo(localVideoUri);
    } catch {
      /* best-effort prefetch */
    }
    const localVideo = getLocalUri(localVideoUri);
    let generated = await generateThumb(localVideo);
    if (!generated && localVideo !== localVideoUri) {
      generated = await generateThumb(localVideoUri);
    }
    if (generated) {
      try {
        await ensureCacheDir();
        const dest = `${THUMB_CACHE_DIR}${cacheFilename(localVideoUri)}`;
        await FileSystem.copyAsync({ from: generated, to: dest });
        thumbUriCache.set(localVideoUri, dest);
        return dest;
      } catch {
        return generated;
      }
    }
    return null;
  }
  return generateThumb(localVideoUri);
}

async function generateFromVideoUrl(videoUrl: string): Promise<string | null> {
  if (!EXTRACT_VIDEO_POSTER_FROM_REMOTE_FILE) return null;
  await prefetchVideo(videoUrl);
  const localVideo = getLocalUri(videoUrl);

  let generated = await generateThumb(localVideo);
  if (!generated && localVideo !== videoUrl) {
    generated = await generateThumb(videoUrl);
  }
  return generated;
}

/**
 * Returns a poster frame for a video — prefers stored video thumbnail URL,
 * otherwise extracts a frame from the video file (never uses post image_url).
 */
export async function resolveVideoPosterUri(
  videoUrl: string,
  storedThumbnailUrl?: string | null,
): Promise<string | null> {
  if (storedThumbnailUrl) return storedThumbnailUrl;
  if (!videoUrl) return null;

  const mem = thumbUriCache.get(videoUrl);
  if (mem) return mem;

  const existing = inFlight.get(videoUrl);
  if (existing) return existing;

  const task = (async () => {
    const cached = await readCachedThumb(videoUrl);
    if (cached) return cached;

    const generated = await generateFromVideoUrl(videoUrl);
    if (!generated) return null;

    try {
      await ensureCacheDir();
      const dest = `${THUMB_CACHE_DIR}${cacheFilename(videoUrl)}`;
      await FileSystem.copyAsync({ from: generated, to: dest });
      thumbUriCache.set(videoUrl, dest);
      return dest;
    } catch {
      thumbUriCache.set(videoUrl, generated);
      return generated;
    }
  })();

  inFlight.set(videoUrl, task);
  try {
    return await task;
  } finally {
    inFlight.delete(videoUrl);
  }
}

/** Warm poster cache — uses stored thumbnail URL when available; never downloads full MP4 by default. */
export function prefetchVideoPoster(
  videoUrl: string | null | undefined,
  storedThumbnailUrl?: string | null,
): void {
  if (storedThumbnailUrl) {
    prefetchImageBatch([storedThumbnailUrl]);
    return;
  }
  if (!videoUrl || !EXTRACT_VIDEO_POSTER_FROM_REMOTE_FILE) return;
  void resolveVideoPosterUri(videoUrl, null).catch(() => {});
}
