import { Image } from 'expo-image';
import { FEED_IMAGE_PREFETCH_PAGE, FEED_IMAGE_PREFETCH_RESET } from '../constants/mediaEgress';

/**
 * Caching & CDN helpers.
 *
 * Every Storage upload in this app uses a unique, timestamped filename and is
 * never overwritten (`upsert: false`). That means each public URL is immutable,
 * so both the Supabase CDN and client caches can hold it for a long time
 * without ever serving stale content — a new upload always means a new URL.
 */

/** Seconds the Supabase CDN + browsers/devices may cache an immutable object (1 year). */
export const CDN_CACHE_CONTROL_IMMUTABLE = '31536000';

/**
 * Prefetch remote images into expo-image's memory-disk cache so they paint
 * instantly when their card scrolls into view. Nulls/duplicates are skipped.
 */
const prefetchedImages = new Set<string>();

export function prefetchImageBatch(uris: (string | null | undefined)[]): void {
  const fresh = uris.filter(
    (u): u is string => !!u && u.startsWith('http') && !prefetchedImages.has(u),
  );
  if (fresh.length === 0) return;
  fresh.forEach((u) => prefetchedImages.add(u));
  void Image.prefetch(fresh, { cachePolicy: 'memory-disk' }).catch(() => {});
}

/** Collect the image URLs worth prefetching for a feed post. */
export function postImageUris(post: {
  image_url?: string | null;
  video_thumbnail_url?: string | null;
  user?: { avatar_url?: string | null } | null;
}): (string | null | undefined)[] {
  return [post.image_url, post.video_thumbnail_url, post.user?.avatar_url];
}

/** Prefetch images for the first N feed posts (photos, video posters, avatars). */
export function prefetchFeedPostsImages(
  posts: Parameters<typeof postImageUris>[0][],
  limit = FEED_IMAGE_PREFETCH_RESET,
): void {
  if (posts.length === 0) return;
  prefetchImageBatch(posts.slice(0, limit).flatMap(postImageUris));
}

/** Prefetch images for newly loaded pagination rows only. */
export function prefetchNewFeedPageImages(
  posts: Parameters<typeof postImageUris>[0][],
  limit = FEED_IMAGE_PREFETCH_PAGE,
): void {
  if (posts.length === 0) return;
  prefetchImageBatch(posts.slice(0, limit).flatMap(postImageUris));
}
