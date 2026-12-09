import type { QuestionWithAnswers } from '../types/database';

export const SMART_FEED_TEXT_POSTS_PER_PAGE = 4;

export type SmartFeedTextPage = {
  id: string;
  posts: QuestionWithAnswers[];
};

export function chunkSmartFeedTextPosts(posts: QuestionWithAnswers[]): SmartFeedTextPage[] {
  const pages: SmartFeedTextPage[] = [];
  for (let i = 0; i < posts.length; i += SMART_FEED_TEXT_POSTS_PER_PAGE) {
    const slice = posts.slice(i, i + SMART_FEED_TEXT_POSTS_PER_PAGE);
    pages.push({
      id: getTextChunkId(slice),
      posts: slice,
    });
  }
  return pages;
}

export function getTextChunkId(posts: QuestionWithAnswers[]): string {
  return posts.map((post) => post.id).join(':');
}

export function getTextChunkForIndex(
  posts: QuestionWithAnswers[],
  index: number,
): QuestionWithAnswers[] {
  const start = Math.floor(index / SMART_FEED_TEXT_POSTS_PER_PAGE) * SMART_FEED_TEXT_POSTS_PER_PAGE;
  return posts.slice(start, start + SMART_FEED_TEXT_POSTS_PER_PAGE);
}

export function isSmartFeedTextPage(
  item: QuestionWithAnswers | SmartFeedTextPage,
): item is SmartFeedTextPage {
  return Array.isArray((item as SmartFeedTextPage).posts);
}
