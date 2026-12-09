import * as ImageManipulator from 'expo-image-manipulator';
import { compressImage } from './compressMedia';

/** Smaller edge for pre-upload moderation scans (keeps edge-function payloads small). */
const MAX_MODERATION_EDGE_PX = 768;

/**
 * Converts any picker URI (HEIC, PNG, WebP, etc.) to a JPEG file the vision APIs accept.
 * iOS decodes HEIC when re-encoding; Android/Web get the same JPEG output.
 */
export async function normalizeQuestionImageUri(localUri: string): Promise<string> {
  const result = await compressImage(localUri, 'questionImage');
  return result.uri;
}

/** Downscale a local image for the moderation edge function (small payload, still vision-safe). */
export async function normalizeImageForModeration(localUri: string): Promise<string> {
  const result = await ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: MAX_MODERATION_EDGE_PX } }],
    { compress: 0.65, format: ImageManipulator.SaveFormat.JPEG },
  );
  return result.uri;
}
