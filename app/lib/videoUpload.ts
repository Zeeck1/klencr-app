import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { VIDEO_MAX_DURATION_SEC, VIDEO_MAX_DURATION_LABEL, VIDEO_MAX_FILE_BYTES } from '../constants/video';
import { formatMediaBytes } from '../constants/mediaCompression';
import { MediaCompressionError, compressForUpload } from './compressMedia';

export interface PreparedVideo {
  uri: string;
  durationSec: number;
  mimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  /** True when the clip was compressed to mp4 before upload. */
  compressed: boolean;
}

export type PrepareVideoOptions = {
  onCompressProgress?: (progress: number) => void;
};

/** e.g. `1:05` */
export function formatVideoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function videoCompressionHint(video: PreparedVideo): string {
  return `${formatMediaBytes(video.fileSizeBytes)} · max ${VIDEO_MAX_DURATION_LABEL}`;
}

/** Opens the library, validates duration, compresses, then validates size before upload. */
export async function pickAndPrepareVideo(
  opts?: PrepareVideoOptions,
): Promise<PreparedVideo | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Permission needed', 'Allow access to your photo library to pick a video.');
    return null;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsEditing: true,
    videoMaxDuration: VIDEO_MAX_DURATION_SEC,
    quality: 1,
  });

  if (result.canceled || !result.assets?.[0]) return null;

  const asset = result.assets[0];
  const originalUri = asset.uri;

  const durationMs = asset.duration ?? 0;
  const durationSec = durationMs > 0 ? durationMs / 1000 : 0;

  if (durationSec <= 0) {
    Alert.alert('Invalid video', 'Could not read this clip’s duration. Try another file.');
    return null;
  }

  if (durationSec > VIDEO_MAX_DURATION_SEC + 0.25) {
    Alert.alert(
      'Video too long',
      `Videos must be ${VIDEO_MAX_DURATION_LABEL} or less.`,
    );
    return null;
  }

  let compressed;
  try {
    compressed = await compressForUpload(originalUri, 'video', {
      onVideoProgress: opts?.onCompressProgress,
    });
  } catch (err) {
    const message =
      err instanceof MediaCompressionError
        ? err.message
        : "Couldn't prepare this video. Try a shorter clip.";
    Alert.alert('Video error', message);
    return null;
  }

  if (compressed.fileSizeBytes > VIDEO_MAX_FILE_BYTES) {
    if (compressed.uri !== originalUri) {
      void FileSystem.deleteAsync(compressed.uri, { idempotent: true }).catch(() => {});
    }
    Alert.alert(
      'File too large',
      `Videos must be under ${formatMediaBytes(VIDEO_MAX_FILE_BYTES)} after compression. Try a shorter clip.`,
    );
    return null;
  }

  return {
    uri: compressed.uri,
    durationSec: Math.round(durationSec * 10) / 10,
    mimeType: compressed.mimeType,
    fileExtension: compressed.fileExtension,
    fileSizeBytes: compressed.fileSizeBytes,
    compressed: compressed.nativeCompressed === true,
  };
}
