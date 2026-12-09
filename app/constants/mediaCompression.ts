import {
  VIDEO_EXPORT_BITRATE,
  VIDEO_EXPORT_MAX_HEIGHT,
  VIDEO_MAX_DURATION_SEC,
  VIDEO_MAX_FILE_BYTES,
} from './video';

export type ImageCompressionPresetName =
  | 'questionImage'
  | 'avatar'
  | 'profileBackground'
  | 'videoThumbnail';

export type CompressionPresetName = ImageCompressionPresetName | 'video';

export type ImageCompressionPreset = {
  maxEdgePx: number;
  targetMaxBytes: number;
  initialQuality: number;
  minQuality: number;
  qualityStep: number;
};

/** Supabase bucket hard caps (bytes) for user-facing error messages. */
export const BUCKET_MAX_BYTES = {
  questionImages: 10 * 1024 * 1024,
  avatars: 5 * 1024 * 1024,
  profileBackgrounds: 5 * 1024 * 1024,
  videoThumbnails: 2 * 1024 * 1024,
  questionVideos: 25 * 1024 * 1024,
} as const;

export const IMAGE_COMPRESSION_PRESETS: Record<ImageCompressionPresetName, ImageCompressionPreset> = {
  questionImage: {
    maxEdgePx: 3072,
    targetMaxBytes: 9 * 1024 * 1024,
    initialQuality: 0.88,
    minQuality: 0.72,
    qualityStep: 0.04,
  },
  avatar: {
    maxEdgePx: 1536,
    targetMaxBytes: 4 * 1024 * 1024,
    initialQuality: 0.88,
    minQuality: 0.68,
    qualityStep: 0.04,
  },
  profileBackground: {
    maxEdgePx: 2560,
    targetMaxBytes: 4 * 1024 * 1024,
    initialQuality: 0.85,
    minQuality: 0.68,
    qualityStep: 0.04,
  },
  videoThumbnail: {
    maxEdgePx: 1920,
    targetMaxBytes: Math.floor(1.5 * 1024 * 1024),
    initialQuality: 0.85,
    minQuality: 0.65,
    qualityStep: 0.04,
  },
};

/** Target max size after video compression (under client upload cap). */
export const VIDEO_COMPRESS_TARGET_MAX_BYTES = 18 * 1024 * 1024;

export {
  VIDEO_EXPORT_BITRATE,
  VIDEO_EXPORT_MAX_HEIGHT,
  VIDEO_MAX_DURATION_SEC,
  VIDEO_MAX_FILE_BYTES,
};

export function formatMediaBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
