import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import {
  CachedImageViewer,
  makeImageViewerHeader,
  makeImageViewerReactionFooter,
} from './ImageViewerSafeHeader';
import { SmartFeedMediaHeroControls } from './SmartFeedMediaHeroControls';
import type { QuestionWithAnswers, ReactionCounts } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import { getReactionCounts } from '../lib/api';
import { subscribePostReactionChanged } from '../lib/postActions';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import {
  SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  type SmartFeedPostMediaMetrics,
} from '../lib/smartFeedMediaFrame';

type SmartFeedPhotoHeroProps = {
  post: QuestionWithAnswers;
  width: number;
  metrics: SmartFeedPostMediaMetrics;
  scrollY: Animated.Value | Animated.AnimatedInterpolation<number>;
  onOpenPostMenu?: () => void;
  onToggleGrid?: () => void;
  gridActive?: boolean;
  leaderboardRank?: LeaderboardRank;
  onViewerVisibleChange?: (visible: boolean) => void;
};

function SmartFeedPhotoHeroComponent({
  post,
  width,
  metrics,
  scrollY,
  onOpenPostMenu,
  onToggleGrid,
  gridActive = false,
  leaderboardRank,
  onViewerVisibleChange,
}: SmartFeedPhotoHeroProps) {
  const [imageViewerVisible, setImageViewerVisible] = useState(false);
  const [localReactionCounts, setLocalReactionCounts] = useState<ReactionCounts>(post.reaction_counts);
  const [localUserReaction, setLocalUserReaction] = useState(post.user_reaction ?? null);

  useEffect(() => {
    setLocalReactionCounts(post.reaction_counts);
    setLocalUserReaction(post.user_reaction ?? null);
  }, [post.reaction_counts, post.user_reaction]);

  useEffect(() => {
    return subscribePostReactionChanged((patch) => {
      if (patch.postId !== post.id) return;
      setLocalReactionCounts(patch.reaction_counts);
      setLocalUserReaction(patch.user_reaction);
    });
  }, [post.id]);

  const handleReactionChanged = useCallback(async () => {
    try {
      const next = await getReactionCounts(post.id);
      setLocalReactionCounts(next);
    } catch {
      /* ReactionBar already updates optimistically */
    }
  }, [post.id]);

  const minScale = metrics.minOuterHeight / metrics.maxOuterHeight;

  const mediaScale = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, metrics.collapseDistance],
        outputRange: [1, minScale],
        extrapolate: 'clamp',
      }),
    [metrics.collapseDistance, minScale, scrollY],
  );

  const mediaTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, metrics.collapseDistance],
        outputRange: [0, -(metrics.maxOuterHeight * (1 - minScale)) / 2],
        extrapolate: 'clamp',
      }),
    [metrics.collapseDistance, metrics.maxOuterHeight, minScale, scrollY],
  );

  const closeViewer = useCallback(() => {
    setImageViewerVisible(false);
    onViewerVisibleChange?.(false);
  }, [onViewerVisibleChange]);

  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(closeViewer),
    [closeViewer],
  );

  const liveCommentCount = useLiveCommentCount(post.id, post.comment_count);

  const ImageViewerFooter = useMemo(
    () =>
      makeImageViewerReactionFooter({
        postId: post.id,
        counts: localReactionCounts,
        userReaction: localUserReaction,
        aiAnswers: post.ai_answers,
        adviceCount: liveCommentCount,
        onReactionChange: () => {
          void handleReactionChanged();
        },
      }),
    [post.id, post.ai_answers, liveCommentCount, localReactionCounts, localUserReaction, handleReactionChanged],
  );

  const openViewer = useCallback(() => {
    if (post.image_url) {
      onViewerVisibleChange?.(true);
      setImageViewerVisible(true);
    }
  }, [onViewerVisibleChange, post.image_url]);

  if (!post.image_url) return null;

  return (
    <>
      <View style={styles.fill}>
        <Animated.View
          style={[
            styles.anchor,
            {
              width: metrics.maxOuterWidth,
              height: metrics.maxOuterHeight,
              transform: [{ translateY: mediaTranslateY }, { scale: mediaScale }],
            },
          ]}
        >
          <View
            style={[
              styles.hero,
              {
                width,
                height: metrics.maxInnerHeight,
                borderRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
              },
            ]}
          >
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              onPress={openViewer}
              activeOpacity={1}
              accessibilityRole="button"
              accessibilityLabel="View full image"
            >
              <Image
                source={{ uri: post.image_url }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                contentPosition="center"
                cachePolicy="memory-disk"
                transition={0}
                recyclingKey={post.id}
                accessibilityIgnoresInvertColors
              />
            </TouchableOpacity>

            <SmartFeedMediaHeroControls
              gridActive={gridActive}
              onToggleGrid={onToggleGrid}
              onOpenPostMenu={onOpenPostMenu}
              showFullView
              onFullView={openViewer}
              leaderboardRank={leaderboardRank}
            />
          </View>
        </Animated.View>
      </View>

      <CachedImageViewer
        visible={imageViewerVisible}
        uri={post.image_url}
        onRequestClose={closeViewer}
        HeaderComponent={ImageViewerHeader}
        FooterComponent={ImageViewerFooter}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    borderBottomLeftRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
    borderBottomRightRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  },
  anchor: {
    alignSelf: 'center',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  hero: {
    overflow: 'hidden',
    borderCurve: 'continuous',
  },
});

export const SmartFeedPhotoHero = memo(SmartFeedPhotoHeroComponent);
