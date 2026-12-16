import { useState, useCallback, useRef, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchFeed } from '../lib/api';
import type { QuestionWithAnswers } from '../types/database';
import { prefetchFeedPostsImages, prefetchNewFeedPageImages } from '../lib/cdn';
import {
  subscribePostCommentCountChanged,
  subscribePostReactionChanged,
  type PostCommentCountPatch,
  type PostReactionPatch,
} from '../lib/postActions';

export type FeedMode = 'explore' | 'following';

const FEED_PAGE_SIZE = 20;
const FEED_CACHE_VERSION = 1;
/** Persisted list cap — enough for instant paint; deeper pages stay in memory until refresh. */
const MAX_CACHED_POSTS = 60;

type FeedCachePayload = {
  v: number;
  posts: QuestionWithAnswers[];
  page: number;
  hasMore: boolean;
  savedAt: number;
};

function feedCacheStorageKey(mode: FeedMode, viewerId: string | null | undefined) {
  const id = viewerId ?? 'anon';
  return `@flip/feed/v${FEED_CACHE_VERSION}/${mode}/${id}`;
}

async function readFeedCache(
  mode: FeedMode,
  viewerId: string | null | undefined,
): Promise<FeedCachePayload | null> {
  try {
    const raw = await AsyncStorage.getItem(feedCacheStorageKey(mode, viewerId));
    if (!raw) return null;
    const p = JSON.parse(raw) as FeedCachePayload;
    if (p.v !== FEED_CACHE_VERSION || !Array.isArray(p.posts)) return null;
    return p;
  } catch {
    return null;
  }
}

async function writeFeedCache(
  mode: FeedMode,
  viewerId: string | null | undefined,
  posts: QuestionWithAnswers[],
  page: number,
  hasMore: boolean,
): Promise<void> {
  try {
    const capped = posts.slice(0, MAX_CACHED_POSTS);
    const payload: FeedCachePayload = {
      v: FEED_CACHE_VERSION,
      posts: capped,
      page,
      hasMore,
      savedAt: Date.now(),
    };
    await AsyncStorage.setItem(feedCacheStorageKey(mode, viewerId), JSON.stringify(payload));
  } catch (e) {
    console.warn('Feed cache write failed:', e);
  }
}

export function useFeed(viewerUserId?: string | null) {
  const [explorePosts, setExplorePosts] = useState<QuestionWithAnswers[]>([]);
  const [followingPosts, setFollowingPosts] = useState<QuestionWithAnswers[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [exploreRefreshing, setExploreRefreshing] = useState(false);
  const [followingRefreshing, setFollowingRefreshing] = useState(false);
  const [exploreHasMore, setExploreHasMore] = useState(true);
  const [followingHasMore, setFollowingHasMore] = useState(true);

  const explorePageRef = useRef(0);
  const exploreHasMoreRef = useRef(true);
  const followingPageRef = useRef(0);
  const followingHasMoreRef = useRef(true);

  const exploreBusyRef = useRef(false);
  const followingBusyRef = useRef(false);

  const viewerUserIdRef = useRef(viewerUserId);
  viewerUserIdRef.current = viewerUserId;

  const prevViewerUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const prev = prevViewerUserIdRef.current;
    if (prev === viewerUserId) return;
    prevViewerUserIdRef.current = viewerUserId;
    if (prev == null) return;
    setFollowingPosts([]);
    followingPageRef.current = 0;
    followingHasMoreRef.current = true;
    setFollowingHasMore(true);
    setExplorePosts([]);
    explorePageRef.current = 0;
    exploreHasMoreRef.current = true;
    setExploreHasMore(true);
  }, [viewerUserId]);

  const load = useCallback(
    async (
      reset: boolean,
      userId: string | null | undefined,
      mode: FeedMode,
    ) => {
      const followingOnly = mode === 'following';
      const busyRef = mode === 'explore' ? exploreBusyRef : followingBusyRef;
      const pageRef = mode === 'explore' ? explorePageRef : followingPageRef;
      const hasMoreRef = mode === 'explore' ? exploreHasMoreRef : followingHasMoreRef;
      const setPosts = mode === 'explore' ? setExplorePosts : setFollowingPosts;
      const setLoading = mode === 'explore' ? setExploreLoading : setFollowingLoading;
      const setRefreshing = mode === 'explore' ? setExploreRefreshing : setFollowingRefreshing;

      if (busyRef.current) return;
      if (!reset && !hasMoreRef.current) return;

      busyRef.current = true;
      const nextPage = reset ? 0 : pageRef.current;

      if (reset) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const data = await fetchFeed(nextPage, FEED_PAGE_SIZE, userId, followingOnly);

        let toPersist: QuestionWithAnswers[] | null = null;

        if (reset) {
          setPosts(data);
          toPersist = data;
          prefetchFeedPostsImages(data);
        } else {
          setPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const newPosts = data.filter((p) => !existingIds.has(p.id));
            const merged = [...prev, ...newPosts];
            toPersist = merged;
            return merged;
          });
          prefetchNewFeedPageImages(data);
        }

        const rawCount =
          (data as QuestionWithAnswers[] & { _rawPageCount?: number })._rawPageCount ?? data.length;
        pageRef.current = nextPage + 1;
        hasMoreRef.current = rawCount >= FEED_PAGE_SIZE;
        if (mode === 'explore') setExploreHasMore(hasMoreRef.current);
        else setFollowingHasMore(hasMoreRef.current);

        if (toPersist !== null) {
          void writeFeedCache(
            mode,
            viewerUserIdRef.current,
            toPersist,
            pageRef.current,
            hasMoreRef.current,
          );
        }
      } catch (err) {
        console.error('Feed error:', err);
      } finally {
        busyRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  /** Stale-while-revalidate: hydrate from disk, then refresh page 0 in the background. */
  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      const cached = await readFeedCache('explore', viewerUserId);
      if (cancelled) return;
      if (cached?.posts.length) {
        setExplorePosts(cached.posts);
        explorePageRef.current = cached.page;
        exploreHasMoreRef.current = cached.hasMore;
        setExploreHasMore(cached.hasMore);
        prefetchFeedPostsImages(cached.posts);
      }
      if (cancelled) return;
      await load(true, null, 'explore');
    };

    void boot();

    return () => {
      cancelled = true;
    };
  }, [viewerUserId, load]);

  const refresh = useCallback(
    (userId?: string | null, mode: FeedMode = 'explore') => load(true, userId, mode),
    [load],
  );

  const loadMore = useCallback(
    (userId?: string | null, mode: FeedMode = 'explore') => load(false, userId, mode),
    [load],
  );

  const primeFollowing = useCallback(async () => {
    const cached = await readFeedCache('following', viewerUserIdRef.current);
    if (cached?.posts.length) {
      setFollowingPosts(cached.posts);
      followingPageRef.current = cached.page;
      followingHasMoreRef.current = cached.hasMore;
    }
    await load(true, null, 'following');
  }, [load]);

  /** Drop all posts by an author (e.g. after blocking from the feed menu). */
  const removePostsByAuthor = useCallback((authorId: string) => {
    setExplorePosts((prev) => {
      const next = prev.filter((p) => p.user_id !== authorId);
      if (next.length !== prev.length) {
        void writeFeedCache(
          'explore',
          viewerUserIdRef.current,
          next,
          explorePageRef.current,
          exploreHasMoreRef.current,
        );
      }
      return next;
    });
    setFollowingPosts((prev) => {
      const next = prev.filter((p) => p.user_id !== authorId);
      if (next.length !== prev.length) {
        void writeFeedCache(
          'following',
          viewerUserIdRef.current,
          next,
          followingPageRef.current,
          followingHasMoreRef.current,
        );
      }
      return next;
    });
  }, []);

  /** Drop a post from both tab caches after deletion, avoiding a full refetch. */
  const removePost = useCallback((postId: string) => {
    setExplorePosts((prev) => {
      const next = prev.filter((p) => p.id !== postId);
      if (next.length !== prev.length) {
        void writeFeedCache(
          'explore',
          viewerUserIdRef.current,
          next,
          explorePageRef.current,
          exploreHasMoreRef.current,
        );
      }
      return next;
    });
    setFollowingPosts((prev) => {
      const next = prev.filter((p) => p.id !== postId);
      if (next.length !== prev.length) {
        void writeFeedCache(
          'following',
          viewerUserIdRef.current,
          next,
          followingPageRef.current,
          followingHasMoreRef.current,
        );
      }
      return next;
    });
  }, []);

  const patchFeedPosts = useCallback(
    (apply: (prev: QuestionWithAnswers[]) => QuestionWithAnswers[]) => {
      setExplorePosts((prev) => {
        const next = apply(prev);
        if (next !== prev) {
          void writeFeedCache(
            'explore',
            viewerUserIdRef.current,
            next,
            explorePageRef.current,
            exploreHasMoreRef.current,
          );
        }
        return next;
      });
      setFollowingPosts((prev) => {
        const next = apply(prev);
        if (next !== prev) {
          void writeFeedCache(
            'following',
            viewerUserIdRef.current,
            next,
            followingPageRef.current,
            followingHasMoreRef.current,
          );
        }
        return next;
      });
    },
    [],
  );

  const patchPostReactions = useCallback(
    (patch: PostReactionPatch) => {
      patchFeedPosts((prev) => {
        let changed = false;
        const next = prev.map((p) => {
          if (p.id !== patch.postId) return p;
          changed = true;
          return {
            ...p,
            reaction_counts: patch.reaction_counts,
            user_reaction: patch.user_reaction,
          };
        });
        return changed ? next : prev;
      });
    },
    [patchFeedPosts],
  );

  const patchPostCommentCount = useCallback(
    (patch: PostCommentCountPatch) => {
      patchFeedPosts((prev) => {
        let changed = false;
        const next = prev.map((p) => {
          if (p.id !== patch.postId || p.comment_count === patch.commentCount) return p;
          changed = true;
          return {
            ...p,
            comment_count: patch.commentCount,
          };
        });
        return changed ? next : prev;
      });
    },
    [patchFeedPosts],
  );

  useEffect(() => subscribePostReactionChanged(patchPostReactions), [patchPostReactions]);
  useEffect(() => subscribePostCommentCountChanged(patchPostCommentCount), [patchPostCommentCount]);

  return {
    explorePosts,
    followingPosts,
    exploreLoading,
    followingLoading,
    exploreRefreshing,
    followingRefreshing,
    exploreHasMore,
    followingHasMore,
    refresh,
    loadMore,
    primeFollowing,
    removePost,
    removePostsByAuthor,
  };
}
