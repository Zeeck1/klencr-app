import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  Animated,
  PanResponder,
  Platform,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { PostCard } from './PostCard';
import { SmartFeedVideoHero } from './SmartFeedVideoHero';
import { SmartFeedPhotoHero } from './SmartFeedPhotoHero';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import { useSmartFeedPreferences } from '../contexts/SmartFeedPreferencesContext';
import type { QuestionWithAnswers } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import {
  computeSmartFeedVideoHeroMetrics,
  computeSmartFeedPhotoHeroMetrics,
  SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  type SmartFeedMediaLayout,
} from '../lib/smartFeedMediaFrame';
import { Spacing } from '../constants/theme';

const SMART_FEED_SECTION_SCROLL_INSET = 56;
/** Card frame already reserves space for the floating tab bar. */
const SMART_FEED_SCROLL_CONTENT_BOTTOM_PADDING = Spacing.sm;
const SWIPE_UP_ADVICE_CAPTURE_PX = 14;
const SWIPE_UP_ADVICE_OPEN_PX = 42;
const SWIPE_UP_ADVICE_FLICK_PX = 18;
const SWIPE_UP_ADVICE_FLICK_VY = 0.35;
const SWIPE_UP_ADVICE_AXIS_RATIO = 1.4;
const SCROLL_BOTTOM_TOLERANCE_PX = 12;
const SCROLL_TOP_CURVE_RADIUS = 26;
const SCROLL_TOP_FADE_HEIGHT = 40;

type ScrollableRef = Animated.ScrollView | null;

function scrollAnimatedScrollViewToY(
  scrollRef: ScrollableRef,
  y: number,
  animated = true,
) {
  if (!scrollRef) return;

  const targetY = Math.max(0, y);

  const node = scrollRef as unknown as {
    scrollTo?: (opts: { y: number; animated?: boolean }) => void;
    getScrollResponder?: () => { scrollTo?: (opts: { y: number; animated?: boolean }) => void } | null;
  };

  if (typeof node.scrollTo === 'function') {
    node.scrollTo({ y: targetY, animated });
    return;
  }

  const responder = node.getScrollResponder?.();
  if (responder && typeof responder.scrollTo === 'function') {
    responder.scrollTo({ y: targetY, animated });
  }
}

type SmartFeedSlideProps = {
  post: QuestionWithAnswers;
  index: number;
  screenWidth: number;
  screenHeight: number;
  /** Inner padding at top of the card (below type pill). */
  contentPaddingTop: number;
  bottomInset: number;
  /** Text cards shrink-wrap to content instead of filling the slide. */
  contentSized?: boolean;
  /** Max height for content-sized cards (shell + inner scroll). */
  maxCardHeight?: number;
  mediaLayout: SmartFeedMediaLayout;
  leaderboardRank?: LeaderboardRank;
  viewerUserId?: string;
  onPostPressId: (postId: string) => void;
  onVideoTapId: (postId: string, positionMs: number) => void;
  onUserPress: (userId: string) => void;
  onDeleted: (postId: string) => void;
  onAuthorBlocked: (authorId: string) => void;
  onOpenInsights?: (postId: string) => void;
  smartSlideTextQuadActive?: boolean;
  onToggleTextQuad?: () => void;
  /** Text card: AI or advices panel opened — parent switches from centered to top layout. */
  onSmartFeedExpandedChange?: (expanded: boolean) => void;
  /** True when AI/advices open — scroll from top of card (not vertically centered). */
  smartFeedTopAligned?: boolean;
  /** Optional ref wired to open the post's Advice sheet from parent gestures. */
  openAdvicesRef?: React.MutableRefObject<(() => void) | null>;
};

function SmartFeedSlideComponent({
  post,
  index: _index,
  screenWidth,
  screenHeight,
  contentPaddingTop,
  bottomInset,
  contentSized = false,
  maxCardHeight,
  mediaLayout,
  leaderboardRank,
  viewerUserId,
  onPostPressId,
  onVideoTapId,
  onUserPress,
  onDeleted,
  onAuthorBlocked,
  onOpenInsights,
  smartSlideTextQuadActive = false,
  onToggleTextQuad,
  onSmartFeedExpandedChange,
  smartFeedTopAligned = false,
  openAdvicesRef: externalOpenAdvicesRef,
}: SmartFeedSlideProps) {
  const { colors } = useTheme();
  const scrollY = useRef(new Animated.Value(0)).current;
  const openMenuRef = useRef<(() => void) | null>(null);
  const internalOpenAdvicesRef = useRef<(() => void) | null>(null);
  const openAdvicesRef = externalOpenAdvicesRef ?? internalOpenAdvicesRef;
  const imageViewerOpenRef = useRef(false);
  const imageViewerCooldownUntilRef = useRef(0);
  const hasUserScrolledRef = useRef(false);
  const pinnedPostIdRef = useRef<string | null>(null);
  const layoutMetricsRef = useRef<
    ReturnType<typeof computeSmartFeedVideoHeroMetrics> | null
  >(null);
  const scrollViewRef = useRef<Animated.ScrollView>(null);
  const scrollContentRef = useRef<View>(null);
  const [textContentHeight, setTextContentHeight] = useState(0);

  const hasPhoto = Boolean(post.image_url && !post.video_url);
  const hasStickyMedia = Boolean(post.video_url || hasPhoto);

  const { swipeDownToAdvice } = useSmartFeedPreferences();
  const swipeDownToAdviceRef = useRef(swipeDownToAdvice);
  swipeDownToAdviceRef.current = swipeDownToAdvice;
  const scrollMetricsRef = useRef({ y: 0, contentHeight: 0, layoutHeight: 0 });
  const startedOnHeroRef = useRef(false);
  const canInnerScrollRef = useRef(true);

  const metrics = useMemo(() => {
    if (post.video_url) {
      return computeSmartFeedVideoHeroMetrics(screenWidth, screenHeight);
    }
    if (hasPhoto) {
      return computeSmartFeedPhotoHeroMetrics(screenWidth, screenHeight);
    }
    return null;
  }, [post.video_url, hasPhoto, screenWidth, screenHeight]);

  const layoutMetrics = useMemo(() => {
    if (!metrics) {
      layoutMetricsRef.current = null;
      pinnedPostIdRef.current = null;
      return null;
    }
    if (pinnedPostIdRef.current !== post.id) {
      pinnedPostIdRef.current = post.id;
      layoutMetricsRef.current = metrics;
      return metrics;
    }
    if (!hasUserScrolledRef.current) {
      layoutMetricsRef.current = metrics;
    }
    return layoutMetricsRef.current;
  }, [metrics, post.id]);

  useEffect(() => {
    scrollY.setValue(0);
    hasUserScrolledRef.current = false;
    pinnedPostIdRef.current = null;
    layoutMetricsRef.current = null;
    scrollMetricsRef.current = { y: 0, contentHeight: 0, layoutHeight: 0 };
    startedOnHeroRef.current = false;
    setTextContentHeight(0);
  }, [post.id, scrollY]);

  useEffect(() => {
    const listenerId = scrollY.addListener(({ value }) => {
      if (value > 0.5) hasUserScrolledRef.current = true;
    });
    return () => {
      scrollY.removeListener(listenerId);
    };
  }, [scrollY]);

  const stickyTop = contentPaddingTop;

  const animatedClipHeight = useMemo(() => {
    if (!layoutMetrics) return null;
    return scrollY.interpolate({
      inputRange: [0, layoutMetrics.collapseDistance],
      outputRange: [layoutMetrics.maxOuterHeight, layoutMetrics.minOuterHeight],
      extrapolate: 'clamp',
    });
  }, [layoutMetrics, scrollY]);

  /** Drives media scale only through the collapse phase — stays at min after that. */
  const collapseScrollY = useMemo(() => {
    if (!layoutMetrics) return scrollY;
    return scrollY.interpolate({
      inputRange: [0, layoutMetrics.collapseDistance, layoutMetrics.collapseDistance + 1],
      outputRange: [0, layoutMetrics.collapseDistance, layoutMetrics.collapseDistance],
      extrapolate: 'clamp',
    });
  }, [layoutMetrics, scrollY]);

  const collapseProgress = useMemo(() => {
    const dist = layoutMetrics?.collapseDistance ?? 0;
    if (dist <= 0) return scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, 0], extrapolate: 'clamp' });
    const start = Math.max(0, dist - 8);
    const end = dist + 14;
    return scrollY.interpolate({
      inputRange: [start, end],
      outputRange: [0, 1],
      extrapolate: 'clamp',
    });
  }, [layoutMetrics?.collapseDistance, scrollY]);

  const scrollSheetTopRadius = useMemo(
    () =>
      collapseProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, SCROLL_TOP_CURVE_RADIUS],
        extrapolate: 'clamp',
      }),
    [collapseProgress],
  );

  const stickyMediaTop = hasStickyMedia ? 0 : stickyTop;
  const stickyMediaMinHeight = layoutMetrics?.minOuterHeight ?? 0;
  const stickyMediaCollapsePadding = layoutMetrics?.collapseDistance ?? 0;
  const contentScrollMarginTop = stickyMediaTop + stickyMediaMinHeight;

  const scrollToSectionOffset = useCallback(
    (anchorY: number) => {
      const scroll = scrollViewRef.current;
      if (!scroll) return;

      const minScrollY = layoutMetrics?.collapseDistance ?? 0;
      const targetY = Math.max(minScrollY, anchorY - SMART_FEED_SECTION_SCROLL_INSET);

      hasUserScrolledRef.current = true;
      scrollAnimatedScrollViewToY(scroll, targetY, true);
    },
    [layoutMetrics?.collapseDistance],
  );

  const resetScrollPosition = useCallback(() => {
    const scroll = scrollViewRef.current;
    if (!scroll) return;

    hasUserScrolledRef.current = false;
    scrollAnimatedScrollViewToY(scroll, 0, true);
  }, []);

  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: false,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          scrollMetricsRef.current.y = contentOffset.y;
          if (contentSize?.height > 0) {
            scrollMetricsRef.current.contentHeight = contentSize.height;
          }
          if (layoutMeasurement?.height > 0) {
            scrollMetricsRef.current.layoutHeight = layoutMeasurement.height;
          }
        },
      }),
    [scrollY],
  );

  const handleScrollViewLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) scrollMetricsRef.current.layoutHeight = h;
  }, []);

  const isScrollAtBottom = useCallback(() => {
    if (!canInnerScrollRef.current) return true;
    const { y, contentHeight, layoutHeight } = scrollMetricsRef.current;
    if (contentHeight <= 0 || layoutHeight <= 0) return true;
    const maxScrollY = Math.max(0, contentHeight - layoutHeight);
    if (maxScrollY <= 6) return true;
    return y >= maxScrollY - SCROLL_BOTTOM_TOLERANCE_PX;
  }, []);

  const swipeUpAdvicePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gs) => {
          if (imageViewerOpenRef.current || Date.now() < imageViewerCooldownUntilRef.current) {
            return false;
          }
          if (!swipeDownToAdviceRef.current) return false;
          if (gs.dy >= -SWIPE_UP_ADVICE_CAPTURE_PX) return false;
          if (Math.abs(gs.dy) <= Math.abs(gs.dx) * SWIPE_UP_ADVICE_AXIS_RATIO) return false;
          if (hasStickyMedia && startedOnHeroRef.current) return true;
          return isScrollAtBottom();
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gs) => {
          startedOnHeroRef.current = false;
          if (imageViewerOpenRef.current || Date.now() < imageViewerCooldownUntilRef.current) {
            return;
          }
          if (!swipeDownToAdviceRef.current) return;
          const verticalDominant =
            Math.abs(gs.dy) > Math.abs(gs.dx) * (SWIPE_UP_ADVICE_AXIS_RATIO - 0.1);
          const triggered =
            verticalDominant &&
            (gs.dy < -SWIPE_UP_ADVICE_OPEN_PX ||
              (gs.dy < -SWIPE_UP_ADVICE_FLICK_PX && gs.vy < -SWIPE_UP_ADVICE_FLICK_VY));
          if (triggered) {
            openAdvicesRef.current?.();
          }
        },
        onPanResponderTerminate: () => {
          startedOnHeroRef.current = false;
        },
      }),
    [hasStickyMedia, isScrollAtBottom, openAdvicesRef],
  );

  const handlePhotoViewerVisibleChange = useCallback((visible: boolean) => {
    imageViewerOpenRef.current = visible;
    startedOnHeroRef.current = false;
    if (!visible) {
      imageViewerCooldownUntilRef.current = Date.now() + 350;
    }
  }, []);

  const handleVideoTap = useCallback(
    (positionMs: number) => {
      onVideoTapId(post.id, positionMs);
    },
    [onVideoTapId, post.id],
  );

  const smartSlidePostCardProps = {
    post,
    variant: 'smartSlide' as const,
    mediaLayout,
    onPostPressId,
    onVideoTapId,
    onUserPress,
    viewerUserId,
    onDeleted,
    onAuthorBlocked,
    leaderboardRank,
    onScrollToSection: scrollToSectionOffset,
    onResetScroll: resetScrollPosition,
    smartSlideScrollContentRef: scrollContentRef,
    smartSlideTextQuadActive,
    onToggleTextQuad,
    smartFeedContentSized: contentSized,
    smartFeedCardWidth: screenWidth,
    onSmartFeedExpandedChange,
    onOpenInsights,
    openAdvicesRef,
  };

  const mediaContentScroll =
    layoutMetrics && animatedClipHeight && hasStickyMedia ? (
      <PostCard
        {...smartSlidePostCardProps}
        smartSlideVideoContent={Boolean(post.video_url)}
        smartSlidePhotoContent={hasPhoto}
        smartSlideHideMedia
        openPostMenuRef={openMenuRef}
      />
    ) : null;

  if (hasStickyMedia && layoutMetrics && animatedClipHeight) {
    canInnerScrollRef.current = true;
    return (
      <View
        style={[styles.slide, { width: screenWidth }]}
        {...swipeUpAdvicePan.panHandlers}
      >
        <Animated.View
          style={[
            styles.mediaHeader,
            hasStickyMedia ? styles.mediaHeaderHeroRadius : null,
            {
              top: stickyMediaTop,
              height: animatedClipHeight,
            },
          ]}
          pointerEvents="box-none"
          onTouchStart={() => {
            startedOnHeroRef.current = true;
          }}
        >
          {post.video_url ? (
            <SmartFeedVideoHero
              post={post}
              width={screenWidth}
              metrics={layoutMetrics}
              scrollY={collapseScrollY}
              onVideoTap={handleVideoTap}
              onOpenPostMenu={() => openMenuRef.current?.()}
              onToggleGrid={onToggleTextQuad}
              gridActive={smartSlideTextQuadActive}
              leaderboardRank={leaderboardRank}
            />
          ) : (
            <SmartFeedPhotoHero
              post={post}
              width={screenWidth}
              metrics={layoutMetrics}
              scrollY={collapseScrollY}
              onOpenPostMenu={() => openMenuRef.current?.()}
              onToggleGrid={onToggleTextQuad}
              gridActive={smartSlideTextQuadActive}
              leaderboardRank={leaderboardRank}
              onViewerVisibleChange={handlePhotoViewerVisibleChange}
            />
          )}
        </Animated.View>

        <Animated.View
          style={[
            styles.scrollSheetWrap,
            {
              marginTop: contentScrollMarginTop,
              backgroundColor: colors.surface,
              borderTopLeftRadius: scrollSheetTopRadius,
              borderTopRightRadius: scrollSheetTopRadius,
            },
          ]}
        >
          <Animated.ScrollView
            ref={scrollViewRef}
            style={styles.contentScroll}
            contentContainerStyle={[
              styles.contentScrollInner,
              {
                paddingTop: stickyMediaCollapsePadding + Spacing.sm,
                paddingBottom: bottomInset + SMART_FEED_SCROLL_CONTENT_BOTTOM_PADDING,
              },
            ]}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
            scrollEventThrottle={16}
            onScroll={handleScroll}
            onLayout={handleScrollViewLayout}
            onContentSizeChange={(_w, h) => {
              if (h > 0) scrollMetricsRef.current.contentHeight = h;
            }}
            onTouchStart={() => {
              startedOnHeroRef.current = false;
            }}
            overScrollMode="never"
            bounces={false}
          >
            <View ref={scrollContentRef} collapsable={false}>
              {mediaContentScroll}
            </View>
          </Animated.ScrollView>

          {/* Borderless top fade mask so scrolled text dissolves smoothly beneath the docked media */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.scrollSheetTopFade,
              {
                opacity: collapseProgress,
                borderTopLeftRadius: SCROLL_TOP_CURVE_RADIUS,
                borderTopRightRadius: SCROLL_TOP_CURVE_RADIUS,
              },
            ]}
          >
            <Svg width="100%" height={SCROLL_TOP_FADE_HEIGHT} preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={`scroll-curve-fade-${post.id}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={colors.surface} stopOpacity="1" />
                  <Stop offset="0.24" stopColor={colors.surface} stopOpacity="1" />
                  <Stop offset="0.6" stopColor={colors.surface} stopOpacity="0.52" />
                  <Stop offset="1" stopColor={colors.surface} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect
                x="0"
                y="0"
                width="100%"
                height={SCROLL_TOP_FADE_HEIGHT}
                fill={`url(#scroll-curve-fade-${post.id})`}
              />
            </Svg>
          </Animated.View>
        </Animated.View>
      </View>
    );
  }

  const postCard = (
    <PostCard
      {...smartSlidePostCardProps}
      smartSlideHideMedia={false}
    />
  );

  const textScrollOverflows =
    contentSized &&
    maxCardHeight != null &&
    textContentHeight > 0 &&
    textContentHeight > maxCardHeight + 2;

  const textScrollEnabled = !contentSized || maxCardHeight == null || textScrollOverflows;
  canInnerScrollRef.current = textScrollEnabled;

  /** Centered mode: card hugs content height (capped), not full viewport. */
  const textScrollShrinkWrap =
    contentSized &&
    !smartFeedTopAligned &&
    textContentHeight > 0 &&
    !textScrollOverflows;

  const textScrollStyle =
    contentSized && maxCardHeight != null
      ? {
        maxHeight: maxCardHeight,
        width: screenWidth,
        flexGrow: 0,
        flexShrink: 1,
        ...(textScrollShrinkWrap ? { height: textContentHeight } : null),
      }
      : styles.contentScroll;

  const textSlideStyle =
    contentSized && maxCardHeight != null
      ? [styles.slideContentSized, { width: screenWidth, maxHeight: maxCardHeight }]
      : [styles.slide, { width: screenWidth }];

  return (
    <View style={textSlideStyle} {...swipeUpAdvicePan.panHandlers}>
      <Animated.ScrollView
        ref={scrollViewRef}
        style={textScrollStyle}
        contentContainerStyle={[
          styles.contentScrollInner,
          contentSized ? styles.contentScrollInnerSized : null,
          {
            paddingTop: contentPaddingTop,
            paddingBottom: bottomInset + SMART_FEED_SCROLL_CONTENT_BOTTOM_PADDING,
          },
        ]}
        showsVerticalScrollIndicator={textScrollOverflows}
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onLayout={handleScrollViewLayout}
        overScrollMode="never"
        bounces={contentSized}
        scrollEnabled={textScrollEnabled}
        onContentSizeChange={(_width, height) => {
          if (height > 0) scrollMetricsRef.current.contentHeight = height;
          if (!contentSized) return;
          /** Layout height can under-count stacked scripts; avoid shrink-wrap clipping. */
          const glyphBuffer = Platform.OS === 'android' ? 20 : 10;
          const next = Math.ceil(height) + glyphBuffer;
          setTextContentHeight((prev) => (prev === next ? prev : next));
        }}
      >
        <View ref={scrollContentRef} collapsable={false}>
          {postCard}
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  slide: {
    flex: 1,
  },
  slideContentSized: {
    flexGrow: 0,
    flexShrink: 1,
    alignSelf: 'stretch',
  },
  mediaHeader: {
    position: 'absolute',
    left: 0,
    right: 0,
    width: '100%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-start',
    zIndex: 2,
  },
  mediaHeaderHeroRadius: {
    borderBottomLeftRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
    borderBottomRightRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  },
  scrollSheetWrap: {
    flex: 1,
    overflow: 'hidden',
    borderCurve: 'continuous',
    zIndex: 1,
  },
  scrollSheetTopFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: SCROLL_TOP_FADE_HEIGHT,
    borderCurve: 'continuous',
    overflow: 'hidden',
    zIndex: 4,
  },
  contentScroll: {
    flex: 1,
  },
  contentScrollInner: {},
  contentScrollInnerSized: {
    flexGrow: 0,
    overflow: 'visible',
    paddingVertical: 2,
  },
});

export const SmartFeedSlide = memo(SmartFeedSlideComponent);
