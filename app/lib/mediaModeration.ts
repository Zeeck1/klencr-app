import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabase';
import { sanitizeClientErrorMessage } from './aiAnswerErrors';
import { normalizeImageForModeration } from './normalizeQuestionImage';

export const MEDIA_MODERATION_BLOCKED_MESSAGE =
  'This photo or video cannot be uploaded because it may contain inappropriate content.';

export class MediaModerationError extends Error {
  constructor(message = MEDIA_MODERATION_BLOCKED_MESSAGE) {
    super(message);
    this.name = 'MediaModerationError';
  }
}

type ModerationResponse = {
  allowed?: boolean;
  reason?: string;
  error?: string;
};

export async function assertMediaAllowedForUpload(
  imageBase64: string,
  mimeType = 'image/jpeg',
): Promise<void> {
  const { data, error } = await supabase.functions.invoke<ModerationResponse>('moderate-media', {
    body: { imageBase64, mimeType },
  });

  if (error) {
    // moderate-media may not be deployed yet — ask-ai still checks server-side before posting.
    console.warn('moderate-media unavailable, skipping client scan:', error.message);
    return;
  }

  if (data?.error) {
    throw new Error(sanitizeClientErrorMessage(data.error));
  }

  if (data?.allowed === false && data.reason === MEDIA_MODERATION_BLOCKED_MESSAGE) {
    throw new MediaModerationError(data.reason);
  }

  if (data?.allowed === false) {
    throw new Error(data.reason ?? 'We could not verify this media. Please try again in a moment.');
  }
}

/** Read a local image, downscale for moderation, then call the edge function. */
export async function moderateLocalImageUri(
  localUri: string,
  mimeType = 'image/jpeg',
): Promise<void> {
  const modUri = await normalizeImageForModeration(localUri);
  try {
    const base64 = await FileSystem.readAsStringAsync(modUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    await assertMediaAllowedForUpload(base64, mimeType);
  } finally {
    if (modUri !== localUri) {
      void FileSystem.deleteAsync(modUri, { idempotent: true }).catch(() => {});
    }
  }
}
