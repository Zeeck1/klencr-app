import { Image } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import {
  type CompressionPresetName,
  type ImageCompressionPresetName,
  IMAGE_COMPRESSION_PRESETS,
  VIDEO_COMPRESS_TARGET_MAX_BYTES,
  VIDEO_EXPORT_BITRATE,
  VIDEO_EXPORT_MAX_HEIGHT,
  VIDEO_MAX_FILE_BYTES,
  formatMediaBytes,
} from '../constants/mediaCompression';

export type CompressionPreset = CompressionPresetName;

export type CompressedMedia = {
  uri: string;
  mimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  originalSizeBytes: number;
  preset: CompressionPreset;
  /** False when Expo Go skips native video compression and uses the picked file as-is. */
  nativeCompressed?: boolean;
};

export class MediaCompressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaCompressionError';
  }
}

export async function getLocalFileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (info.exists && 'size' in info && typeof info.size === 'number') {
    return info.size;
  }
  return 0;
}

function getImageDimensions(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject);
  });
}

function resizeActionForLongestEdge(
  width: number,
  height: number,
  maxEdgePx: number,
): ImageManipulator.Action[] {
  const longest = Math.max(width, height);
  if (longest <= maxEdgePx) return [];
  if (width >= height) {
    return [{ resize: { width: maxEdgePx } }];
  }
  return [{ resize: { height: maxEdgePx } }];
}

async function deleteTempUri(uri: string, keep: Set<string>): Promise<void> {
  if (keep.has(uri)) return;
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** Native video compression requires a dev/production build — not Expo Go. */
export function isNativeVideoCompressorAvailable(): boolean {
  return Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

function videoMimeAndExt(uri: string): { mimeType: string; fileExtension: string } {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.mov')) {
    return { mimeType: 'video/quicktime', fileExtension: 'mov' };
  }
  return { mimeType: 'video/mp4', fileExtension: 'mp4' };
}

type VideoCompressorModule = {
  compress: (
    uri: string,
    options: {
      compressionMethod: string;
      maxSize: number;
      minimumFileSizeForCompress: number;
      bitrate?: number;
    },
    onProgress?: (progress: number) => void,
  ) => Promise<string>;
};

type VideoMetaData = {
  width: number;
  height: number;
  size: number;
};

function loadVideoMetaData(): ((path: string) => Promise<VideoMetaData>) | null {
  if (!isNativeVideoCompressorAvailable()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-compressor').getVideoMetaData as (
      path: string,
    ) => Promise<VideoMetaData>;
  } catch {
    return null;
  }
}

/** Lower bitrates only — resolution stays at effectiveMaxSize. */
const VIDEO_BITRATE_STEPS = [
  VIDEO_EXPORT_BITRATE,
  4_000_000,
  2_500_000,
  1_500_000,
] as const;

function loadVideoCompressor(): VideoCompressorModule | null {
  if (!isNativeVideoCompressorAvailable()) return null;
  try {
    // Lazy require — top-level import crashes Expo Go (NitroModules).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-compressor').Video as VideoCompressorModule;
  } catch {
    return null;
  }
}

async function passthroughVideo(localUri: string): Promise<CompressedMedia> {
  const originalSizeBytes = await getLocalFileSize(localUri);
  if (originalSizeBytes > VIDEO_MAX_FILE_BYTES) {
    throw new MediaCompressionError(
      `Video must be under ${formatMediaBytes(VIDEO_MAX_FILE_BYTES)}. Use a dev build for automatic compression, or pick a smaller clip.`,
    );
  }
  const { mimeType, fileExtension } = videoMimeAndExt(localUri);
  return {
    uri: localUri,
    mimeType,
    fileExtension,
    fileSizeBytes: originalSizeBytes,
    originalSizeBytes,
    preset: 'video',
    nativeCompressed: false,
  };
}

export async function compressImage(
  localUri: string,
  preset: ImageCompressionPresetName,
  sourceMimeType?: string | null,
): Promise<CompressedMedia> {
  const config = IMAGE_COMPRESSION_PRESETS[preset];
  const originalSizeBytes = await getLocalFileSize(localUri);

  let dimensions: { width: number; height: number };
  try {
    dimensions = await getImageDimensions(localUri);
  } catch {
    throw new MediaCompressionError('Could not read this image. Try another photo.');
  }

  const resizeActions = resizeActionForLongestEdge(
    dimensions.width,
    dimensions.height,
    config.maxEdgePx,
  );
  const longestEdge = Math.max(dimensions.width, dimensions.height);
  const lowerUri = localUri.split('?')[0]?.toLowerCase() ?? '';
  const normalizedMime = sourceMimeType?.toLowerCase() ?? '';
  const isJpeg =
    lowerUri.endsWith('.jpg') ||
    lowerUri.endsWith('.jpeg') ||
    normalizedMime === 'image/jpeg';
  // Keep WebP intact when already within target byte budget so animated WebP stays animated.
  const isWebp = lowerUri.endsWith('.webp') || normalizedMime === 'image/webp';

  if (isWebp && originalSizeBytes > 0 && originalSizeBytes <= config.targetMaxBytes) {
    return {
      uri: localUri,
      mimeType: 'image/webp',
      fileExtension: 'webp',
      fileSizeBytes: originalSizeBytes,
      originalSizeBytes,
      preset,
    };
  }

  if (
    resizeActions.length === 0 &&
    originalSizeBytes > 0 &&
    originalSizeBytes <= config.targetMaxBytes &&
    isJpeg
  ) {
    return {
      uri: localUri,
      mimeType: 'image/jpeg',
      fileExtension: 'jpg',
      fileSizeBytes: originalSizeBytes,
      originalSizeBytes,
      preset,
    };
  }

  if (
    resizeActions.length === 0 &&
    originalSizeBytes > 0 &&
    originalSizeBytes <= config.targetMaxBytes &&
    !isJpeg
  ) {
    const converted = await ImageManipulator.manipulateAsync(localUri, [], {
      compress: config.initialQuality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const convertedSize = await getLocalFileSize(converted.uri);
    if (convertedSize > 0 && convertedSize <= config.targetMaxBytes) {
      return {
        uri: converted.uri,
        mimeType: 'image/jpeg',
        fileExtension: 'jpg',
        fileSizeBytes: convertedSize,
        originalSizeBytes,
        preset,
      };
    }
    if (converted.uri !== localUri) {
      await deleteTempUri(converted.uri, new Set([localUri]));
    }
  }

  if (longestEdge > config.maxEdgePx && originalSizeBytes <= config.targetMaxBytes) {
    const resized = await ImageManipulator.manipulateAsync(localUri, resizeActions, {
      compress: config.initialQuality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const resizedSize = await getLocalFileSize(resized.uri);
    if (resizedSize > 0 && resizedSize <= config.targetMaxBytes) {
      return {
        uri: resized.uri,
        mimeType: 'image/jpeg',
        fileExtension: 'jpg',
        fileSizeBytes: resizedSize,
        originalSizeBytes,
        preset,
      };
    }
    if (resized.uri !== localUri) {
      await deleteTempUri(resized.uri, new Set([localUri]));
    }
  }

  let bestUri = localUri;
  let bestSize = originalSizeBytes > 0 ? originalSizeBytes : Number.MAX_SAFE_INTEGER;
  const createdUris = new Set<string>();

  for (
    let quality = config.initialQuality;
    quality >= config.minQuality - 0.001;
    quality -= config.qualityStep
  ) {
    const result = await ImageManipulator.manipulateAsync(localUri, resizeActions, {
      compress: Math.max(config.minQuality, quality),
      format: ImageManipulator.SaveFormat.JPEG,
    });

    if (result.uri !== localUri) {
      createdUris.add(result.uri);
    }

    const size = await getLocalFileSize(result.uri);
    if (size <= 0) continue;

    if (size <= config.targetMaxBytes) {
      for (const temp of createdUris) {
        if (temp !== result.uri) {
          await deleteTempUri(temp, new Set([localUri, result.uri]));
        }
      }
      return {
        uri: result.uri,
        mimeType: 'image/jpeg',
        fileExtension: 'jpg',
        fileSizeBytes: size,
        originalSizeBytes,
        preset,
      };
    }

    if (size < bestSize) {
      bestUri = result.uri;
      bestSize = size;
    }
  }

  for (const temp of createdUris) {
    if (temp !== bestUri) {
      await deleteTempUri(temp, new Set([localUri, bestUri]));
    }
  }

  if (bestSize > config.targetMaxBytes) {
    throw new MediaCompressionError(
      `Image is still too large after compression (${formatMediaBytes(bestSize)}). Try a smaller photo.`,
    );
  }

  return {
    uri: bestUri,
    mimeType: 'image/jpeg',
    fileExtension: 'jpg',
    fileSizeBytes: bestSize,
    originalSizeBytes,
    preset,
  };
}

export async function compressVideo(
  localUri: string,
  opts?: { onProgress?: (progress: number) => void },
): Promise<CompressedMedia> {
  const Video = loadVideoCompressor();
  if (!Video) {
    return passthroughVideo(localUri);
  }

  const originalSizeBytes = await getLocalFileSize(localUri);
  const getVideoMetaData = loadVideoMetaData();

  const { fileExtension: sourceExt } = videoMimeAndExt(localUri);
  let sourceMaxEdge = VIDEO_EXPORT_MAX_HEIGHT;
  if (getVideoMetaData) {
    try {
      const meta = await getVideoMetaData(localUri);
      sourceMaxEdge = Math.max(meta.width, meta.height);
      // Only skip compression when the clip is already H.264-friendly `.mp4`; `.mov` Live Photos
      // (often HEVC) transcode to `.mp4` so both iOS AVPlayer and Android ExoPlayer play reliably.
      if (
        sourceExt === 'mp4' &&
        originalSizeBytes > 0 &&
        originalSizeBytes <= VIDEO_MAX_FILE_BYTES &&
        sourceMaxEdge <= VIDEO_EXPORT_MAX_HEIGHT
      ) {
        const { mimeType, fileExtension } = videoMimeAndExt(localUri);
        return {
          uri: localUri,
          mimeType,
          fileExtension,
          fileSizeBytes: originalSizeBytes,
          originalSizeBytes,
          preset: 'video',
          nativeCompressed: false,
        };
      }
    } catch {
      // Fall through to compression with default max edge.
    }
  }

  const effectiveMaxSize = Math.min(sourceMaxEdge, VIDEO_EXPORT_MAX_HEIGHT);
  let compressedUri: string | null = null;
  let fileSizeBytes = 0;

  for (const bitrate of VIDEO_BITRATE_STEPS) {
    if (compressedUri && compressedUri !== localUri) {
      await FileSystem.deleteAsync(compressedUri, { idempotent: true }).catch(() => {});
      compressedUri = null;
    }

    try {
      compressedUri = await Video.compress(
        localUri,
        {
          compressionMethod: 'manual',
          maxSize: effectiveMaxSize,
          minimumFileSizeForCompress: 0,
          bitrate,
        },
        (progress) => {
          opts?.onProgress?.(progress);
        },
      );
    } catch {
      throw new MediaCompressionError("Couldn't prepare this video. Try a shorter clip.");
    }

    fileSizeBytes = await getLocalFileSize(compressedUri);
    if (fileSizeBytes <= 0) {
      throw new MediaCompressionError("Couldn't prepare this video. Try a shorter clip.");
    }

    if (fileSizeBytes <= VIDEO_MAX_FILE_BYTES) {
      break;
    }
  }

  if (!compressedUri || fileSizeBytes <= 0) {
    throw new MediaCompressionError("Couldn't prepare this video. Try a shorter clip.");
  }

  if (fileSizeBytes > VIDEO_MAX_FILE_BYTES) {
    if (compressedUri !== localUri) {
      await FileSystem.deleteAsync(compressedUri, { idempotent: true }).catch(() => {});
    }
    throw new MediaCompressionError(
      `Video is still too large after compression (${formatMediaBytes(fileSizeBytes)}). Try a shorter clip.`,
    );
  }

  if (fileSizeBytes > VIDEO_COMPRESS_TARGET_MAX_BYTES) {
    // Acceptable if under hard client cap; target is a soft goal.
  }

  return {
    uri: compressedUri,
    mimeType: 'video/mp4',
    fileExtension: 'mp4',
    fileSizeBytes,
    originalSizeBytes,
    preset: 'video',
    nativeCompressed: true,
  };
}

export async function compressForUpload(
  uri: string,
  preset: CompressionPreset,
  opts?: { onVideoProgress?: (progress: number) => void; sourceMimeType?: string | null },
): Promise<CompressedMedia> {
  if (preset === 'video') {
    return compressVideo(uri, { onProgress: opts?.onVideoProgress });
  }
  return compressImage(uri, preset, opts?.sourceMimeType);
}

/** Delete a compressed temp file if it differs from the user's original pick URI. */
export async function cleanupCompressedUri(
  compressedUri: string,
  originalUri: string,
): Promise<void> {
  if (compressedUri !== originalUri) {
    await FileSystem.deleteAsync(compressedUri, { idempotent: true }).catch(() => {});
  }
}
