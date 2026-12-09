import type { QuestionWithAnswers } from '../types/database';

export type SmartFeedPostType = 'text' | 'photo' | 'video';

export const SMART_FEED_POST_TYPES: SmartFeedPostType[] = ['text', 'photo', 'video'];

export const SMART_FEED_POST_TYPE_LABEL: Record<SmartFeedPostType, string> = {
  text: 'Text',
  photo: 'Photo',
  video: 'Videos',
};

export function getSmartFeedPostType(post: {
  video_url?: string | null;
  image_url?: string | null;
}): SmartFeedPostType {
  if (hasMediaUrl(post.video_url)) return 'video';
  if (hasMediaUrl(post.image_url)) return 'photo';
  return 'text';
}

function hasMediaUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().length > 0;
}

export function filterSmartFeedPosts(
  posts: QuestionWithAnswers[],
  type: SmartFeedPostType,
): QuestionWithAnswers[] {
  return posts.filter((post) => getSmartFeedPostType(post) === type);
}
