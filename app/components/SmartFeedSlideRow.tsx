import React, { memo, useCallback } from 'react';
import type { Animated } from 'react-native';
import { SmartFeedCarouselItem } from './SmartFeedCarouselItem';
import { useSmartFeedIsActiveSlide } from '../lib/smartFeedActiveSlide';
import type { SmartFeedPullPhase } from './SmartFeedCardPullRefreshScroll';
import type { QuestionWithAnswers } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import type { SmartFeedMediaLayout } from '../lib/smartFeedMediaFrame';

export type SmartFeedSlideRowProps = {
  item: QuestionWithAnswers;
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
  refreshing: boolean;
  gridActive: boolean;
  selectedTextPostId: string | null;
  onSelectTextPostId: (postId: string) => void;
  onToggleTextQuad: (index: number) => void;
  onPullPhaseChange: (phase: SmartFeedPullPhase) => void;
  onRefresh: () => void;
  onPostPressId: (postId: string) => void;
  onVideoTapId: (postId: string, positionMs: number) => void;
  onUserPress: (userId: string) => void;
  onDeleted: (postId: string) => void;
  onAuthorBlocked: (authorId: string) => void;
  onOpenInsights?: (postId: string) => void;
};

function SmartFeedSlideRowComponent({
  item,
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
  refreshing,
  gridActive,
  selectedTextPostId,
  onSelectTextPostId,
  onToggleTextQuad,
  onPullPhaseChange,
  onRefresh,
  onPostPressId,
  onVideoTapId,
  onUserPress,
  onDeleted,
  onAuthorBlocked,
  onOpenInsights,
}: SmartFeedSlideRowProps) {
  const isActiveSlide = useSmartFeedIsActiveSlide(index);

  const handleToggleTextQuad = useCallback(() => {
    onToggleTextQuad(index);
  }, [index, onToggleTextQuad]);

  return (
    <SmartFeedCarouselItem
      post={item}
      selectedTextPostId={selectedTextPostId}
      onSelectTextPostId={onSelectTextPostId}
      textQuadActive={gridActive}
      onToggleTextQuad={handleToggleTextQuad}
      index={index}
      scrollX={scrollX}
      slideHeight={slideHeight}
      screenWidth={screenWidth}
      screenHeight={screenHeight}
      cardOffsetY={cardOffsetY}
      bottomInset={bottomInset}
      mediaLayout={mediaLayout}
      leaderboardRank={leaderboardRank}
      viewerUserId={viewerUserId}
      refreshing={refreshing && isActiveSlide}
      showPullHint={isActiveSlide && !gridActive}
      onPullPhaseChange={onPullPhaseChange}
      onRefresh={onRefresh}
      onPostPressId={onPostPressId}
      onVideoTapId={onVideoTapId}
      onUserPress={onUserPress}
      onDeleted={onDeleted}
      onAuthorBlocked={onAuthorBlocked}
      onOpenInsights={onOpenInsights}
    />
  );
}

export const SmartFeedSlideRow = memo(SmartFeedSlideRowComponent, (prev, next) => {
  if (prev.index !== next.index) return false;
  if (prev.item !== next.item) return false;
  if (prev.leaderboardRank !== next.leaderboardRank) return false;
  if (prev.refreshing !== next.refreshing) return false;
  if (prev.gridActive !== next.gridActive) return false;
  if (prev.selectedTextPostId !== next.selectedTextPostId) return false;
  if (prev.viewerUserId !== next.viewerUserId) return false;
  if (prev.screenWidth !== next.screenWidth) return false;
  if (prev.screenHeight !== next.screenHeight) return false;
  if (prev.slideHeight !== next.slideHeight) return false;
  if (prev.cardOffsetY !== next.cardOffsetY) return false;
  if (prev.bottomInset !== next.bottomInset) return false;
  if (prev.mediaLayout !== next.mediaLayout) return false;
  if (prev.scrollX !== next.scrollX) return false;
  return true;
});
