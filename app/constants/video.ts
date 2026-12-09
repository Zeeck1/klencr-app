/** Max clip length for video posts (seconds). */
export const VIDEO_MAX_DURATION_SEC = 5 * 60;

/** Human-readable max length for UI and alerts. */
export const VIDEO_MAX_DURATION_LABEL = '5 minutes';

/** Reject uploads above this size after compression (bytes). */
export const VIDEO_MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Pro members: max video posts per calendar day (UTC). */
export const PREMIUM_DAILY_VIDEO_LIMIT = 3;

/** Supabase Storage — full video files only (mp4 / mov). */
export const QUESTION_VIDEOS_BUCKET = 'question-videos' as const;

/** Supabase Storage — JPEG poster frames for video posts and AI vision. */
export const QUESTION_VIDEO_THUMBNAILS_BUCKET = 'question-video-thumbnails' as const;

/** Max long edge (px) for exported video — preserves 1080p when source allows. */
export const VIDEO_EXPORT_MAX_HEIGHT = 1080;

/** Starting bitrate for manual video compression (bits/sec). Retries lower if still over cap. */
export const VIDEO_EXPORT_BITRATE = 6_000_000;
