import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Animated,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  Platform,
  Modal,
  BackHandler,
  AppState,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SmartFeedSlideRow } from '../components/SmartFeedSlideRow';
import { PostCardSkeleton } from '../components/SkeletonLoader';
import { useFeed, type FeedMode } from '../hooks/useFeed';
import { useLeaderboardRanks } from '../hooks/useLeaderboardRanks';
import { SocialLabels } from '../constants/socialLabels';
import { useTheme } from '../contexts/ThemeContext';
import { subscribePostAuthorBlocked, subscribePostDeleted } from '../lib/postActions';
import { prefetchPostThumbnailsBatch } from '../lib/videoPrefetch';
import { consumeSmartFeedVideoHandoff } from '../lib/smartFeedVideoHandoff';
import {
  consumeSmartFeedPostFocus,
  subscribeSmartFeedPostFocus,
  type SmartFeedPostFocusReturnTo,
} from '../lib/smartFeedPostFocus';
import { setSmartFeedActiveSlideIndex } from '../lib/smartFeedActiveSlide';
import { subscribeSmartFeedPagerLock } from '../lib/smartFeedPagerLock';
import {
  filterSmartFeedPosts,
  getSmartFeedPostType,
  SMART_FEED_POST_TYPE_LABEL,
  SMART_FEED_POST_TYPES,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import {
  chunkSmartFeedTextPosts,
  SMART_FEED_TEXT_POSTS_PER_PAGE,
} from '../lib/smartFeedTextPages';
import { SmartFeedGridOverlay } from '../components/SmartFeedGridOverlay';
import type { QuestionWithAnswers } from '../types/database';
import type { MainTabParamList } from '../navigation/types';
import {
  computeSmartFeedCardMediaLayout,
  resolveSmartFeedCardFrameLayout,
} from '../lib/smartFeedLayout';
import { Spacing, FontSize, BorderRadius, tabBarOuterStyle } from '../constants/theme';
import { SmartFeedProfileDrawer } from '../components/SmartFeedProfileDrawer';
import {
  resumeSmartFeedVideoStream,
  SmartFeedVideoActiveProvider,
  suspendSmartFeedVideoStream,
  updateSmartFeedVideoStore,
} from '../contexts/SmartFeedVideoActiveContext';
import { SmartFeedCardPullRefreshScroll, SmartFeedPullRefreshHintPill, type SmartFeedPullPhase } from '../components/SmartFeedCardPullRefreshScroll';
import { SmartFeedSwipeHint } from '../components/SmartFeedSwipeHint';
import { SMART_FEED_CARD_BOTTOM_RESERVE } from '../lib/smartFeedChrome';
import {
  hasSeenSmartFeedSwipeHint,
  markSmartFeedSwipeHintSeen,
} from '../lib/smartFeedOnboardingStorage';
import { useAuth } from '../contexts/AuthContext';
import { useSmartFeedPreferences } from '../contexts/SmartFeedPreferencesContext';
import { Image } from 'expo-image';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';

const SMART_FEED_HEADER_BODY_HEIGHT = 42;
/** Second tap on the same active segment within this window triggers refresh. */
const SEGMENT_DOUBLE_TAP_MS = 400;
/**
 * The feed loads mixed content (text/photo/video) one page at a time, then this
 * screen filters to the active tab. A page can yield very few posts of the
 * selected type, so we keep pulling pages until the tab has enough slides (or
 * the feed is exhausted) — otherwise a tab can look empty while more exists.
 */
const SMART_FEED_AUTOFILL_MIN_SLIDES = 6;

/** Switch active slide once ~50% of the next page is visible. */
function pagerIndexForOffset(offset: number, pageWidth: number, count: number): number {
  if (pageWidth <= 0 || count <= 0) return 0;
  const raw = offset / pageWidth;
  const base = Math.floor(raw);
  const frac = raw - base;
  const index = frac >= 0.5 ? base + 1 : base;
  return Math.min(count - 1, Math.max(0, index));
}

export type SmartFeedVideoResume = {
  postId: string;
  positionMs: number;
  token: number;
};

interface SmartFeedScreenProps {
  userId?: string;
  /** Optional — Smart Feed cards are self-contained; omit to ignore card taps. */
  onPostPress?: (post: QuestionWithAnswers, feedPosts: QuestionWithAnswers[]) => void;
  onVideoTap?: (post: QuestionWithAnswers, positionMs: number, feedPosts: QuestionWithAnswers[]) => void;
  onUserPress: (userId: string) => void;
  onCreatePress: () => void;
}

function SmartFeedBackdrop({ primary, primaryLight, isDark }: { primary: string; primaryLight: string; isDark: boolean }) {
  const base = isDark ? '#0B0B12' : '#F4F3FF';
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="smartFeedGlowTop" cx="15%" cy="0%" rx="70%" ry="45%">
            <Stop offset="0" stopColor={primaryLight} stopOpacity={isDark ? 0.22 : 0.28} />
            <Stop offset="1" stopColor={base} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="smartFeedGlowBottom" cx="88%" cy="100%" rx="60%" ry="40%">
            <Stop offset="0" stopColor={primary} stopOpacity={isDark ? 0.16 : 0.12} />
            <Stop offset="1" stopColor={base} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={base} />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#smartFeedGlowTop)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#smartFeedGlowBottom)" />
      </Svg>
    </View>
  );
}

/** Defer heavy work until the UI is idle. RN removed InteractionManager. */
function runWhenIdle(task: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(task);
    return;
  }
  setTimeout(task, 0);
}

export function SmartFeedHeaderTitle() {
  const { colors } = useTheme();
  return (
    <Text style={[styles.headerTitleText, { color: colors.text }]}>Smart Feed</Text>
  );
}

/** Deterministic 32-bit mix so All-in-One feed order stays random per session/refresh without jumping on updates. */
function stableShuffleKey(id: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

function SmartFeedTypeHeader({
  activeType,
  allInOneFeed,
  onSelectType,
  feedMode,
  onSelectFeedMode,
  filterMenuOpen,
  onToggleFilterMenu,
  onCloseFilterMenu,
  topInset,
  user,
  onOpenDrawer,
  onOpenSearch,
}: {
  activeType: SmartFeedPostType;
  allInOneFeed: boolean;
  onSelectType: (type: SmartFeedPostType) => void;
  feedMode: FeedMode;
  onSelectFeedMode: (mode: FeedMode) => void;
  filterMenuOpen: boolean;
  onToggleFilterMenu: () => void;
  onCloseFilterMenu: () => void;
  topInset: number;
  user: ReturnType<typeof useAuth>['user'];
  onOpenDrawer: () => void;
  onOpenSearch: () => void;
}) {
  const { colors, isDark } = useTheme();
  const initial = (user?.display_name ?? 'U')[0]?.toUpperCase() ?? 'U';

  const handleSegmentPress = useCallback(
    (type: SmartFeedPostType) => {
      if (type !== activeType) {
        onCloseFilterMenu();
        onSelectType(type);
        return;
      }

      onToggleFilterMenu();
    },
    [activeType, onCloseFilterMenu, onSelectType, onToggleFilterMenu],
  );

  return (
    <View style={[styles.floatingHeader, { paddingTop: topInset + Spacing.xs }]} pointerEvents="box-none">
      <View style={styles.headerRow}>
        {/* Profile avatar — opens drawer */}
        <TouchableOpacity
          onPress={onOpenDrawer}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Open profile menu"
          style={[
            styles.headerAvatarBtn,
            {
              borderColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.85)',
              shadowColor: isDark ? '#000' : colors.primary,
              backgroundColor: isDark ? 'rgba(20,20,32,0.72)' : 'rgba(255,255,255,0.82)',
            },
          ]}
        >
          {user?.avatar_url ? (
            <Image
              source={{ uri: user.avatar_url }}
              style={styles.headerAvatarImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={0}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View style={[styles.headerAvatarFallback, { backgroundColor: colors.primary }]}>
              <Text style={[styles.headerAvatarInitial, { color: colors.white }]}>{initial}</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.segmentCenterSlot}>
          <View
            style={[
              styles.segmentGlassOuter,
              {
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.65)',
                shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.12)',
              },
            ]}
          >
            <View
              style={[
                styles.segmentBlur,
                {
                  backgroundColor: isDark ? 'rgba(18,18,28,0.78)' : 'rgba(255,255,255,0.86)',
                },
              ]}
            >
              <View style={styles.segmentTrack}>
                {allInOneFeed ? (
                  <TouchableOpacity
                    onPress={onToggleFilterMenu}
                    style={[
                      styles.segmentItem,
                      styles.segmentItemActive,
                      {
                        paddingHorizontal: Spacing.md,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.82)',
                        borderColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.95)',
                        shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.08)',
                      },
                    ]}
                    activeOpacity={0.88}
                    accessibilityRole="button"
                    accessibilityLabel="All in One feed filter"
                    accessibilityHint="Tap to filter all or hooked posts"
                  >
                    <View style={styles.segmentItemContent}>
                      <Ionicons
                        name="shuffle"
                        size={13}
                        color={colors.primary}
                        style={{ marginRight: 5 }}
                      />
                      <Text
                        style={[
                          styles.segmentLabel,
                          styles.segmentLabelActive,
                          { color: colors.primary },
                        ]}
                        numberOfLines={1}
                      >
                        All in One
                      </Text>
                      <Ionicons
                        name={filterMenuOpen ? 'chevron-up' : 'chevron-down'}
                        size={12}
                        color={colors.primary}
                        style={styles.segmentChevron}
                      />
                    </View>
                  </TouchableOpacity>
                ) : (
                  SMART_FEED_POST_TYPES.map((type) => {
                    const active = activeType === type;
                    return (
                      <TouchableOpacity
                        key={type}
                        onPress={() => handleSegmentPress(type)}
                        style={[
                          styles.segmentItem,
                          active && [
                            styles.segmentItemActive,
                            {
                              backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.82)',
                              borderColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.95)',
                              shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.08)',
                            },
                          ],
                        ]}
                        activeOpacity={0.88}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={SMART_FEED_POST_TYPE_LABEL[type]}
                        accessibilityHint={
                          active
                            ? 'Tap to filter all or hooked posts'
                            : `Show ${SMART_FEED_POST_TYPE_LABEL[type]} posts`
                        }
                      >
                        <View style={styles.segmentItemContent}>
                          <Text
                            style={[
                              styles.segmentLabel,
                              { color: active ? colors.primary : colors.textSecondary },
                              active && styles.segmentLabelActive,
                            ]}
                            numberOfLines={1}
                          >
                            {SMART_FEED_POST_TYPE_LABEL[type]}
                          </Text>
                          {active ? (
                            <Ionicons
                              name={filterMenuOpen ? 'chevron-up' : 'chevron-down'}
                              size={12}
                              color={colors.primary}
                              style={styles.segmentChevron}
                            />
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            </View>
          </View>
        </View>

        {/* Search icon */}
        <TouchableOpacity
          onPress={onOpenSearch}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Search"
          style={[
            styles.headerIconBtn,
            {
              borderColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.85)',
              shadowColor: isDark ? '#000' : colors.primary,
              backgroundColor: isDark ? 'rgba(20,20,32,0.72)' : 'rgba(255,255,255,0.82)',
            },
          ]}
        >
          <Ionicons name="search" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {filterMenuOpen ? (
        <View style={styles.filterDropdownWrap} pointerEvents="box-none">
          <View
            style={[
              styles.filterDropdownCard,
              {
                borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.85)',
                shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.16)',
              },
            ]}
          >
            <BlurView
              intensity={Platform.OS === 'ios' ? (isDark ? 64 : 76) : 52}
              tint={isDark ? 'dark' : 'light'}
              style={styles.filterDropdownBlur}
            >
              {(
                [
                  { mode: 'explore' as const, label: 'All', icon: 'globe-outline' as const },
                  { mode: 'following' as const, label: SocialLabels.hooked, icon: 'people-outline' as const },
                ] as const
              ).map((option, idx) => {
                const selected = feedMode === option.mode;
                return (
                  <React.Fragment key={option.mode}>
                    {idx > 0 ? (
                      <View
                        style={[
                          styles.filterDropdownDivider,
                          {
                            backgroundColor: isDark
                              ? 'rgba(255,255,255,0.10)'
                              : 'rgba(0,0,0,0.07)',
                          },
                        ]}
                      />
                    ) : null}
                    <TouchableOpacity
                      style={[
                        styles.filterDropdownItem,
                        selected && {
                          backgroundColor: isDark
                            ? 'rgba(255,255,255,0.10)'
                            : 'rgba(0,0,0,0.04)',
                        },
                      ]}
                      onPress={() => onSelectFeedMode(option.mode)}
                      activeOpacity={0.75}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Filter by ${option.label}`}
                    >
                      <Ionicons
                        name={option.icon}
                        size={16}
                        color={selected ? colors.primary : colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.filterDropdownLabel,
                          { color: selected ? colors.primary : colors.text },
                          selected && styles.filterDropdownLabelActive,
                        ]}
                      >
                        {option.label}
                      </Text>
                      {selected ? (
                        <Ionicons name="checkmark" size={16} color={colors.primary} />
                      ) : null}
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </BlurView>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function SmartFeedScreen({
  userId,
  onPostPress,
  onVideoTap,
  onUserPress,
  onCreatePress,
}: SmartFeedScreenProps) {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList> & NativeStackNavigationProp<RootStackParamList>>();
  const isTabFocused = useIsFocused();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { allInOneFeed } = useSmartFeedPreferences();
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 1_000_000));
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeVideoPostId, setActiveVideoPostId] = useState<string | null>(null);
  const [videoResume, setVideoResume] = useState<SmartFeedVideoResume | null>(null);
  const [activeTextPostId, setActiveTextPostId] = useState<string | null>(null);
  const [gridActive, setGridActive] = useState(false);
  const [gridPageIndex, setGridPageIndex] = useState(0);
  const [contentType, setContentType] = useState<SmartFeedPostType>('text');
  const [feedMode, setFeedMode] = useState<FeedMode>('explore');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  /** When set (e.g. from Search or Notifications), the feed shows only this post until the user exits or refreshes. */
  const [searchFocusPost, setSearchFocusPost] = useState<QuestionWithAnswers | null>(null);
  const [focusReturnTo, setFocusReturnTo] = useState<SmartFeedPostFocusReturnTo | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pullPhase, setPullPhase] = useState<SmartFeedPullPhase>('idle');
  const [showSwipeHint, setShowSwipeHint] = useState(false);

  const {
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
  } = useFeed(userId);

  const { rankByPostId } = useLeaderboardRanks();
  const allPosts = feedMode === 'following' ? followingPosts : explorePosts;
  const hasMore = feedMode === 'following' ? followingHasMore : exploreHasMore;
  const posts = useMemo(() => {
    if (searchFocusPost) {
      if (!allInOneFeed && getSmartFeedPostType(searchFocusPost) !== contentType) return [];
      return [searchFocusPost];
    }
    if (allInOneFeed) {
      return [...allPosts].sort(
        (a, b) => stableShuffleKey(a.id, shuffleSeed) - stableShuffleKey(b.id, shuffleSeed),
      );
    }
    return filterSmartFeedPosts(allPosts, contentType);
  }, [allInOneFeed, allPosts, contentType, searchFocusPost, shuffleSeed]);

  useEffect(() => {
    if (allInOneFeed) {
      setGridActive(false);
      gridActiveRef.current = false;
      setShuffleSeed((s) => (s + 1) | 0);
    }
  }, [allInOneFeed]);
  const isOwnPostDetailFocus = Boolean(
    searchFocusPost && userId && searchFocusPost.user_id === userId,
  );
  const isPostDetailFocus = Boolean(
    searchFocusPost && (isOwnPostDetailFocus || focusReturnTo),
  );
  const showFeedHeader = !isPostDetailFocus;
  const gridPages = useMemo(() => chunkSmartFeedTextPosts(posts), [posts]);
  const listData = posts;
  const loading = feedMode === 'following' ? followingLoading : exploreLoading;
  const refreshing = feedMode === 'following' ? followingRefreshing : exploreRefreshing;
  const slideTopInset = showFeedHeader
    ? insets.top + SMART_FEED_HEADER_BODY_HEIGHT + Spacing.xs
    : insets.top + Spacing.sm;
  const cardOffsetY = slideTopInset + Spacing.xs;
  const scrollX = useRef(new Animated.Value(0)).current;

  const listRef = useRef<Animated.FlatList<QuestionWithAnswers>>(null);
  const postsRef = useRef(posts);
  const gridPagesRef = useRef(gridPages);
  const listDataRef = useRef(listData);
  const gridActiveRef = useRef(gridActive);
  const drawerOpenRef = useRef(drawerOpen);
  const screenWidthRef = useRef(screenWidth);
  const activeIndexRef = useRef(activeIndex);
  const activeVideoPostIdRef = useRef(activeVideoPostId);
  const lastPagerIndexRef = useRef(0);
  const onPostPressRef = useRef(onPostPress);
  const onVideoTapRef = useRef(onVideoTap);
  const onUserPressRef = useRef(onUserPress);
  const loadMoreLockRef = useRef(false);
  const handleLoadMoreRef = useRef<() => void>(() => { });
  postsRef.current = posts;
  gridPagesRef.current = gridPages;
  listDataRef.current = listData;
  gridActiveRef.current = gridActive;
  drawerOpenRef.current = drawerOpen;
  screenWidthRef.current = screenWidth;
  activeIndexRef.current = activeIndex;
  activeVideoPostIdRef.current = activeVideoPostId;
  onPostPressRef.current = onPostPress;
  onVideoTapRef.current = onVideoTap;
  onUserPressRef.current = onUserPress;

  const visibleTabBarStyle = useMemo(
    () => ({
      ...tabBarOuterStyle(colors),
      position: 'absolute' as const,
      bottom: 0,
      left: 0,
      right: 0,
      opacity: 1,
    }),
    [colors],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
      tabBarStyle: visibleTabBarStyle,
    });
  }, [navigation, visibleTabBarStyle]);

  const lastAppliedPostFocusAtRef = useRef(0);

  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setIsAppActive(state === 'active');
    });
    return () => sub.remove();
  }, []);

  /** Video post ids within the live-player window (active card + next card only to reduce thermal load). */
  const mountIdsAroundIndex = useCallback((index: number): string[] => {
    const ids: string[] = [];
    for (let i = Math.max(0, index); i <= index + 1 && i < listDataRef.current.length; i++) {
      const entry = listDataRef.current[i];
      if (entry?.video_url) ids.push(entry.id);
    }
    return ids;
  }, []);

  const applyPostFocus = useCallback(
    (post: QuestionWithAnswers, returnTo?: SmartFeedPostFocusReturnTo) => {
      const type = getSmartFeedPostType(post);
      lastAppliedPostFocusAtRef.current = Date.now();
      setSearchFocusPost(post);
      setFocusReturnTo(returnTo ?? null);
      setContentType(type);
      setGridActive(false);
      gridActiveRef.current = false;
      setActiveTextPostId(type === 'text' ? post.id : null);
      setActiveVideoPostId(post.video_url ? post.id : null);
      activeIndexRef.current = 0;
      lastPagerIndexRef.current = 0;
      setSmartFeedActiveSlideIndex(0);
      setActiveIndex(0);
      scrollX.setValue(0);
      requestAnimationFrame(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
      });
    },
    [scrollX],
  );

  useEffect(() => {
    return subscribeSmartFeedPostFocus(() => {
      const postFocus = consumeSmartFeedPostFocus();
      if (postFocus) {
        applyPostFocus(postFocus.post, postFocus.returnTo);
      }
    });
  }, [applyPostFocus]);

  useFocusEffect(
    useCallback(() => {
      let resumeFrameId: number | null = null;

      // Explicit post focus (e.g. from Profile / Search / Notifications) takes priority
      // over any stale video-resume handoff.
      const postFocus = consumeSmartFeedPostFocus();
      if (postFocus) {
        consumeSmartFeedVideoHandoff();
        resumeSmartFeedVideoStream();
        applyPostFocus(postFocus.post, postFocus.returnTo);
        return;
      }

      const videoHandoff = consumeSmartFeedVideoHandoff();
      if (videoHandoff) {
        // Ignore a `beforeRemove` video handoff triggered while popping straight into an
        // explicit post focus (e.g. Video Detail -> Profile -> Text/Photo post -> Main).
        if (Date.now() - lastAppliedPostFocusAtRef.current < 1500) {
          resumeSmartFeedVideoStream();
          return;
        }
        const resumePayload: SmartFeedVideoResume = {
          postId: videoHandoff.postId,
          positionMs: videoHandoff.positionMs,
          token: Date.now(),
        };
        const targetIndex = postsRef.current.findIndex((p) => p.id === videoHandoff.postId);
        const resolvedIndex = targetIndex >= 0 ? targetIndex : activeIndexRef.current;
        const needsScroll = targetIndex >= 0 && targetIndex !== activeIndexRef.current;

        activeVideoPostIdRef.current = videoHandoff.postId;
        setActiveVideoPostId(videoHandoff.postId);
        setVideoResume(resumePayload);
        if (needsScroll) {
          activeIndexRef.current = targetIndex;
          setSmartFeedActiveSlideIndex(targetIndex);
          setActiveIndex(targetIndex);
          scrollX.setValue(targetIndex * screenWidthRef.current);
        }

        // Wait one frame so SmartFeedVideoDetailScreen finishes detaching its native <VideoView>
        // before the card <VideoView> attaches to the same shared VideoPlayer — then flip
        // streamSuspended + playbackEnabled + videoResume atomically so playback never pauses.
        resumeFrameId = requestAnimationFrame(() => {
          resumeFrameId = null;
          if (needsScroll) {
            listRef.current?.scrollToOffset({
              offset: targetIndex * screenWidthRef.current,
              animated: false,
            });
          }
          updateSmartFeedVideoStore({
            streamSuspended: false,
            activePostId: videoHandoff.postId,
            playbackEnabled: !gridActiveRef.current && !drawerOpenRef.current,
            videoResume: resumePayload,
            mountPostIds: mountIdsAroundIndex(resolvedIndex),
          });
        });
        return () => {
          if (resumeFrameId !== null) cancelAnimationFrame(resumeFrameId);
        };
      }

      // Normal tab focus — resume stream atomically with playback enabled.
      updateSmartFeedVideoStore({
        streamSuspended: false,
        activePostId: activeVideoPostIdRef.current,
        playbackEnabled: !gridActiveRef.current && !drawerOpenRef.current,
        mountPostIds: mountIdsAroundIndex(activeIndexRef.current),
      });
      return undefined;
    }, [applyPostFocus, mountIdsAroundIndex, scrollX]),
  );

  useEffect(() => {
    return subscribePostAuthorBlocked((authorId) => {
      removePostsByAuthor(authorId);
    });
  }, [removePostsByAuthor]);

  useEffect(() => {
    return subscribePostDeleted((postId) => {
      removePost(postId);
      setSearchFocusPost((prev) => (prev?.id === postId ? null : prev));
    });
  }, [removePost]);

  const pagerScrollEnabledRef = useRef(true);
  pagerScrollEnabledRef.current = listData.length > 1 && !gridActive;

  useEffect(() => {
    return subscribeSmartFeedPagerLock((locked) => {
      const target = listRef.current as { setNativeProps?: (props: { scrollEnabled: boolean }) => void } | null;
      target?.setNativeProps?.({ scrollEnabled: !locked && pagerScrollEnabledRef.current });
    });
  }, []);

  useEffect(() => {
    if (activeIndex >= listData.length) {
      const next = Math.max(0, listData.length - 1);
      activeIndexRef.current = next;
      setSmartFeedActiveSlideIndex(next);
      setActiveIndex(next);
    }
  }, [activeIndex, listData.length]);

  useEffect(() => {
    activeIndexRef.current = 0;
    setSmartFeedActiveSlideIndex(0);
    setActiveIndex(0);
    const focusedTextId =
      searchFocusPost && getSmartFeedPostType(searchFocusPost) === 'text'
        ? searchFocusPost.id
        : null;
    setActiveTextPostId(contentType === 'text' ? focusedTextId : null);
    setGridActive(false);
    gridActiveRef.current = false;
    setGridPageIndex(0);
    lastPagerIndexRef.current = 0;
    scrollX.setValue(0);
    const first = posts[0];
    setActiveVideoPostId(first?.video_url ? first.id : null);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [contentType, scrollX]); // eslint-disable-line react-hooks/exhaustive-deps -- reset pager when filter changes

  useEffect(() => {
    if (posts.length === 0) {
      if (activeVideoPostIdRef.current !== null) {
        activeVideoPostIdRef.current = null;
        setActiveVideoPostId(null);
      }
      return;
    }
    const safeIdx = Math.min(activeIndex, posts.length - 1);
    const currentItem = posts[safeIdx];
    const expectedVideoId = currentItem?.video_url ? currentItem.id : null;
    if (activeVideoPostId !== expectedVideoId) {
      activeVideoPostIdRef.current = expectedVideoId;
      setActiveVideoPostId(expectedVideoId);
    }
  }, [posts, activeIndex, activeVideoPostId]);

  const scrollToPostIndex = useCallback(
    (postIndex: number) => {
      const w = screenWidthRef.current;
      if (w <= 0 || postIndex < 0) return;
      const offset = postIndex * w;
      activeIndexRef.current = postIndex;
      lastPagerIndexRef.current = postIndex;
      setSmartFeedActiveSlideIndex(postIndex);
      scrollX.setValue(offset);
      listRef.current?.scrollToOffset({ offset, animated: false });
      setActiveIndex(postIndex);
    },
    [scrollX],
  );

  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const w = screenWidthRef.current;
          if (w <= 0) return;
          const offset = e.nativeEvent.contentOffset.x;
          const index = pagerIndexForOffset(offset, w, listDataRef.current.length);
          if (index === lastPagerIndexRef.current) return;
          if (index < 0 || index >= listDataRef.current.length) return;
          lastPagerIndexRef.current = index;
          syncVideoActiveDuringScrollRef.current(index);
        },
      }),
    [scrollX],
  );

  const handleSelectContentType = useCallback((type: SmartFeedPostType) => {
    setFilterMenuOpen(false);
    setSearchFocusPost(null);
    setFocusReturnTo(null);
    setContentType(type);
  }, []);

  const handleSelectFeedMode = useCallback(
    (nextMode: FeedMode) => {
      setFilterMenuOpen(false);
      setSearchFocusPost(null);
      setFocusReturnTo(null);
      setVideoResume(null);
      activeIndexRef.current = 0;
      setSmartFeedActiveSlideIndex(0);
      setActiveIndex(0);
      scrollX.setValue(0);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      setFeedMode(nextMode);
      if (nextMode === 'following') {
        void primeFollowing();
      }
    },
    [primeFollowing, scrollX],
  );

  // Explore feed must surface every user's posts, so we never pass the viewer id
  // (a non-null id makes fetchFeed filter to that single author's posts).
  const handleRefreshActiveTab = useCallback(() => {
    setSearchFocusPost(null);
    setFocusReturnTo(null);
    setVideoResume(null);
    activeIndexRef.current = 0;
    setSmartFeedActiveSlideIndex(0);
    setActiveIndex(0);
    scrollX.setValue(0);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    if (allInOneFeed) {
      setShuffleSeed((s) => (s + 1) | 0);
    }
    void refresh(null, feedMode);
  }, [allInOneFeed, refresh, feedMode, scrollX]);

  const handlePullPhaseChange = useCallback((phase: SmartFeedPullPhase) => {
    setPullPhase(phase);
  }, []);

  useEffect(() => {
    setPullPhase('idle');
  }, [activeIndex]);

  useEffect(() => {
    if (!refreshing) setPullPhase('idle');
  }, [refreshing]);

  const showPullHintOverlay = refreshing || pullPhase !== 'idle';

  const dismissSwipeHint = useCallback(() => {
    setShowSwipeHint(false);
    if (userId) void markSmartFeedSwipeHintSeen(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId || !isTabFocused || searchFocusPost || listData.length < 2) {
      setShowSwipeHint(false);
      return;
    }

    let cancelled = false;
    void hasSeenSmartFeedSwipeHint(userId).then((seen) => {
      if (!cancelled && !seen) setShowSwipeHint(true);
    });

    return () => {
      cancelled = true;
    };
  }, [userId, isTabFocused, searchFocusPost, listData.length]);

  useEffect(() => {
    if (showSwipeHint && activeIndex > 0) {
      dismissSwipeHint();
    }
  }, [showSwipeHint, activeIndex, dismissSwipeHint]);

  const handleLoadMore = useCallback(() => {
    if (searchFocusPost || loadMoreLockRef.current || loading || allPosts.length === 0) return;
    loadMoreLockRef.current = true;
    void loadMore(null, feedMode).finally(() => {
      loadMoreLockRef.current = false;
    });
  }, [loadMore, feedMode, loading, allPosts.length, searchFocusPost]);

  handleLoadMoreRef.current = handleLoadMore;

  // Prefetch a small buffer ahead of the active slide (or grid page) without draining
  // the entire explore feed into VirtualizedList all at once.
  useEffect(() => {
    if (searchFocusPost || loading || refreshing) return;
    if (!hasMore) return;
    if (allPosts.length === 0) return;
    const minBuffered = gridActive
      ? (gridPageIndex + 2) * SMART_FEED_TEXT_POSTS_PER_PAGE
      : Math.max(6, activeIndex + 4);
    if (posts.length >= minBuffered) return;
    handleLoadMoreRef.current();
  }, [
    activeIndex,
    allPosts.length,
    contentType,
    exploreHasMore,
    gridActive,
    gridPageIndex,
    loading,
    posts.length,
    refreshing,
    searchFocusPost,
  ]);

  const handlePostPressById = useCallback((postId: string) => {
    const p = postsRef.current.find((x) => x.id === postId);
    if (p && onPostPressRef.current) onPostPressRef.current(p, postsRef.current);
  }, []);

  const handleVideoTapById = useCallback((postId: string, positionMs: number) => {
    const p = postsRef.current.find((x) => x.id === postId);
    if (!p) return;
    // Hand exclusive AVPlayer ownership to the full-screen scroll before navigate.
    suspendSmartFeedVideoStream();
    onVideoTapRef.current?.(p, positionMs, postsRef.current);
  }, []);

  const handleUserPress = useCallback((uid: string) => {
    onUserPressRef.current(uid);
  }, []);

  const handleOpenInsights = useCallback(
    (postId: string) => navigation.navigate('Insights', { postId }),
    [navigation],
  );

  const handleAuthorBlocked = useCallback(
    (authorId: string) => {
      removePostsByAuthor(authorId);
    },
    [removePostsByAuthor],
  );

  const navigateBackFromFocus = useCallback(
    (returnTarget: SmartFeedPostFocusReturnTo | null) => {
      if (returnTarget?.type === 'tab') {
        navigation.navigate(returnTarget.screen);
        return;
      }
      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    },
    [navigation],
  );

  const handlePostDeleted = useCallback(
    (postId: string) => {
      removePost(postId);
      setSearchFocusPost((prev) => {
        if (prev?.id !== postId) return prev;
        const target = focusReturnTo;
        setFocusReturnTo(null);
        requestAnimationFrame(() => navigateBackFromFocus(target));
        return null;
      });
    },
    [focusReturnTo, navigateBackFromFocus, removePost],
  );

  const handleExitOwnPostDetail = useCallback(() => {
    const target = focusReturnTo;
    setSearchFocusPost(null);
    setFocusReturnTo(null);
    navigateBackFromFocus(target);
  }, [focusReturnTo, navigateBackFromFocus]);

  useEffect(() => {
    if (!isTabFocused || !isPostDetailFocus) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleExitOwnPostDetail();
      return true;
    });
    return () => sub.remove();
  }, [handleExitOwnPostDetail, isTabFocused, isPostDetailFocus]);

  const handleToggleGrid = useCallback((sourcePostIndex?: number) => {
    if (gridActiveRef.current) {
      gridActiveRef.current = false;
      setGridActive(false);
      return;
    }

    const postIndex = sourcePostIndex ?? activeIndexRef.current;
    const pageIndex = Math.floor(postIndex / SMART_FEED_TEXT_POSTS_PER_PAGE);
    const pages = gridPagesRef.current;
    const safePageIndex = Math.max(0, Math.min(pageIndex, Math.max(0, pages.length - 1)));
    const allPosts = postsRef.current;
    setGridPageIndex(safePageIndex);
    setActiveTextPostId(allPosts[postIndex]?.id ?? pages[safePageIndex]?.posts[0]?.id ?? null);
    gridActiveRef.current = true;
    setGridActive(true);
  }, []);

  const handleCloseGrid = useCallback(() => {
    gridActiveRef.current = false;
    setGridActive(false);
  }, []);

  const handleOpenGridPost = useCallback(
    (postId: string) => {
      const postIndex = postsRef.current.findIndex((post) => post.id === postId);
      if (postIndex < 0) return;
      gridActiveRef.current = false;
      scrollToPostIndex(postIndex);
      setActiveTextPostId(postId);
      setGridActive(false);
    },
    [scrollToPostIndex],
  );

  const handleGridPageIndexChange = useCallback((pageIndex: number) => {
    setGridPageIndex(pageIndex);
  }, []);

  const prefetchSmartFeedWindow = useCallback((index: number) => {
    const entries = listDataRef.current;
    if (entries.length === 0) return;

    const thumbStart = Math.max(0, index - 2);
    const thumbEnd = Math.min(entries.length, index + 4);
    prefetchPostThumbnailsBatch(entries.slice(thumbStart, thumbEnd));
  }, []);

  const applyActiveSlideIndex = useCallback((index: number) => {
    if (gridActiveRef.current) return;
    if (index < 0 || index >= listDataRef.current.length) return;

    const item = listDataRef.current[index];
    activeIndexRef.current = index;
    setSmartFeedActiveSlideIndex(index);
    setActiveIndex(index);

    const nextId = item.video_url ? item.id : null;
    activeVideoPostIdRef.current = nextId;
    setActiveVideoPostId(nextId);
    setVideoResume((prev) => (prev && nextId && prev.postId === nextId ? prev : null));
    setActiveTextPostId(null);

    runWhenIdle(() => {
      prefetchSmartFeedWindow(index);
    });
  }, [prefetchSmartFeedWindow]);

  const syncVideoActiveDuringScroll = useCallback(
    (index: number) => {
      if (gridActiveRef.current) return;
      if (index < 0 || index >= listDataRef.current.length) return;

      const item = listDataRef.current[index];
      const nextId = item.video_url ? item.id : null;
      if (nextId === activeVideoPostIdRef.current) return;

      activeVideoPostIdRef.current = nextId;
      activeIndexRef.current = index;
      setSmartFeedActiveSlideIndex(index);
      setVideoResume(null);
      // Clear any previous full-view resume token so card swipes always start fresh from 0:00,
      // and flip active playback immediately on the single visible card.
      updateSmartFeedVideoStore({
        activePostId: nextId,
        playbackEnabled: isTabFocused && !gridActiveRef.current,
        videoResume: null,
      });
    },
    [isTabFocused],
  );

  const applyActiveSlideIndexRef = useRef(applyActiveSlideIndex);
  applyActiveSlideIndexRef.current = applyActiveSlideIndex;
  const syncVideoActiveDuringScrollRef = useRef(syncVideoActiveDuringScroll);
  syncVideoActiveDuringScrollRef.current = syncVideoActiveDuringScroll;

  const handleMomentumScrollEnd = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const w = screenWidthRef.current;
    if (w <= 0) return;
    const index = pagerIndexForOffset(e.nativeEvent.contentOffset.x, w, listDataRef.current.length);
    lastPagerIndexRef.current = index;
    applyActiveSlideIndexRef.current(index);

    if (index >= listDataRef.current.length - 2) {
      handleLoadMoreRef.current();
    }
  }, []);

  const videoListWindowSize = 3;
  const videoListInitialRender = 1;

  const slideKeyExtractor = useCallback((item: QuestionWithAnswers) => item.id, []);
  const slideGetItemLayout = useCallback(
    (_: ArrayLike<QuestionWithAnswers> | null | undefined, index: number) => ({
      length: screenWidth,
      offset: screenWidth * index,
      index,
    }),
    [screenWidth],
  );

  const slideHeight = screenHeight;
  const cardFrameLayout = useMemo(
    () => resolveSmartFeedCardFrameLayout(screenWidth),
    [screenWidth],
  );
  const mediaLayout = useMemo(
    () => computeSmartFeedCardMediaLayout(cardFrameLayout.cardContentWidth, 'default'),
    [cardFrameLayout.cardContentWidth],
  );

  useEffect(() => {
    activeVideoPostIdRef.current = activeVideoPostId;
    updateSmartFeedVideoStore({
      activePostId: activeVideoPostId,
      playbackEnabled: isAppActive && isTabFocused && !gridActive && !drawerOpen,
      videoResume,
      mountPostIds: isAppActive ? mountIdsAroundIndex(activeIndexRef.current) : [],
    });
  }, [activeVideoPostId, isAppActive, isTabFocused, gridActive, drawerOpen, videoResume, activeIndex, listData, mountIdsAroundIndex]);

  const renderSlide = useCallback(
    ({ item, index }: { item: QuestionWithAnswers; index: number }) => (
      <SmartFeedSlideRow
        item={item}
        index={index}
        scrollX={scrollX}
        slideHeight={slideHeight}
        screenWidth={screenWidth}
        screenHeight={screenHeight}
        cardOffsetY={cardOffsetY}
        bottomInset={insets.bottom}
        mediaLayout={mediaLayout}
        leaderboardRank={rankByPostId[item.id]}
        viewerUserId={userId}
        refreshing={refreshing}
        gridActive={gridActive}
        selectedTextPostId={activeTextPostId}
        onSelectTextPostId={setActiveTextPostId}
        onToggleTextQuad={handleToggleGrid}
        onPullPhaseChange={handlePullPhaseChange}
        onRefresh={handleRefreshActiveTab}
        onPostPressId={handlePostPressById}
        onVideoTapId={handleVideoTapById}
        onUserPress={handleUserPress}
        onDeleted={handlePostDeleted}
        onAuthorBlocked={handleAuthorBlocked}
        onOpenInsights={handleOpenInsights}
      />
    ),
    [
      activeTextPostId,
      cardOffsetY,
      handleAuthorBlocked,
      handlePostPressById,
      handleRefreshActiveTab,
      handlePullPhaseChange,
      handleToggleGrid,
      handleOpenInsights,
      handleUserPress,
      handleVideoTapById,
      insets.bottom,
      rankByPostId,
      gridActive,
      refreshing,
      handlePostDeleted,
      screenWidth,
      scrollX,
      slideHeight,
      screenHeight,
      mediaLayout,
      userId,
    ],
  );

  const listEmpty = useMemo(() => {
    const emptyCopy: Record<SmartFeedPostType, { title: string; body: string; icon: keyof typeof Ionicons.glyphMap }> = {
      text: {
        title: 'No text posts yet',
        body: 'Text-only questions will appear here when people ask without photos or video.',
        icon: 'document-text-outline',
      },
      photo: {
        title: 'No photo posts yet',
        body: 'Image questions will appear here — swipe through them one at a time.',
        icon: 'image-outline',
      },
      video: {
        title: 'No video posts yet',
        body: 'Video questions will appear here when creators share clips.',
        icon: 'videocam-outline',
      },
    };
    const isHookedFilter = feedMode === 'following';
    const copy = isHookedFilter
      ? {
        title: 'No hooked posts yet',
        body: 'Posts from people you hook will appear here.',
        icon: 'people-outline' as const,
      }
      : emptyCopy[contentType];

    if (loading || refreshing) {
      return (
        <View style={[styles.emptySlide, { width: screenWidth, height: slideHeight }]}>
          <PostCardSkeleton maxWidthPercent={100} />
        </View>
      );
    }
    return (
      <SmartFeedCardPullRefreshScroll
        style={{ width: screenWidth, height: slideHeight }}
        refreshing={refreshing}
        onRefresh={handleRefreshActiveTab}
        onPullPhaseChange={handlePullPhaseChange}
        contentContainerStyle={[
          styles.emptySlide,
          { paddingTop: cardOffsetY, paddingHorizontal: Spacing.lg, flexGrow: 1 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.borderLight, flex: 1 }]}>
          <View style={[styles.emptyIconRing, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name={copy.icon} size={28} color={colors.primary} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>{copy.title}</Text>
          <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{copy.body}</Text>
          {isHookedFilter ? (
            <TouchableOpacity
              style={[styles.emptyCta, { backgroundColor: colors.primary }]}
              onPress={() => handleSelectFeedMode('explore')}
              activeOpacity={0.9}
            >
              <Ionicons name="globe-outline" size={18} color={colors.white} style={{ marginRight: Spacing.sm }} />
              <Text style={[styles.emptyCtaText, { color: colors.white }]}>Show all posts</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.emptyCta, { backgroundColor: colors.primary }]}
              onPress={onCreatePress}
              activeOpacity={0.9}
            >
              <Ionicons name="sparkles-outline" size={18} color={colors.white} style={{ marginRight: Spacing.sm }} />
              <Text style={[styles.emptyCtaText, { color: colors.white }]}>Ask a question</Text>
            </TouchableOpacity>
          )}
        </View>
      </SmartFeedCardPullRefreshScroll>
    );
  }, [cardOffsetY, colors, contentType, feedMode, handlePullPhaseChange, handleRefreshActiveTab, handleSelectFeedMode, loading, onCreatePress, refreshing, screenWidth, slideHeight]);

  return (
    <View style={styles.screen}>
      <SmartFeedBackdrop primary={colors.primary} primaryLight={colors.primaryLight} isDark={isDark} />

      {showFeedHeader && filterMenuOpen ? (
        <Pressable
          style={styles.filterDismissBackdrop}
          onPress={() => setFilterMenuOpen(false)}
          accessibilityLabel="Close feed filter menu"
        />
      ) : null}

      {showFeedHeader ? (
        <SmartFeedTypeHeader
          activeType={contentType}
          allInOneFeed={allInOneFeed}
          onSelectType={handleSelectContentType}
          feedMode={feedMode}
          onSelectFeedMode={handleSelectFeedMode}
          filterMenuOpen={filterMenuOpen}
          onToggleFilterMenu={() => setFilterMenuOpen((prev) => !prev)}
          onCloseFilterMenu={() => setFilterMenuOpen(false)}
          topInset={insets.top}
          user={user}
          onOpenDrawer={() => {
            setFilterMenuOpen(false);
            setDrawerOpen(true);
          }}
          onOpenSearch={() => {
            setFilterMenuOpen(false);
            navigation.push('Search', { fromProfileNav: true });
          }}
        />
      ) : null}

      {isPostDetailFocus ? (
        <TouchableOpacity
          style={[
            styles.ownPostDetailBackBtn,
            {
              top: insets.top + Spacing.sm,
              backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : colors.surface,
              borderColor: colors.borderLight,
            },
          ]}
          onPress={handleExitOwnPostDetail}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </TouchableOpacity>
      ) : null}

      {showPullHintOverlay ? (
        <View
          style={[styles.pullHintOverlay, { top: cardOffsetY }]}
          pointerEvents="none"
        >
          <SmartFeedPullRefreshHintPill phase={pullPhase} refreshing={refreshing} />
        </View>
      ) : null}

      {showSwipeHint ? (
        <View
          style={[
            styles.swipeHintOverlay,
            { bottom: insets.bottom + SMART_FEED_CARD_BOTTOM_RESERVE + Spacing.lg },
          ]}
          pointerEvents="box-none"
        >
          <SmartFeedSwipeHint onDismiss={dismissSwipeHint} />
        </View>
      ) : null}

      <Modal
        visible={drawerOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => setDrawerOpen(false)}
      >
        <SmartFeedProfileDrawer
          visible={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onOpenProfile={() => userId && onUserPress(userId)}
          onOpenLeaderboard={() => navigation.navigate('Leaderboard')}
          onOpenInsights={() => navigation.navigate('Insights', {})}
          onOpenSettings={() => navigation.navigate('Settings')}
          onOpenSaved={() => {
            if (userId) navigation.navigate('UserProfile', { userId, initialTab: 'saved' });
          }}
        />
      </Modal>

      <SmartFeedVideoActiveProvider>
        <Animated.FlatList
          key={`${feedMode}-${allInOneFeed ? 'all' : contentType}`}
          ref={listRef}
          data={listData}
          renderItem={renderSlide}
          keyExtractor={slideKeyExtractor}
          horizontal
          pagingEnabled
          scrollEnabled={listData.length > 1 && !gridActive}
          pointerEvents={gridActive ? 'none' : 'auto'}
          showsHorizontalScrollIndicator={false}
          style={[styles.slideList, gridActive ? styles.slideListUnderGrid : null]}
          contentContainerStyle={listData.length === 0 ? styles.slideListEmpty : undefined}
          ListEmptyComponent={listEmpty}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          extraData={gridActive}
          getItemLayout={slideGetItemLayout}
          initialNumToRender={videoListInitialRender}
          maxToRenderPerBatch={2}
          updateCellsBatchingPeriod={16}
          windowSize={videoListWindowSize}
          removeClippedSubviews={Platform.OS === 'android'}
          bounces={listData.length > 1 && !gridActive}
          decelerationRate="fast"
          overScrollMode="never"
        />
      </SmartFeedVideoActiveProvider>

      {gridActive && gridPages.length > 0 ? (
        <SmartFeedGridOverlay
          contentType={contentType}
          gridPages={gridPages}
          pageIndex={gridPageIndex}
          screenWidth={screenWidth}
          slideHeight={slideHeight}
          cardOffsetY={cardOffsetY}
          cardContentWidth={cardFrameLayout.cardContentWidth}
          cardHorizontalInset={cardFrameLayout.cardHorizontalInset}
          bottomInset={insets.bottom}
          viewerUserId={userId}
          onOpenGridPost={handleOpenGridPost}
          onUserPress={handleUserPress}
          onCloseGrid={handleCloseGrid}
          onPageIndexChange={handleGridPageIndexChange}
        />
      ) : null}

      {loading && posts.length > 0 ? (
        <View style={[styles.loadingPill, { backgroundColor: isDark ? 'rgba(20,20,28,0.82)' : 'rgba(255,255,255,0.82)' }]} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  ownPostDetailBackBtn: {
    position: 'absolute',
    left: Spacing.lg,
    zIndex: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slideList: {
    ...StyleSheet.absoluteFill,
  },
  slideListUnderGrid: {
    opacity: 0,
  },
  slideListEmpty: {
    flexGrow: 1,
  },
  emptySlide: {
    justifyContent: 'flex-start',
    alignItems: 'stretch',
    paddingHorizontal: Spacing.lg,
  },
  emptyCard: {
    width: '100%',
    padding: Spacing.xxl,
    borderRadius: BorderRadius.xl + 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 8,
  },
  emptyIconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
  },
  emptyTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  emptyBody: {
    fontSize: FontSize.md,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: Spacing.xl,
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
  },
  emptyCtaText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  loadingPill: {
    position: 'absolute',
    top: '50%',
    alignSelf: 'center',
    padding: Spacing.sm,
    borderRadius: BorderRadius.full,
    zIndex: 4,
  },
  floatingHeader: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 5,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  pullHintOverlay: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
    zIndex: 6,
    alignItems: 'center',
  },
  swipeHintOverlay: {
    position: 'absolute',
    left: Spacing.lg,
    right: Spacing.lg,
    zIndex: 7,
    alignItems: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  segmentCenterSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
    minWidth: 0,
  },
  headerAvatarBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexShrink: 0,
    ...Platform.select({
      ios: { shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.14, shadowRadius: 6 },
      android: { elevation: 3 },
    }),
  },
  headerAvatarImage: {
    width: '100%',
    height: '100%',
  },
  headerAvatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarInitial: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  headerIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    ...Platform.select({
      ios: { shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.14, shadowRadius: 6 },
      android: { elevation: 3 },
    }),
  },
  segmentGlassOuter: {
    width: '100%',
    maxWidth: 268,
    borderRadius: BorderRadius.lg + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 4,
  },
  segmentBlur: {
    borderRadius: BorderRadius.lg + 2,
    overflow: 'hidden',
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 2,
    gap: 2,
  },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.md,
    minWidth: 0,
  },
  segmentItemActive: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    flexShrink: 1,
  },
  segmentLabelActive: {
    fontWeight: '800',
  },
  segmentItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  segmentChevron: {
    marginTop: 1,
  },
  filterDismissBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 4,
  },
  filterDropdownWrap: {
    alignItems: 'center',
    marginTop: Spacing.xs + 2,
  },
  filterDropdownCard: {
    width: 172,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 8,
  },
  filterDropdownBlur: {
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  filterDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  filterDropdownDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.sm,
  },
  filterDropdownLabel: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  filterDropdownLabelActive: {
    fontWeight: '700',
  },
  headerTitleText: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
});
