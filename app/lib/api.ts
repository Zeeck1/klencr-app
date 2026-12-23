import { supabase } from './supabase';
import * as FileSystem from 'expo-file-system/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { decode } from 'base64-arraybuffer';
import { CDN_CACHE_CONTROL_IMMUTABLE } from './cdn';
import { cachedQuery, invalidateQueryCache, invalidateQueryCachePrefix } from './queryCache';
import { compressForUpload, cleanupCompressedUri } from './compressMedia';
import { moderateLocalImageUri } from './mediaModeration';
import { sanitizeClientErrorMessage } from './aiAnswerErrors';
import {
  defaultSmartfeedNormalAiQuota,
  type SmartfeedNormalAiQuota,
} from '../constants/smartfeedNormalAiQuota';
import {
  defaultAiStudioDailyQuota,
  type AiStudioDailyQuota,
} from '../constants/aiStudioDailyQuota';
import { getBlockedPeerIdsForUser } from './chatService';
import {
  QUESTION_VIDEOS_BUCKET,
  QUESTION_VIDEO_THUMBNAILS_BUCKET,
  PREMIUM_DAILY_VIDEO_LIMIT,
} from '../constants/video';
import type {
  QuestionWithAnswers,
  Comment,
  ReactionCounts,
  User,
  PostVisibility,
  OpenRouterUsageLog,
  OpenRouterUsageSummary,
  PremiumAiBillableUsage,
} from '../types/database';
import { reactionEmoji, type AiModelName } from '../types/models';
import { SocialLabels } from '../constants/socialLabels';

/** Hide posts from users blocked in either direction. */
async function filterBlockedAuthors<T extends { user_id: string }>(
  posts: T[],
  viewerId: string | undefined,
): Promise<T[]> {
  if (!viewerId || posts.length === 0) return posts;
  const blocked = await getBlockedPeerIdsForUser(viewerId);
  if (blocked.size === 0) return posts;
  return posts.filter((p) => !blocked.has(p.user_id));
}

/** Supabase Storage bucket for profile header cover images (see migration `016_profile_background_avatar.sql`). */
export const PROFILE_BACKGROUNDS_BUCKET = 'profile-backgrounds' as const;
/** Supabase Storage bucket for profile avatar images (see migration `021_profile_bio_tags_avatar.sql`). */
export const AVATARS_BUCKET = 'avatars' as const;

function sanitize(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();
}

export async function uploadQuestionImage(localUri: string, userId: string): Promise<string> {
  const compressed = await compressForUpload(localUri, 'questionImage');
  const jpegUri = compressed.uri;
  await moderateLocalImageUri(jpegUri, 'image/jpeg');

  const filename = `${userId}/${Date.now()}.jpg`;

  const base64 = await FileSystem.readAsStringAsync(jpegUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from('question-images')
    .upload(filename, decode(base64), {
      contentType: 'image/jpeg',
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Image upload failed: ${error.message}`);

  const { data } = supabase.storage.from('question-images').getPublicUrl(filename);
  await cleanupCompressedUri(jpegUri, localUri);
  return data.publicUrl;
}

/** Upload a video clip to Storage (`question-videos` bucket). */
export async function uploadQuestionVideo(
  localUri: string,
  userId: string,
  opts: { mimeType: string; fileExtension: string; compressed?: boolean },
): Promise<string> {
  let uploadUri = localUri;
  let contentType = opts.mimeType || 'video/mp4';
  let ext = opts.fileExtension.replace(/^\./, '') || 'mp4';

  if (!opts.compressed) {
    const compressed = await compressForUpload(localUri, 'video');
    uploadUri = compressed.uri;
    contentType = compressed.mimeType;
    ext = compressed.fileExtension;
  }

  const filename = `${userId}/${Date.now()}.${ext}`;

  const base64 = await FileSystem.readAsStringAsync(uploadUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from(QUESTION_VIDEOS_BUCKET)
    .upload(filename, decode(base64), {
      contentType,
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Video upload failed: ${error.message}`);

  const { data } = supabase.storage.from(QUESTION_VIDEOS_BUCKET).getPublicUrl(filename);
  await cleanupCompressedUri(uploadUri, localUri);
  return data.publicUrl;
}

/** Upload a JPEG poster frame for a video (`question-video-thumbnails` bucket). */
export async function uploadQuestionVideoThumbnail(localUri: string, userId: string): Promise<string> {
  const compressed = await compressForUpload(localUri, 'videoThumbnail');
  const jpegUri = compressed.uri;
  await moderateLocalImageUri(jpegUri, 'image/jpeg');

  const filename = `${userId}/${Date.now()}-thumb.jpg`;

  const base64 = await FileSystem.readAsStringAsync(jpegUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from(QUESTION_VIDEO_THUMBNAILS_BUCKET)
    .upload(filename, decode(base64), {
      contentType: 'image/jpeg',
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Video thumbnail upload failed: ${error.message}`);

  const { data } = supabase.storage.from(QUESTION_VIDEO_THUMBNAILS_BUCKET).getPublicUrl(filename);
  await cleanupCompressedUri(jpegUri, localUri);
  return data.publicUrl;
}

/** Pro daily video posts used today (UTC calendar day). */
export async function getDailyVideoPostCount(
  dailyCap = PREMIUM_DAILY_VIDEO_LIMIT,
): Promise<number> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return 0;

  const now = new Date();
  const startUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  ).toISOString();

  const { count, error } = await supabase
    .from('questions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', session.user.id)
    .not('video_url', 'is', null)
    .gte('created_at', startUtc);

  if (error) {
    console.warn('getDailyVideoPostCount:', error.message);
    return 0;
  }
  return Math.min(count ?? 0, dailyCap + 1);
}

/** Smart Feed posts using Normal AI today (UTC day, server-configured via `app_settings`). */
export async function getSmartfeedNormalAiQuota(): Promise<SmartfeedNormalAiQuota> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return defaultSmartfeedNormalAiQuota();

  const { data, error } = await supabase.rpc('get_my_smartfeed_normal_ai_quota');
  if (error) {
    console.warn('getSmartfeedNormalAiQuota:', error.message);
    return defaultSmartfeedNormalAiQuota();
  }

  const row = data as {
    used?: number;
    limit?: number;
    window_days?: number;
    remaining?: number;
  } | null;

  const limit =
    typeof row?.limit === 'number' && Number.isFinite(row.limit)
      ? Math.max(0, Math.floor(row.limit))
      : defaultSmartfeedNormalAiQuota().limit;
  const window_days =
    typeof row?.window_days === 'number' && Number.isFinite(row.window_days)
      ? Math.max(1, Math.floor(row.window_days))
      : defaultSmartfeedNormalAiQuota().window_days;
  const used =
    typeof row?.used === 'number' && Number.isFinite(row.used)
      ? Math.max(0, Math.floor(row.used))
      : 0;
  const remaining =
    typeof row?.remaining === 'number' && Number.isFinite(row.remaining)
      ? Math.max(0, Math.floor(row.remaining))
      : Math.max(0, limit - used);

  return { used, limit, window_days, remaining };
}

/** AI Studio messages sent today (UTC day). Limit from `app_settings` for free users. */
export async function getAiStudioDailyQuota(isPremium = false): Promise<AiStudioDailyQuota> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return defaultAiStudioDailyQuota(isPremium);

  const { data, error } = await supabase.rpc('get_my_ai_studio_daily_quota');
  if (error) {
    console.warn('getAiStudioDailyQuota:', error.message);
    return defaultAiStudioDailyQuota(isPremium);
  }

  const row = data as {
    used?: number;
    limit?: number;
    remaining?: number;
    is_premium?: boolean;
  } | null;

  const limit =
    typeof row?.limit === 'number' && Number.isFinite(row.limit)
      ? Math.max(0, Math.floor(row.limit))
      : defaultAiStudioDailyQuota(isPremium).limit;
  const used =
    typeof row?.used === 'number' && Number.isFinite(row.used)
      ? Math.max(0, Math.floor(row.used))
      : 0;
  const remaining =
    typeof row?.remaining === 'number' && Number.isFinite(row.remaining)
      ? Math.max(0, Math.floor(row.remaining))
      : Math.max(0, limit - used);

  return {
    used,
    limit,
    remaining,
    is_premium: row?.is_premium === true || isPremium,
  };
}

/** Remove every object under `{userId}/` so uploads never reuse the same public URL (avoids stale CDN / expo-image cache). */
async function removeUserPrefixFromVideoBucket(userId: string, prefix: string): Promise<void> {
  const videoBucket = supabase.storage.from(QUESTION_VIDEOS_BUCKET);
  const { data: videoFiles, error: videoErr } = await videoBucket.list(userId, { limit: 1_000 });
  if (!videoErr && videoFiles?.length) {
    const paths = videoFiles
      .filter((f) => f.name && f.name.startsWith(prefix))
      .map((f) => `${userId}/${f.name}`);
    if (paths.length) await videoBucket.remove(paths);
  }
}

/** Remove all existing cover objects for a user so new uploads always replace cleanly. */
export async function removeProfileBackgroundFromStorage(userId: string): Promise<void> {
  const bucket = supabase.storage.from(PROFILE_BACKGROUNDS_BUCKET);
  const legacy = [`${userId}/cover.jpg`, `${userId}/cover.png`, `${userId}/cover.webp`];
  await bucket.remove(legacy);

  const { data: files, error } = await bucket.list(userId, { limit: 1_000 });
  if (!error && files?.length) {
    const paths = files.filter((f) => f.name).map((f) => `${userId}/${f.name}`);
    if (paths.length) await bucket.remove(paths);
  }

  // Also clean up any previous Live Photo / video cover uploaded under `question-videos`.
  await removeUserPrefixFromVideoBucket(userId, 'cover-');
}

/** Upload profile header background; unique path per upload so the public URL always changes. */
export async function uploadProfileBackgroundImage(
  localUri: string,
  userId: string,
  sourceMimeType?: string | null,
): Promise<string> {
  await removeProfileBackgroundFromStorage(userId);

  const compressed = await compressForUpload(localUri, 'profileBackground', { sourceMimeType });
  const uploadUri = compressed.uri;
  const contentType = compressed.mimeType || 'image/jpeg';
  const ext = compressed.fileExtension.replace(/^\./, '') || 'jpg';
  const filename = `${userId}/cover-${Date.now()}.${ext}`;

  const base64 = await FileSystem.readAsStringAsync(uploadUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from(PROFILE_BACKGROUNDS_BUCKET)
    .upload(filename, decode(base64), {
      contentType,
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Background upload failed: ${error.message}`);

  const { data } = supabase.storage.from(PROFILE_BACKGROUNDS_BUCKET).getPublicUrl(filename);
  await cleanupCompressedUri(uploadUri, localUri);
  return data.publicUrl;
}

/** Upload a Live Photo paired motion clip or short video as a looping profile cover. */
export async function uploadProfileBackgroundVideo(localUri: string, userId: string): Promise<string> {
  await removeProfileBackgroundFromStorage(userId);

  const compressed = await compressForUpload(localUri, 'video');
  const uploadUri = compressed.uri;
  const contentType = compressed.mimeType || 'video/mp4';
  const ext = compressed.fileExtension.replace(/^\./, '') || 'mp4';
  const filename = `${userId}/cover-${Date.now()}.${ext}`;

  const base64 = await FileSystem.readAsStringAsync(uploadUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from(QUESTION_VIDEOS_BUCKET)
    .upload(filename, decode(base64), {
      contentType,
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Live background upload failed: ${error.message}`);

  const { data } = supabase.storage.from(QUESTION_VIDEOS_BUCKET).getPublicUrl(filename);
  await cleanupCompressedUri(uploadUri, localUri);
  return data.publicUrl;
}

/** Remove all existing avatar objects for a user so new uploads always get a fresh public URL. */
export async function removeUserAvatarsFromStorage(userId: string): Promise<void> {
  const bucket = supabase.storage.from(AVATARS_BUCKET);
  const { data: files, error } = await bucket.list(userId, { limit: 1_000 });
  if (!error && files?.length) {
    const paths = files.filter((f) => f.name).map((f) => `${userId}/${f.name}`);
    if (paths.length) await bucket.remove(paths);
  }

  // Also clean up any previous Live Photo / video avatar uploaded under `question-videos`.
  await removeUserPrefixFromVideoBucket(userId, 'avatar-');
}

/** Upload a user avatar image (including animated WebP); returns the new public URL. */
export async function uploadUserAvatarImage(
  localUri: string,
  userId: string,
  sourceMimeType?: string | null,
): Promise<string> {
  await removeUserAvatarsFromStorage(userId);

  const compressed = await compressForUpload(localUri, 'avatar', { sourceMimeType });
  const uploadUri = compressed.uri;
  const contentType = compressed.mimeType || 'image/jpeg';
  const ext = compressed.fileExtension.replace(/^\./, '') || 'jpg';
  const filename = `${userId}/avatar-${Date.now()}.${ext}`;

  const base64 = await FileSystem.readAsStringAsync(uploadUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(filename, decode(base64), {
      contentType,
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (error) throw new Error(`Avatar upload failed: ${error.message}`);

  const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(filename);
  await cleanupCompressedUri(uploadUri, localUri);
  return data.publicUrl;
}

/**
 * Upload a Live Photo paired clip or short video as a profile avatar.
 * Also uploads a matching JPEG poster in `avatars` and tags it with `?live=<ext>` so
 * compact feed/chat `<Image>` surfaces still paint immediately without native video views.
 */
export async function uploadUserAvatarVideo(
  localUri: string,
  userId: string,
  stillImageUri?: string | null,
): Promise<string> {
  await removeUserAvatarsFromStorage(userId);

  const compressed = await compressForUpload(localUri, 'video');
  const uploadUri = compressed.uri;
  const contentType = compressed.mimeType || 'video/mp4';
  const ext = compressed.fileExtension.replace(/^\./, '') || 'mp4';
  const ts = Date.now();
  const videoPath = `${userId}/avatar-${ts}.${ext}`;

  const base64 = await FileSystem.readAsStringAsync(uploadUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error: videoError } = await supabase.storage
    .from(QUESTION_VIDEOS_BUCKET)
    .upload(videoPath, decode(base64), {
      contentType,
      upsert: false,
      cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
    });

  if (videoError) throw new Error(`Live avatar upload failed: ${videoError.message}`);

  let posterPublicUrl: string | null = null;
  try {
    let rawPosterUri = stillImageUri ?? null;
    let generatedThumb = false;
    if (!rawPosterUri) {
      const thumb = await VideoThumbnails.getThumbnailAsync(uploadUri, { time: 0 });
      rawPosterUri = thumb.uri;
      generatedThumb = true;
    }
    if (rawPosterUri) {
      const posterCompressed = await compressForUpload(rawPosterUri, 'avatar');
      const posterPath = `${userId}/avatar-${ts}.jpg`;
      const posterBase64 = await FileSystem.readAsStringAsync(posterCompressed.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const { error: posterError } = await supabase.storage
        .from(AVATARS_BUCKET)
        .upload(posterPath, decode(posterBase64), {
          contentType: 'image/jpeg',
          upsert: false,
          cacheControl: CDN_CACHE_CONTROL_IMMUTABLE,
        });
      if (!posterError) {
        posterPublicUrl = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(posterPath).data.publicUrl;
      }
      await cleanupCompressedUri(posterCompressed.uri, rawPosterUri);
      if (generatedThumb) {
        await FileSystem.deleteAsync(rawPosterUri, { idempotent: true }).catch(() => {});
      }
    }
  } catch {
    // Fall back to direct video URL if poster generation fails.
  }

  await cleanupCompressedUri(uploadUri, localUri);

  if (posterPublicUrl) {
    return `${posterPublicUrl}?live=${ext}`;
  }
  return supabase.storage.from(QUESTION_VIDEOS_BUCKET).getPublicUrl(videoPath).data.publicUrl;
}

/** Extracts a user-facing error message from a Supabase Edge Function invocation error. */
async function extractEdgeFunctionErrorMessage(error: {
  message?: string;
  context?: unknown;
}): Promise<string> {
  let realMessage = error.message || 'Request failed. Please try again.';
  try {
    const ctx = error.context as
      | {
          clone?: () => { text?: () => Promise<string>; json?: () => Promise<any> };
          text?: () => Promise<string>;
          json?: () => Promise<any>;
        }
      | undefined;
    if (ctx) {
      const readable = typeof ctx.clone === 'function' ? ctx.clone() : ctx;
      if (typeof readable.text === 'function') {
        const rawText = (await readable.text()).trim();
        if (rawText) {
          try {
            const body = JSON.parse(rawText);
            if (typeof body?.error === 'string' && body.error.trim()) {
              realMessage = body.error;
            } else if (typeof body?.message === 'string' && body.message.trim()) {
              realMessage = body.message;
            }
          } catch {
            if (rawText.length <= 240 && !rawText.startsWith('<')) {
              realMessage = rawText;
            }
          }
        }
      } else if (typeof readable.json === 'function') {
        const body = await readable.json();
        if (typeof body?.error === 'string' && body.error.trim()) {
          realMessage = body.error;
        }
      }
    }
  } catch {
    // couldn't parse — use the original message
  }
  return sanitizeClientErrorMessage(realMessage);
}

export async function askAi(
  questionText: string,
  imageUrl?: string | null,
  options?: {
    /** AI models the user has selected. Must contain at least one. Defaults to all four on the server. */
    models?: string[];
    /** Optional custom instruction (system prompt) to focus the AI response. */
    instruction?: string | null;
    videoUrl?: string | null;
    videoThumbnailUrl?: string | null;
    videoDurationSec?: number | null;
    /** Where the ask originated: AI Studio (`chat`) or Smart Feed post upload (`smartfeed`). */
    source?: 'chat' | 'smartfeed';
    /** When true, server runs Serper web search and injects results into the AI prompt. */
    webSearch?: boolean;
    /** Pro-only: `latest` uses flagship OpenRouter models; defaults to `normal`. */
    modelTier?: 'normal' | 'latest';
    /** Free users with media: number of rewarded ads watched (1 per selected model). */
    rewardedAdCount?: number;
  },
): Promise<{
  questionId: string;
  modelSlugs?: Partial<Record<string, string>>;
}> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const sanitized = sanitize(questionText);
  const hasVideo = Boolean(options?.videoUrl);
  const hasImage = Boolean(imageUrl);
  const hasMedia = hasImage || hasVideo;

  if (options?.models && options.models.length === 0) {
    throw new Error('Pick at least one AI model to ask.');
  }

  const { data, error } = await supabase.functions.invoke('ask-ai', {
    body: {
      question: sanitized,
      imageUrl: imageUrl ?? null,
      videoUrl: options?.videoUrl ?? null,
      videoThumbnailUrl: options?.videoThumbnailUrl ?? null,
      videoDurationSec: options?.videoDurationSec ?? null,
      ...(options?.models ? { models: options.models } : {}),
      ...(options?.instruction ? { instruction: options.instruction } : {}),
      ...(options?.source ? { source: options.source } : {}),
      ...(options?.webSearch ? { webSearch: true } : {}),
      ...(options?.modelTier ? { modelTier: options.modelTier } : {}),
      ...(options?.rewardedAdCount != null && options.rewardedAdCount > 0
        ? { rewardedAdCount: options.rewardedAdCount }
        : {}),
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionErrorMessage(error));
  }

  return data;
}

async function getFollowingIdSet(
  followerId: string,
  candidateFollowingIds: string[],
): Promise<Set<string>> {
  const unique = [...new Set(candidateFollowingIds.filter(Boolean))];
  if (unique.length === 0) return new Set();

  const { data, error } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', followerId)
    .in('following_id', unique);

  if (error) throw error;
  return new Set((data ?? []).map((r: { following_id: string }) => r.following_id));
}

async function getSavedPostIdSet(userId: string, postIds: string[]): Promise<Set<string>> {
  const unique = [...new Set(postIds.filter(Boolean))];
  if (unique.length === 0) return new Set();

  const { data, error } = await supabase
    .from('saved_posts')
    .select('post_id')
    .eq('user_id', userId)
    .in('post_id', unique);

  if (error) throw error;
  return new Set((data ?? []).map((r: { post_id: string }) => r.post_id));
}

function normalizeSearchQuery(raw: string): string {
  return raw
    .trim()
    .replace(/%/g, '')
    .replace(/_/g, '')
    .slice(0, 80);
}

export type SearchUserRow = Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'>;

export async function searchUsers(searchQuery: string, limit = 25): Promise<SearchUserRow[]> {
  const q = normalizeSearchQuery(searchQuery);
  if (q.length < 2) return [];

  const { data, error } = await supabase
    .from('users')
    .select('id, display_name, avatar_url, is_premium')
    .ilike('display_name', `%${q}%`)
    .order('display_name', { ascending: true })
    .limit(limit);

  if (error) throw error;
  return (data ?? []) as SearchUserRow[];
}

async function enrichQuestionsToFeedPosts(
  posts: any[],
  currentUserId: string | undefined,
): Promise<QuestionWithAnswers[]> {
  if (posts.length === 0) return [];

  const authorIds = posts.map((p: { user_id: string }) => p.user_id);
  const postIds = posts.map((p: { id: string }) => p.id);
  const followingSet =
    currentUserId && authorIds.length > 0
      ? await getFollowingIdSet(currentUserId, authorIds)
      : new Set<string>();
  const savedSet =
    currentUserId && postIds.length > 0
      ? await getSavedPostIdSet(currentUserId, postIds)
      : new Set<string>();

  return Promise.all(
    posts.map(async (post: any) => {
      const counts = await getReactionCounts(post.id);
      const commentCount = await getCommentCount(post.id);
      const userReaction = currentUserId
        ? await getUserReaction(post.id, currentUserId)
        : null;

      const isOwnPost = Boolean(currentUserId && post.user_id === currentUserId);
      const user =
        post.user && currentUserId && !isOwnPost
          ? { ...post.user, is_following: followingSet.has(post.user_id) }
          : post.user;

      return {
        ...post,
        user,
        reaction_counts: counts,
        comment_count: commentCount,
        user_reaction: userReaction,
        user_saved: currentUserId ? savedSet.has(post.id) : false,
      } as QuestionWithAnswers;
    }),
  );
}

export async function searchPosts(searchQuery: string, limit = 25): Promise<QuestionWithAnswers[]> {
  const q = normalizeSearchQuery(searchQuery);
  if (q.length < 2) return [];

  const { data: { session } } = await supabase.auth.getSession();
  const currentUserId = session?.user?.id;

  const { data: idRows, error: rpcError } = await supabase.rpc('search_published_post_ids', {
    p_query: q,
    p_limit: limit,
  });

  if (rpcError) throw rpcError;

  const ids = (idRows ?? [])
    .map((row: { id: string }) => row.id)
    .filter((id: string): id is string => Boolean(id));
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('questions')
    .select(`
      *,
      user:users!questions_user_id_fkey(id, display_name, avatar_url, is_premium),
      ai_answers(*)
    `)
    .in('id', ids);

  if (error) throw error;

  type QuestionRow = { id: string };
  const byId = new Map<string, QuestionRow>(
    (data ?? []).map((post: QuestionRow) => [post.id, post]),
  );
  const ordered = ids
    .map((id: string) => byId.get(id))
    .filter((post: QuestionRow | undefined): post is QuestionRow => post != null);
  const enriched = await enrichQuestionsToFeedPosts(ordered, currentUserId);
  return filterBlockedAuthors(enriched, currentUserId);
}

/**
 * Top published **public** posts by reactions received this calendar month (Southeast Asia time).
 * Order matches ranking (1st, 2nd, …). Requires migrations `025_leaderboard_public_reactions.sql`, `033_leaderboard_monthly.sql`, `034_leaderboard_sea_timezone.sql`.
 */
export type UserTopAiModel = {
  ai_model: 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'klencr';
  usage_count: number;
};

/** Returns the top N most-used AI models for a user from `user_ai_model_usage`. */
export async function fetchUserTopAiModels(
  userId: string,
  limit = 3,
): Promise<UserTopAiModel[]> {
  if (!userId) return [];
  return cachedQuery(`top_ai_models:${userId}:${limit}`, 30_000, async () => {
    const { data, error } = await supabase.rpc('get_user_top_ai_models', {
      p_user_id: userId,
      p_limit: limit,
    });
    if (error || !Array.isArray(data)) return [];
    return data
      .filter(
        (row): row is { ai_model: UserTopAiModel['ai_model']; usage_count: number | string } =>
          Boolean(row?.ai_model) && Number(row?.usage_count ?? 0) > 0,
      )
      .map((row) => ({
        ai_model: row.ai_model,
        usage_count: Number(row.usage_count),
      }));
  });
}

export async function fetchLeaderboardPosts(limit = 3): Promise<QuestionWithAnswers[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  return cachedQuery(`leaderboard:${safeLimit}`, 30_000, async () => {
    const { data: rows, error } = await supabase.rpc('get_leaderboard_public_posts', {
      p_limit: safeLimit,
    });
    if (error) throw error;
    const list = (rows ?? []) as { post_id: string; reaction_total: number }[];
    if (list.length === 0) return [];

    const ids = list.map((r) => r.post_id);
    const fetched = await Promise.all(ids.map((id) => fetchPostById(id)));
    const map = new Map(
      fetched.filter(Boolean).map((p) => [(p as QuestionWithAnswers).id, p as QuestionWithAnswers]),
    );
    return ids.map((id) => map.get(id)).filter((x): x is QuestionWithAnswers => x != null);
  });
}

export async function fetchPostById(postId: string): Promise<QuestionWithAnswers | null> {
  return cachedQuery(`post:${postId}`, 15_000, async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const currentUserId = session?.user?.id;

    const { data, error } = await supabase
      .from('questions')
      .select(`
        *,
        user:users!questions_user_id_fkey(id, display_name, avatar_url, is_premium),
        ai_answers(*)
      `)
      .eq('id', postId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    if (currentUserId && data.user_id) {
      const blocked = await getBlockedPeerIdsForUser(currentUserId);
      if (blocked.has(data.user_id)) return null;
    }

    const [enriched] = await enrichQuestionsToFeedPosts([data], currentUserId);
    return enriched ?? null;
  });
}

export async function fetchFeed(
  page: number = 0,
  limit: number = 20,
  userId?: string | null,
  followingOnly: boolean = false,
): Promise<QuestionWithAnswers[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const currentUserId = session?.user?.id;

  let query = supabase
    .from('questions')
    .select(`
      *,
      user:users!questions_user_id_fkey(id, display_name, avatar_url, is_premium),
      ai_answers(*)
    `)
    .eq('is_published', true)
    .order('created_at', { ascending: false })
    .range(page * limit, (page + 1) * limit - 1);

  if (userId) {
    query = query.eq('user_id', userId);
  }

  if (followingOnly && currentUserId) {
    const { data: followedUsers } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', currentUserId);

    const ids = followedUsers?.map((f) => f.following_id) ?? [];
    if (ids.length === 0) return [];
    query = query.in('user_id', ids);
  }

  const { data, error } = await query;
  if (error) throw error;

  const enriched = await enrichQuestionsToFeedPosts(data ?? [], currentUserId);
  const filtered = await filterBlockedAuthors(enriched, currentUserId);
  Object.defineProperty(filtered, '_rawPageCount', {
    value: (data ?? []).length,
    enumerable: false,
  });
  return filtered;
}

export async function fetchSavedPosts(
  profileUserId: string,
  page: number = 0,
  limit: number = 50,
): Promise<QuestionWithAnswers[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const currentUserId = session?.user?.id;
  if (!currentUserId) return [];

  if (profileUserId !== currentUserId) {
    const { data: owner, error: ownerError } = await supabase
      .from('users')
      .select('saved_posts_hidden')
      .eq('id', profileUserId)
      .maybeSingle();
    if (ownerError) throw ownerError;
    if (owner?.saved_posts_hidden) return [];
  }

  const { data: saves, error: savesError } = await supabase
    .from('saved_posts')
    .select('post_id, created_at')
    .eq('user_id', profileUserId)
    .order('created_at', { ascending: false })
    .range(page * limit, (page + 1) * limit - 1);

  if (savesError) throw savesError;
  if (!saves?.length) return [];

  const orderedIds = saves.map((row: { post_id: string }) => row.post_id);

  const { data: questions, error: questionsError } = await supabase
    .from('questions')
    .select(`
      *,
      user:users!questions_user_id_fkey(id, display_name, avatar_url, is_premium),
      ai_answers(*)
    `)
    .in('id', orderedIds)
    .eq('is_published', true);

  if (questionsError) throw questionsError;

  const byId = new Map((questions ?? []).map((q: { id: string }) => [q.id, q]));
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  const enriched = await enrichQuestionsToFeedPosts(ordered, currentUserId);
  return filterBlockedAuthors(enriched, currentUserId);
}

export async function savePost(postId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase.from('saved_posts').insert({
    user_id: session.user.id,
    post_id: postId,
  });

  if (error && error.code !== '23505') throw error;
}

export async function unsavePost(postId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('saved_posts')
    .delete()
    .eq('user_id', session.user.id)
    .eq('post_id', postId);

  if (error) throw error;
}

export type ReactorRow = Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'> & {
  reaction_type: 'funny' | 'smart' | 'god';
  reacted_at: string;
};

/**
 * Most recent reactors for a post.
 * @param limit Defaults to 25; use 5 for a compact avatar stack and a larger value for the "see all" list.
 */
export async function getReactionUsers(
  postId: string,
  limit: number = 25,
): Promise<ReactorRow[]> {
  const { data, error } = await supabase
    .from('reactions')
    .select('reaction_type, created_at, user:users!reactions_user_id_fkey(id, display_name, avatar_url, is_premium)')
    .eq('post_id', postId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? [])
    .filter((r: any) => r.user)
    .map((r: any) => ({
      id: r.user.id,
      display_name: r.user.display_name,
      avatar_url: r.user.avatar_url,
      is_premium: !!r.user.is_premium,
      reaction_type: r.reaction_type,
      reacted_at: r.created_at,
    }));
}

export type CollectorRow = Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'> & {
  collected_at: string;
};

/** Users who collected a post — post author only (via RPC). */
export async function getPostCollectors(postId: string): Promise<CollectorRow[]> {
  const { data, error } = await supabase.rpc('get_post_collectors_for_owner', {
    p_post_id: postId,
  });

  if (error) throw error;

  return (data ?? []).map((row: {
    user_id: string;
    display_name: string | null;
    avatar_url: string | null;
    is_premium: boolean;
    collected_at: string;
  }) => ({
    id: row.user_id,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    is_premium: !!row.is_premium,
    collected_at: row.collected_at,
  }));
}

export async function setPostReactionsHidden(postId: string, hidden: boolean): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('questions')
    .update({ reactions_hidden: hidden })
    .eq('id', postId)
    .eq('user_id', session.user.id);

  if (error) throw error;
}

export async function getReactionCounts(postId: string): Promise<ReactionCounts> {
  return cachedQuery(`reaction_counts:${postId}`, 10_000, async () => {
    const { data } = await supabase
      .from('reactions')
      .select('reaction_type')
      .eq('post_id', postId);

    const counts: ReactionCounts = { funny: 0, smart: 0, god: 0 };
    data?.forEach((r: any) => {
      if (r.reaction_type in counts) {
        counts[r.reaction_type as keyof ReactionCounts]++;
      }
    });
    return counts;
  });
}

async function getCommentCount(postId: string): Promise<number> {
  const { count } = await supabase
    .from('comments')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId);

  return count ?? 0;
}

async function getUserReaction(
  postId: string,
  userId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('reactions')
    .select('reaction_type')
    .eq('post_id', postId)
    .eq('user_id', userId)
    .single();

  return data?.reaction_type ?? null;
}

const REACTION_TYPES = new Set(['funny', 'smart', 'god']);

function normalizeReactionType(value: string): 'funny' | 'smart' | 'god' | null {
  return REACTION_TYPES.has(value) ? (value as 'funny' | 'smart' | 'god') : null;
}

export async function toggleReaction(
  postId: string,
  reactionType: string,
): Promise<void> {
  invalidateQueryCache(`reaction_counts:${postId}`);
  invalidateQueryCache(`post:${postId}`);
  invalidateQueryCachePrefix('leaderboard:');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const userId = session.user.id;

  const { data: existing } = await supabase
    .from('reactions')
    .select('id, reaction_type')
    .eq('post_id', postId)
    .eq('user_id', userId)
    .single();

  if (existing) {
    await supabase.from('reactions').delete().eq('id', existing.id);
    if (existing.reaction_type === reactionType) return;
  }

  await supabase.from('reactions').insert({
    post_id: postId,
    user_id: userId,
    reaction_type: reactionType,
  });

  const { data: post } = await supabase
    .from('questions')
    .select('user_id')
    .eq('id', postId)
    .single();

  if (post && post.user_id !== userId) {
    const { data: currentUser } = await supabase
      .from('users')
      .select('display_name')
      .eq('id', userId)
      .single();

    const reactionKind = normalizeReactionType(reactionType);
    const emoji = reactionEmoji(reactionKind);
    const actor = currentUser?.display_name ?? 'Someone';
    const message = emoji
      ? `${actor} reacted ${emoji} to your post`
      : `${actor} reacted to your post`;

    await supabase.from('notifications').insert({
      user_id: post.user_id,
      type: 'reaction',
      message,
      post_id: postId,
      actor_id: userId,
      reaction_type: reactionKind,
    });
  }
}

export async function addComment(
  postId: string,
  commentText: string,
  options?: { parentId?: string | null },
): Promise<Comment> {
  invalidateQueryCache(`comments:${postId}`);
  invalidateQueryCache(`post:${postId}`);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const sanitized = sanitize(commentText);
  if (!sanitized) throw new Error('Advice cannot be empty');

  const parentId = options?.parentId?.trim() || null;

  const { data, error } = await supabase
    .from('comments')
    .insert({
      post_id: postId,
      user_id: session.user.id,
      comment_text: sanitized,
      ...(parentId ? { parent_id: parentId } : {}),
    })
    .select('*, user:users!comments_user_id_fkey(id, display_name, avatar_url, is_premium)')
    .single();

  if (error) throw error;

  const { data: currentUser } = await supabase
    .from('users')
    .select('display_name')
    .eq('id', session.user.id)
    .single();

  const actorLabel = currentUser?.display_name ?? 'Someone';

  const { data: post } = await supabase
    .from('questions')
    .select('user_id')
    .eq('id', postId)
    .single();

  if (parentId) {
    const { data: parentRow } = await supabase
      .from('comments')
      .select('user_id')
      .eq('id', parentId)
      .single();

    if (parentRow && parentRow.user_id !== session.user.id) {
      await supabase.from('notifications').insert({
        user_id: parentRow.user_id,
        type: 'comment',
        message: `${actorLabel} replied to your advice`,
        post_id: postId,
        actor_id: session.user.id,
      });
    }
  } else if (post && post.user_id !== session.user.id) {
    await supabase.from('notifications').insert({
      user_id: post.user_id,
      type: 'comment',
      message: `${actorLabel} left advice on your post`,
      post_id: postId,
      actor_id: session.user.id,
    });
  }

  return data as Comment;
}

export async function fetchComments(postId: string): Promise<Comment[]> {
  return cachedQuery(`comments:${postId}`, 8_000, async () => {
    const { data, error } = await supabase
      .from('comments')
      .select('*, user:users!comments_user_id_fkey(id, display_name, avatar_url, is_premium)')
      .eq('post_id', postId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    const rows = (data ?? []) as Comment[];
    if (rows.length === 0) return rows;

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const currentUserId = session?.user?.id ?? null;

    const commentIds = rows.map((c) => c.id);
    const { data: likesData } = await supabase
      .from('comment_likes')
      .select('comment_id, user_id')
      .in('comment_id', commentIds);

    const { data: mentionsData } = await supabase
      .from('advice_ai_mentions')
      .select('comment_id, model_name, prompt_text')
      .in('comment_id', commentIds);

    const countMap = new Map<string, number>();
    const likedSet = new Set<string>();
    const mentionMap = new Map<
      string,
      { model_name: 'claude' | 'chatgpt' | 'gemini' | 'grok'; prompt_text: string }
    >();

    for (const row of (likesData ?? []) as { comment_id: string; user_id: string }[]) {
      countMap.set(row.comment_id, (countMap.get(row.comment_id) ?? 0) + 1);
      if (currentUserId && row.user_id === currentUserId) {
        likedSet.add(row.comment_id);
      }
    }

    for (const row of (mentionsData ?? []) as {
      comment_id: string;
      model_name: 'claude' | 'chatgpt' | 'gemini' | 'grok';
      prompt_text: string;
    }[]) {
      mentionMap.set(row.comment_id, {
        model_name: row.model_name,
        prompt_text: row.prompt_text,
      });
    }

    return rows.map((c) => ({
      ...c,
      likes_count: countMap.get(c.id) ?? 0,
      liked_by_me: likedSet.has(c.id),
      ai_mention: mentionMap.get(c.id) ?? null,
    }));
  });
}

export async function addAiMentionComment(
  postId: string,
  modelName: 'claude' | 'chatgpt' | 'gemini' | 'grok',
  promptText: string,
  options?: { parentId?: string | null; postContext?: string | null; modelTier?: 'normal' | 'latest' },
): Promise<Comment> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const cleanPrompt = sanitize(promptText).trim() || 'Give helpful advice on this post.';
  const wordCount = cleanPrompt.split(/\s+/).filter(Boolean).length;
  if (wordCount > 500) {
    throw new Error('AI mention prompts can be at most 500 words.');
  }

  const { data, error } = await supabase.functions.invoke('ask-ai', {
    body: {
      mode: 'advice_mention',
      postId,
      ...(options?.parentId ? { parentCommentId: options.parentId } : {}),
      models: [modelName],
      question: cleanPrompt,
      ...(options?.postContext ? { instruction: options.postContext } : {}),
      ...(options?.modelTier ? { modelTier: options.modelTier } : {}),
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionErrorMessage(error));
  }

  const answerText =
    data && typeof (data as { answerText?: unknown }).answerText === 'string'
      ? (data as { answerText: string }).answerText.trim()
      : '';
  if (!answerText) {
    throw new Error('AI returned an empty reply.');
  }

  const inserted = await addComment(postId, answerText, {
    parentId: options?.parentId ?? null,
  });

  const { error: mentionError } = await supabase.from('advice_ai_mentions').insert({
    post_id: postId,
    comment_id: inserted.id,
    user_id: session.user.id,
    model_name: modelName,
    prompt_text: cleanPrompt,
  });

  if (mentionError) {
    console.warn('advice_ai_mentions insert:', mentionError.message);
  }

  return {
    ...inserted,
    ai_mention: {
      model_name: modelName,
      prompt_text: cleanPrompt,
    },
  };
}

export async function fetchAiAnswerReactions(
  aiAnswerIds: string[],
): Promise<Record<string, { counts: ReactionCounts; userReaction: 'funny' | 'smart' | 'god' | null }>> {
  if (aiAnswerIds.length === 0) return {};
  const cacheKey = `ai_reactions:${[...aiAnswerIds].sort().join(',')}`;
  return cachedQuery(cacheKey, 15_000, async () => {
    const result: Record<
      string,
      { counts: ReactionCounts; userReaction: 'funny' | 'smart' | 'god' | null }
    > = {};

    for (const id of aiAnswerIds) {
      result[id] = { counts: { funny: 0, smart: 0, god: 0 }, userReaction: null };
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const currentUserId = session?.user?.id ?? null;

    const { data, error } = await supabase
      .from('ai_answer_reactions')
      .select('ai_answer_id, user_id, reaction_type')
      .in('ai_answer_id', aiAnswerIds);

    if (error) throw error;

    for (const row of (data ?? []) as {
      ai_answer_id: string;
      user_id: string;
      reaction_type: string;
    }[]) {
      const entry = result[row.ai_answer_id];
      const kind = normalizeReactionType(row.reaction_type);
      if (!entry || !kind) continue;
      entry.counts[kind] += 1;
      if (currentUserId && row.user_id === currentUserId) {
        entry.userReaction = kind;
      }
    }

    return result;
  });
}

export async function toggleAiAnswerReaction(
  aiAnswerId: string,
  reactionType: 'funny' | 'smart' | 'god',
): Promise<void> {
  invalidateQueryCachePrefix('ai_reactions:');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const userId = session.user.id;

  const { data: existing } = await supabase
    .from('ai_answer_reactions')
    .select('id, reaction_type')
    .eq('ai_answer_id', aiAnswerId)
    .eq('user_id', userId)
    .maybeSingle();

  if (existing) {
    if (existing.reaction_type === reactionType) {
      const { error } = await supabase.from('ai_answer_reactions').delete().eq('id', existing.id);
      if (error) throw error;
      return;
    }
    const { error } = await supabase
      .from('ai_answer_reactions')
      .update({ reaction_type: reactionType })
      .eq('id', existing.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from('ai_answer_reactions').insert({
    ai_answer_id: aiAnswerId,
    user_id: userId,
    reaction_type: reactionType,
  });
  if (error) throw error;
}

export async function toggleCommentLike(
  commentId: string,
  currentlyLiked: boolean,
): Promise<{ liked: boolean }> {
  invalidateQueryCachePrefix('comments:');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  if (currentlyLiked) {
    const { error } = await supabase
      .from('comment_likes')
      .delete()
      .eq('comment_id', commentId)
      .eq('user_id', session.user.id);
    if (error) throw error;
    return { liked: false };
  }

  const { error } = await supabase
    .from('comment_likes')
    .insert({ comment_id: commentId, user_id: session.user.id });
  if (error) {
    // Ignore duplicate key if already liked
    if ((error as { code?: string }).code === '23505') return { liked: true };
    throw error;
  }
  return { liked: true };
}

export async function publishQuestion(
  questionId: string,
  isSurprised = false,
  visibility: PostVisibility = 'public',
): Promise<void> {
  const { error } = await supabase
    .from('questions')
    .update({ is_published: true, is_surprised: isSurprised, visibility })
    .eq('id', questionId);

  if (error) throw error;
}

/** Strip prepended AI Studio thread history so Smart Feed shows only the shared turn. */
function stripStudioThreadHistory(rawText: string): string {
  const marker = 'User message:';
  if (rawText.includes('[Conversation thread history]')) {
    const idx = rawText.lastIndexOf(marker);
    if (idx >= 0) {
      const tail = rawText.slice(idx + marker.length).trim();
      if (tail) return tail;
    }
    const afterHistory = rawText.split(/\n\n+/).slice(1).join('\n\n').trim();
    if (afterHistory) return afterHistory;
  }
  return rawText.trim();
}

/** Publish an AI Studio turn (question + answers) to Smart Feed. */
export async function shareStudioTurnToFeed(
  questionId: string,
  visibility: PostVisibility = 'public',
  cleanQuestionText?: string | null,
): Promise<{ alreadyPublished: boolean }> {
  const { data: question, error: fetchError } = await supabase
    .from('questions')
    .select('is_published, question_text')
    .eq('id', questionId)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!question) throw new Error('Post not found.');
  if (question.is_published) return { alreadyPublished: true };

  const nextQuestionText =
    cleanQuestionText?.trim() ||
    stripStudioThreadHistory(
      typeof question.question_text === 'string' ? question.question_text : '',
    );

  const publishedAt = new Date().toISOString();
  const updatePayload: {
    is_published: boolean;
    is_surprised: boolean;
    visibility: PostVisibility;
    created_at: string;
    question_text?: string;
  } = {
    is_published: true,
    is_surprised: false,
    visibility,
    created_at: publishedAt,
  };
  if (nextQuestionText) {
    updatePayload.question_text = nextQuestionText;
  }

  const { error } = await supabase
    .from('questions')
    .update(updatePayload)
    .eq('id', questionId);

  if (error) throw error;
  return { alreadyPublished: false };
}

export async function deleteQuestion(questionId: string): Promise<void> {
  invalidateQueryCache(`post:${questionId}`);
  invalidateQueryCache(`comments:${questionId}`);
  invalidateQueryCache(`reaction_counts:${questionId}`);
  invalidateQueryCachePrefix('leaderboard:');
  const { error } = await supabase
    .from('questions')
    .delete()
    .eq('id', questionId);

  if (error) throw error;
}

export type AiStudioResponseFeedback = 'up' | 'down';

/** Persist thumbs up/down for an AI Studio exchange (clears row when feedback is null). */
export async function saveAiStudioResponseFeedback(
  questionId: string,
  modelName: AiModelName,
  feedback: AiStudioResponseFeedback | null,
): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  if (feedback === null) {
    const { error } = await supabase
      .from('ai_studio_response_feedback')
      .delete()
      .eq('user_id', session.user.id)
      .eq('question_id', questionId)
      .eq('model_name', modelName);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from('ai_studio_response_feedback').upsert(
    {
      user_id: session.user.id,
      question_id: questionId,
      model_name: modelName,
      feedback,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,question_id,model_name' },
  );

  if (error) throw error;
}

/** Load saved thumbs up/down for AI Studio questions (same user). */
export async function fetchAiStudioResponseFeedback(
  questionIds: string[],
): Promise<Partial<Record<string, Partial<Record<AiModelName, AiStudioResponseFeedback>>>>> {
  const uniqueIds = [...new Set(questionIds.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return {};

  const { data, error } = await supabase
    .from('ai_studio_response_feedback')
    .select('question_id, model_name, feedback')
    .eq('user_id', session.user.id)
    .in('question_id', uniqueIds);

  if (error || !data) return {};

  const byQuestion: Partial<Record<string, Partial<Record<AiModelName, AiStudioResponseFeedback>>>> = {};
  for (const row of data) {
    const qid = row.question_id as string;
    const model = row.model_name as AiModelName;
    const fb = row.feedback as AiStudioResponseFeedback;
    if (!byQuestion[qid]) byQuestion[qid] = {};
    byQuestion[qid]![model] = fb;
  }
  return byQuestion;
}

export async function followUser(targetUserId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase.from('follows').insert({
    follower_id: session.user.id,
    following_id: targetUserId,
  });

  if (error) throw error;

  const { data: currentUser } = await supabase
    .from('users')
    .select('display_name')
    .eq('id', session.user.id)
    .single();

  await supabase.from('notifications').insert({
    user_id: targetUserId,
    type: 'follow',
    message: SocialLabels.hookedYouNotification(currentUser?.display_name ?? 'Someone'),
    actor_id: session.user.id,
  });
}

export async function unfollowUser(targetUserId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('follows')
    .delete()
    .eq('follower_id', session.user.id)
    .eq('following_id', targetUserId);

  if (error) throw error;
}

export async function getFollowCounts(userId: string): Promise<{
  followerCount: number;
  followingCount: number;
}> {
  const { data, error } = await supabase.rpc('get_follow_counts_for_profile', {
    p_user_id: userId,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    followerCount: Number((row as { follower_count?: number } | undefined)?.follower_count ?? 0),
    followingCount: Number((row as { following_count?: number } | undefined)?.following_count ?? 0),
  };
}

export async function checkIsFollowing(targetUserId: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;

  const { data } = await supabase
    .from('follows')
    .select('id')
    .eq('follower_id', session.user.id)
    .eq('following_id', targetUserId)
    .single();

  return !!data;
}

export async function getFollowers(userId: string): Promise<
  Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'>[]
> {
  const { data, error } = await supabase.rpc('get_followers_for_profile', {
    p_profile_id: userId,
  });
  if (error) throw error;
  return (data ?? []) as Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'>[];
}

export async function getFollowing(userId: string): Promise<
  Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'>[]
> {
  const { data, error } = await supabase.rpc('get_following_for_profile', {
    p_profile_id: userId,
  });
  if (error) throw error;
  return (data ?? []) as Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'>[];
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', notificationId)
    .eq('user_id', session.user.id);

  if (error) throw error;
}

export async function markNotificationsRead(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;

  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', session.user.id)
    .eq('is_read', false);
}

export async function markMessageNotificationsRead(conversationId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;

  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', session.user.id)
    .eq('type', 'message')
    .eq('conversation_id', conversationId)
    .eq('is_read', false);
}

const NOTIFICATION_SELECT = `
  *,
  actor:users!notifications_actor_id_fkey(id, display_name, avatar_url),
  post:questions!notifications_post_id_fkey(id, image_url, video_thumbnail_url)
`;

export async function fetchNotifications() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];

  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_SELECT)
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw error;
  return data ?? [];
}

export async function fetchNotificationById(notificationId: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;

  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_SELECT)
    .eq('id', notificationId)
    .eq('user_id', session.user.id)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function updateProfile(updates: {
  display_name?: string;
  avatar_url?: string | null;
  background_avatar_url?: string | null;
  incoming_messages_disabled?: boolean;
  follow_lists_hidden?: boolean;
  saved_posts_hidden?: boolean;
  bio?: string | null;
  tags?: string[] | null;
}): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const patch: Record<string, string | boolean | null | string[]> = {};
  if (updates.display_name !== undefined) {
    const t = updates.display_name.trim();
    if (!t) throw new Error('Display name cannot be empty');
    patch.display_name = sanitize(t);
  }
  if (updates.avatar_url !== undefined) {
    patch.avatar_url = updates.avatar_url;
  }
  if (updates.background_avatar_url !== undefined) {
    patch.background_avatar_url = updates.background_avatar_url;
  }
  if (updates.incoming_messages_disabled !== undefined) {
    patch.incoming_messages_disabled = updates.incoming_messages_disabled;
  }
  if (updates.follow_lists_hidden !== undefined) {
    patch.follow_lists_hidden = updates.follow_lists_hidden;
  }
  if (updates.saved_posts_hidden !== undefined) {
    patch.saved_posts_hidden = updates.saved_posts_hidden;
  }
  if (updates.bio !== undefined) {
    const raw = updates.bio == null ? '' : updates.bio.trim();
    if (raw.length > 300) throw new Error('Bio is too long (max 300 characters)');
    patch.bio = raw.length === 0 ? null : sanitize(raw);
  }
  if (updates.tags !== undefined) {
    const cleaned = (updates.tags ?? [])
      .map((t) => (t ?? '').trim())
      .filter((t) => t.length > 0)
      .slice(0, 3)
      .map((t) => sanitize(t).slice(0, 30));
    patch.tags = cleaned;
  }

  if (Object.keys(patch).length === 0) return;

  const { error } = await supabase.from('users').update(patch).eq('id', session.user.id);

  if (error) throw error;
}

export async function fetchMyOpenRouterUsageSummary(days = 30): Promise<OpenRouterUsageSummary> {
  const { data, error } = await supabase.rpc('get_my_openrouter_usage_summary', { p_days: days });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    total_requests: Number(row?.total_requests ?? 0),
    successful_requests: Number(row?.successful_requests ?? 0),
    failed_requests: Number(row?.failed_requests ?? 0),
    total_prompt_tokens: Number(row?.total_prompt_tokens ?? 0),
    total_completion_tokens: Number(row?.total_completion_tokens ?? 0),
    total_tokens: Number(row?.total_tokens ?? 0),
    total_cost_usd: Number(row?.total_cost_usd ?? 0),
    total_billable_cost_usd: Number(row?.total_billable_cost_usd ?? 0),
    avg_speed_tps: row?.avg_speed_tps != null ? Number(row.avg_speed_tps) : null,
  };
}

function parsePremiumAiModelBreakdown(raw: unknown): PremiumAiBillableUsage['model_breakdown'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item !== 'object' || item === null) return null;
      const row = item as Record<string, unknown>;
      const source = row.source;
      if (source !== 'chat' && source !== 'smartfeed') return null;
      const appModel = typeof row.app_model === 'string' ? row.app_model : 'unknown';
      return {
        source,
        app_model: appModel as PremiumAiBillableUsage['model_breakdown'][number]['app_model'],
        billable_usd: Number(row.billable_usd ?? 0),
        requests: Number(row.requests ?? 0),
      };
    })
    .filter((row): row is PremiumAiBillableUsage['model_breakdown'][number] => row != null);
}

export async function fetchMyPremiumAiBillableUsage(): Promise<PremiumAiBillableUsage> {
  const { data, error } = await supabase.rpc('get_my_premium_ai_billable_usage');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    billable_used_usd: Number(row?.billable_used_usd ?? 0),
    billable_limit_usd: Number(row?.billable_limit_usd ?? 15),
    percent_used: Number(row?.percent_used ?? 0),
    is_exhausted: Boolean(row?.is_exhausted),
    period_start: String(row?.period_start ?? ''),
    period_end: String(row?.period_end ?? ''),
    ai_studio_billable_usd: Number(row?.ai_studio_billable_usd ?? 0),
    smartfeed_billable_usd: Number(row?.smartfeed_billable_usd ?? 0),
    model_breakdown: parsePremiumAiModelBreakdown(row?.model_breakdown),
  };
}

export async function fetchMyOpenRouterUsageLogs(limit = 50, offset = 0): Promise<OpenRouterUsageLog[]> {
  const { data, error } = await supabase.rpc('get_my_openrouter_usage_logs', {
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw error;
  return (data ?? []) as OpenRouterUsageLog[];
}
