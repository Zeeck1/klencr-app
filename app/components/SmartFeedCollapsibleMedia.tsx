import React, { memo, useCallback, useMemo, useState } from 'react';
import { View, TouchableOpacity, StyleSheet, Text, Animated } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { CachedImageViewer, makeImageViewerHeader } from './ImageViewerSafeHeader';
import { PostVideoPlayer } from './PostVideoPlayer';
import { SmartFeedMediaFrame } from './SmartFeedMediaFrame';
import { useTheme } from '../contexts/ThemeContext';
import type { QuestionWithAnswers } from '../types/database';
import type { SmartFeedPostMediaMetrics } from '../lib/smartFeedMediaFrame';
import type { SmartFeedMediaLayout } from '../lib/smartFeedMediaFrame';
import { BorderRadius } from '../constants/theme';

type SmartFeedCollapsibleMediaProps = {
  post: QuestionWithAnswers;
  metrics: SmartFeedPostMediaMetrics;
  mediaLayout: SmartFeedMediaLayout;
  scrollY: Animated.Value | Animated.AnimatedInterpolation<number>;
  isVideoActive?: boolean;
  videoResume?: { positionMs: number; token: number } | null;
  onImageNaturalSize?: (size: { w: number; h: number }) => void;
  onVideoTap?: (positionMs: number) => void;
};

function SmartFeedCollapsibleMediaComponent({
  post,
  metrics,
  mediaLayout: _mediaLayout,
  scrollY,
  isVideoActive = false,
  videoResume = null,
  onImageNaturalSize,
  onVideoTap,
}: SmartFeedCollapsibleMediaProps) {
  const { colors } = useTheme();
  const [imageViewerVisible, setImageViewerVisible] = useState(false);

  const contentWidth = metrics.innerWidth;
  const contentHeight = metrics.maxInnerHeight;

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

  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setImageViewerVisible(false)),
    [],
  );

  const onFeedImageLoad = useCallback(
    (ev: { source?: { width?: number; height?: number } }) => {
      const w = ev.source?.width;
      const h = ev.source?.height;
      if (typeof w !== 'number' || typeof h !== 'number' || w <= 0 || h <= 0) return;
      onImageNaturalSize?.({ w, h });
    },
    [onImageNaturalSize],
  );

  const mediaInner = (
    <>
      {post.video_url ? (
        <PostVideoPlayer
          videoUrl={post.video_url}
          videoThumbnailUrl={post.video_thumbnail_url}
          durationSec={post.video_duration_sec}
          isActive={isVideoActive}
          autoPlayEnabled
          fixedFrame={{ width: contentWidth, height: contentHeight }}
          embeddedInFrame
          fillFrame
          borderRadius={BorderRadius.md}
          resetOnInactive={false}
          resumePositionMs={videoResume?.positionMs}
          resumeToken={videoResume?.token}
          onVideoTap={onVideoTap}
        />
      ) : null}

      {post.image_url && !post.video_url ? (
        <View
          style={[
            styles.imageWrap,
            { width: contentWidth, height: contentHeight },
          ]}
          collapsable={false}
        >
          <TouchableOpacity
            onPress={() => setImageViewerVisible(true)}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel="View full image"
            style={[
              styles.feedImageTouchable,
              {
                height: '100%',
                backgroundColor: colors.borderLight,
                borderRadius: BorderRadius.md,
              },
            ]}
          >
            <Image
              source={{ uri: post.image_url }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              contentPosition="center"
              cachePolicy="memory-disk"
              transition={0}
              recyclingKey={post.id}
              accessibilityIgnoresInvertColors
              onLoad={onFeedImageLoad}
            />
          </TouchableOpacity>
          <View style={[styles.visionBadge, { backgroundColor: colors.warning }]}>
            <Ionicons name="eye-outline" size={12} color={colors.white} />
            <Text style={[styles.visionBadgeText, { color: colors.white }]}>AI Vision</Text>
          </View>
        </View>
      ) : null}
    </>
  );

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
          <SmartFeedMediaFrame
            contentWidth={contentWidth}
            contentHeight={contentHeight}
            colors={colors}
            compact
          >
            {mediaInner}
          </SmartFeedMediaFrame>
        </Animated.View>
      </View>

      {post.image_url && !post.video_url ? (
        <CachedImageViewer
          visible={imageViewerVisible}
          uri={post.image_url}
          onRequestClose={() => setImageViewerVisible(false)}
          HeaderComponent={ImageViewerHeader}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  anchor: {
    alignSelf: 'center',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  imageWrap: {
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  feedImageTouchable: {
    width: '100%',
    overflow: 'hidden',
  },
  visionBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  visionBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

export const SmartFeedCollapsibleMedia = memo(SmartFeedCollapsibleMediaComponent);
