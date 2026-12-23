import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  StyleSheet,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { SmartFeedSlide } from './SmartFeedSlide';
import { SmartFeedTextQuadSlide } from './SmartFeedTextQuadSlide';
import { SmartFeedCardShell } from './SmartFeedCardShell';
import { SmartFeedCardPullRefreshScroll, type SmartFeedPullPhase } from './SmartFeedCardPullRefreshScroll';
import { getSmartFeedPostType } from '../lib/smartFeedPostType';
import { useSmartFeedPreferences } from '../contexts/SmartFeedPreferencesContext';
import type { QuestionWithAnswers } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import type { SmartFeedMediaLayout } from '../lib/smartFeedMediaFrame';
import { Spacing } from '../constants/theme';
import { SMART_FEED_CARD_BOTTOM_RESERVE } from '../lib/smartFeedChrome';
import {
  resolveSmartFeedCardFrameLayout,
  SMART_FEED_CARD_HORIZONTAL_INSET,
} from '../lib/smartFeedLayout';

export { SMART_FEED_CARD_HORIZONTAL_INSET, SMART_FEED_CARD_BOTTOM_RESERVE };

type SmartFeedCarouselItemProps = {
  post?: QuestionWithAnswers;
  textPosts?: QuestionWithAnswers[];
  selectedTextPostId?: string | null;
  onSelectTextPostId?: (postId: string) => void;
  index: number;
  scrollX: Animated.Value;
  slideHeight: number;
  screenWidth: number;
  screenHeight: number;
  cardOffsetY: number;
  bottomInset: number;
  mediaLayout: SmartFeedMediaLayout;
  leaderboardRank?: LeaderboardRank;
  viewerUserId?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  showPullHint?: boolean;
  onPullPhaseChange?: (phase: SmartFeedPullPhase) => void;
  onPostPressId: (postId: string) => void;
  onOpenGridPost?: (postId: string) => void;
  onVideoTapId: (postId: string, positionMs: number) => void;
  onUserPress: (userId: string) => void;
  onDeleted: (postId: string) => void;
  onAuthorBlocked: (authorId: string) => void;
  onOpenInsights?: (postId: string) => void;
  textQuadActive?: boolean;
  onToggleTextQuad?: () => void;
  rankByPostId?: Record<string, LeaderboardRank>;
  initialOpenAdvices?: boolean;
};

function SmartFeedCarouselItemComponent({
  post,
  textPosts,
  selectedTextPostId = null,
  onSelectTextPostId,
  index,
  scrollX,
  slideHeight,
  screenWidth,
  screenHeight,
  cardOffsetY,
  bottomInset,
  mediaLayout,
  leaderboardRank,
  viewerUserId,
  refreshing = false,
  onRefresh,
  showPullHint = true,
  onPullPhaseChange,
  onPostPressId,
  onOpenGridPost,
  onVideoTapId,
  onUserPress,
  onDeleted,
  onAuthorBlocked,
  onOpenInsights,
  textQuadActive = false,
  onToggleTextQuad,
  rankByPostId,
  initialOpenAdvices = false,
}: SmartFeedCarouselItemProps) {
  const pageWidth = screenWidth;
  const cardBottom = bottomInset + SMART_FEED_CARD_BOTTOM_RESERVE;
  const resolvedPost = post ?? textPosts?.[0];
  const postType = resolvedPost ? getSmartFeedPostType(resolvedPost) : null;
  const isTextQuad = Boolean(textPosts && textPosts.length > 0);
  const animatedCardStyle = useMemo(() => {
    const inputRange = [(index - 1) * pageWidth, index * pageWidth, (index + 1) * pageWidth];
    const sideScale = 0.9;
    const sideTranslateY = 22;
    const transforms = [
      {
        scale: scrollX.interpolate({
          inputRange,
          outputRange: [sideScale, 1, sideScale],
          extrapolate: 'clamp',
        }),
      },
      {
        translateY: scrollX.interpolate({
          inputRange,
          outputRange: [sideTranslateY, 0, sideTranslateY],
          extrapolate: 'clamp',
        }),
      },
    ];
    return { transform: transforms };
  }, [index, pageWidth, scrollX]);

  const isTextSingle = postType === 'text' && !isTextQuad;
  const isMediaSingle = !isTextQuad && postType != null;
  const maxCardHeight = slideHeight - cardOffsetY - cardBottom;
  const cardFrame = useMemo(() => resolveSmartFeedCardFrameLayout(screenWidth), [screenWidth]);
  const { cardContentWidth, cardHorizontalInset, isTablet } = cardFrame;
  const mediaCardHeight = isMediaSingle
    ? Math.min(
      maxCardHeight,
      Math.max(
        Math.min(maxCardHeight, 400),
        Math.round(Math.min(maxCardHeight * 0.78, cardContentWidth * 1.35)),
      ),
    )
    : undefined;
  const innerWidth = cardContentWidth;
  const cardFrameLayoutStyle = useMemo(
    () => ({
      marginHorizontal: cardHorizontalInset,
      maxWidth: cardContentWidth,
      width: cardContentWidth,
      alignSelf: 'center' as const,
      ...(isTablet && !isMediaSingle ? { flex: 1, maxHeight: maxCardHeight } : null),
    }),
    [cardHorizontalInset, cardContentWidth, isTablet, isMediaSingle, maxCardHeight],
  );
  const [smartFeedExpanded, setSmartFeedExpanded] = useState(false);
  const openAdvicesRef = useRef<(() => void) | null>(null);
  const didInitialOpenAdvicesRef = useRef(false);

  useEffect(() => {
    if (!initialOpenAdvices || didInitialOpenAdvicesRef.current) return;
    didInitialOpenAdvicesRef.current = true;
    const t = setTimeout(() => {
      openAdvicesRef.current?.();
    }, 140);
    return () => clearTimeout(t);
  }, [initialOpenAdvices]);
  const outerScrollRef = useRef<{
    scrollTo?: (opts: { y: number; animated?: boolean }) => void;
    getNode?: () => { scrollTo?: (opts: { y: number; animated?: boolean }) => void } | null;
  } | null>(null);
  const overscrollAdviceFiredRef = useRef(false);
  const overscrollResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoCaptionScrollLockedRef = useRef(false);

  const handlePhotoCaptionScrollLockChange = useCallback((locked: boolean) => {
    photoCaptionScrollLockedRef.current = locked;
  }, []);

  const clearOverscrollResetTimer = useCallback(() => {
    if (overscrollResetTimerRef.current) {
      clearTimeout(overscrollResetTimerRef.current);
      overscrollResetTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearOverscrollResetTimer(), [clearOverscrollResetTimer]);

  useEffect(() => {
    setSmartFeedExpanded(false);
    overscrollAdviceFiredRef.current = false;
    clearOverscrollResetTimer();
  }, [resolvedPost?.id, isTextQuad, clearOverscrollResetTimer]);

  const handleSmartFeedExpandedChange = useCallback((expanded: boolean) => {
    setSmartFeedExpanded(expanded);
  }, []);

  const { swipeDownToAdvice } = useSmartFeedPreferences();
  const canScrollDownToAdvice = swipeDownToAdvice && !isTextQuad && postType != null;

  const resetOuterScrollToRest = useCallback(() => {
    const node = outerScrollRef.current;
    if (!node) return;
    if (typeof node.scrollTo === 'function') {
      node.scrollTo({ y: 0, animated: false });
      return;
    }
    node.getNode?.()?.scrollTo?.({ y: 0, animated: false });
  }, []);

  const handleOuterScrollBeginDrag = useCallback(() => {
    clearOverscrollResetTimer();
    overscrollAdviceFiredRef.current = false;
  }, [clearOverscrollResetTimer]);

  const handleOuterScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!canScrollDownToAdvice || photoCaptionScrollLockedRef.current) return;
      const y = e.nativeEvent.contentOffset.y;
      if (y > 28 && !overscrollAdviceFiredRef.current) {
        overscrollAdviceFiredRef.current = true;
        openAdvicesRef.current?.();
        clearOverscrollResetTimer();
        // Modal presentation interrupts ScrollView touch end, so ensure flag & offset reset cleanly
        // behind the sheet and every subsequent swipe opens reliably.
        overscrollResetTimerRef.current = setTimeout(() => {
          overscrollResetTimerRef.current = null;
          overscrollAdviceFiredRef.current = false;
          resetOuterScrollToRest();
        }, 280);
      } else if (y <= 4) {
        overscrollAdviceFiredRef.current = false;
      }
    },
    [canScrollDownToAdvice, clearOverscrollResetTimer, resetOuterScrollToRest],
  );

  const handleOuterScrollEndDrag = useCallback(() => {
    clearOverscrollResetTimer();
    overscrollAdviceFiredRef.current = false;
  }, [clearOverscrollResetTimer]);

  if (!resolvedPost) return null;

  /** All text-only cards (until AI/Advices opens) and photo/video cards stay vertically centered. */
  const textCardCentered = isTextSingle && !smartFeedExpanded;
  const cardCentered = textCardCentered || isMediaSingle;

  return (
    <Animated.View style={[styles.page, { width: pageWidth, height: slideHeight }]}>
      <SmartFeedCardPullRefreshScroll
        pullScrollRef={outerScrollRef}
        style={styles.pageScroll}
        showPullHint={showPullHint}
        onPullPhaseChange={onPullPhaseChange}
        refreshing={refreshing}
        onRefresh={onRefresh ?? (() => { })}
        onScrollBeginDrag={canScrollDownToAdvice ? handleOuterScrollBeginDrag : undefined}
        onScroll={canScrollDownToAdvice ? handleOuterScroll : undefined}
        onScrollEndDrag={canScrollDownToAdvice ? handleOuterScrollEndDrag : undefined}
        contentContainerStyle={[
          styles.pageScrollContent,
          cardCentered
            ? {
              paddingTop: cardOffsetY,
              paddingBottom: cardBottom,
              minHeight: slideHeight,
              justifyContent: 'center',
            }
            : {
              paddingTop: cardOffsetY,
              paddingBottom: cardBottom,
              minHeight: slideHeight,
            },
        ]}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View
          style={[
            styles.cardFrame,
            isMediaSingle ? styles.cardFramePhoto : styles.cardFrameFill,
            {
              ...cardFrameLayoutStyle,
              ...(mediaCardHeight != null ? { height: mediaCardHeight + 52 } : null),
              maxHeight: maxCardHeight,
            },
            animatedCardStyle,
          ]}
        >
          {isMediaSingle ? (
            <SmartFeedSlide
              key={`single-${resolvedPost.id}`}
              post={resolvedPost}
              index={index}
              screenWidth={innerWidth}
              screenHeight={screenHeight}
              contentPaddingTop={Spacing.sm}
              bottomInset={0}
              contentSized={false}
              mediaLayout={mediaLayout}
              leaderboardRank={leaderboardRank}
              viewerUserId={viewerUserId}
              onPostPressId={onPostPressId}
              onVideoTapId={onVideoTapId}
              onUserPress={onUserPress}
              onDeleted={onDeleted}
              onAuthorBlocked={onAuthorBlocked}
              onOpenInsights={onOpenInsights}
              smartSlideTextQuadActive={textQuadActive}
              onToggleTextQuad={onToggleTextQuad}
              onSmartFeedExpandedChange={handleSmartFeedExpandedChange}
              smartFeedTopAligned={smartFeedExpanded}
              openAdvicesRef={openAdvicesRef}
              onPhotoCaptionScrollLockChange={handlePhotoCaptionScrollLockChange}
            />
          ) : (
            <SmartFeedCardShell
              postType={postType}
              variant={postType === 'video' ? 'video' : postType}
              contentSized={isTextSingle}
            >
              {isTextQuad && textPosts ? (
                <SmartFeedTextQuadSlide
                  key={`quad-${textPosts.map((entry) => entry.id).join(':')}`}
                  posts={textPosts}
                  screenWidth={innerWidth}
                  maxCardHeight={maxCardHeight}
                  viewerUserId={viewerUserId}
                  onOpenGridPost={onOpenGridPost ?? onPostPressId}
                  onUserPress={onUserPress}
                  onToggleTextQuad={onToggleTextQuad}
                />
              ) : (
                <SmartFeedSlide
                  key={`single-${resolvedPost.id}`}
                  post={resolvedPost}
                  index={index}
                  screenWidth={innerWidth}
                  screenHeight={screenHeight}
                  contentPaddingTop={Spacing.sm}
                  bottomInset={0}
                  contentSized={isTextSingle}
                  maxCardHeight={isTextSingle ? maxCardHeight : undefined}
                  mediaLayout={mediaLayout}
                  leaderboardRank={leaderboardRank}
                  viewerUserId={viewerUserId}
                  onPostPressId={onPostPressId}
                  onVideoTapId={onVideoTapId}
                  onUserPress={onUserPress}
                  onDeleted={onDeleted}
                  onAuthorBlocked={onAuthorBlocked}
                  onOpenInsights={onOpenInsights}
                  smartSlideTextQuadActive={textQuadActive}
                  onToggleTextQuad={onToggleTextQuad}
                  onSmartFeedExpandedChange={handleSmartFeedExpandedChange}
                  smartFeedTopAligned={smartFeedExpanded}
                  openAdvicesRef={openAdvicesRef}
                />
              )}
            </SmartFeedCardShell>
          )}
        </Animated.View>
      </SmartFeedCardPullRefreshScroll>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: {
    justifyContent: 'flex-start',
  },
  pageScroll: {
    flex: 1,
  },
  pageScrollContent: {
    flexGrow: 1,
  },
  cardFrame: {},
  cardFrameFill: {
    flex: 1,
  },
  cardFramePhoto: {
    alignSelf: 'center',
  },
  cardFrameText: {
    alignSelf: 'stretch',
  },
});

export const SmartFeedCarouselItem = memo(SmartFeedCarouselItemComponent, (prev, next) => {
  if (prev.index !== next.index) return false;
  if (prev.post?.id !== next.post?.id) return false;
  if (prev.textPosts !== next.textPosts) return false;
  if (prev.selectedTextPostId !== next.selectedTextPostId) return false;
  if (prev.textQuadActive !== next.textQuadActive) return false;
  if (prev.refreshing !== next.refreshing) return false;
  if (prev.showPullHint !== next.showPullHint) return false;
  if (prev.leaderboardRank !== next.leaderboardRank) return false;
  if (prev.viewerUserId !== next.viewerUserId) return false;
  if (prev.screenWidth !== next.screenWidth) return false;
  if (prev.screenHeight !== next.screenHeight) return false;
  if (prev.slideHeight !== next.slideHeight) return false;
  if (prev.cardOffsetY !== next.cardOffsetY) return false;
  if (prev.bottomInset !== next.bottomInset) return false;
  if (prev.mediaLayout !== next.mediaLayout) return false;
  return true;
});
