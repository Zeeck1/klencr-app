import type { AiModelName } from './models';

export type AIAttachmentType = 'image' | 'video' | 'file' | 'audio';

export interface AIAttachment {
  /** Local URI on device (for display / upload). */
  uri: string;
  /** Human-readable file name. */
  name: string;
  type: AIAttachmentType;
  mimeType?: string;
  /** Bytes */
  size?: number;
  /** Video clip length in seconds (video attachments). */
  durationSec?: number;
  /** Video file extension without dot, e.g. mp4 */
  fileExtension?: string;
  /** Audio recording duration in milliseconds */
  durationMs?: number;
  /** Remote URL after successful upload to Supabase Storage (images/videos). */
  uploadedUrl?: string;
  /** Optional poster/thumbnail URL for shared or uploaded videos. */
  thumbnailUrl?: string;
  /** Optional source Smart Feed post when shared into AI Studio. */
  sourcePostId?: string;
}

export interface AIModelResponse {
  text: string;
  loading: boolean;
  error?: string;
  openrouterModelId?: string;
  /** User thumbs up/down on this model's reply. */
  feedback?: 'up' | 'down';
}

export interface AIStudioSharedPost {
  postId?: string;
  caption?: string;
  imageUrl?: string;
  videoUrl?: string;
  videoThumbnailUrl?: string | null;
  videoDurationSec?: number | null;
  authorName?: string;
  authorAvatarUrl?: string | null;
}

export interface AIStudioTurn {
  id: string;
  timestamp: string;
  userText: string;
  attachments: AIAttachment[];
  /** Shared Smart Feed post (text, photo, or video) attached to this turn. */
  sharedPost?: AIStudioSharedPost;
  /** Which models were asked for this turn. */
  selectedModels: AiModelName[];
  /** Server-assigned question ID (used to poll ai_answers). */
  questionId?: string;
  /** True after this turn was published to Smart Feed. */
  sharedToFeed?: boolean;
  responses: Partial<Record<AiModelName, AIModelResponse>>;
}

/** Persisted snapshot for AI Studio sidebar / history (per user, device-local). */
export interface AIStudioChatSessionStored {
  id: string;
  updatedAt: string;
  title: string;
  selectedModels: AiModelName[];
  turns: AIStudioTurn[];
}
