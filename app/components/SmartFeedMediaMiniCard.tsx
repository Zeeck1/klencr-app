import React, { memo } from 'react';
import { View, Pressable, StyleSheet, Platform } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { SmartFeedAuthorRow } from './SmartFeedAuthorRow';
import { ReactorStack } from './ReactorStack';
import { VideoPosterImage } from './VideoPosterImage';
import type { QuestionWithAnswers } from '../types/database';
import { BorderRadius, Spacing } from '../constants/theme';

type SmartFeedMediaMiniCardProps = {
  post: QuestionWithAnswers;
  variant: 'photo' | 'video';
  width: number;
  height: number;
  viewerUserId?: string;
  onOpenPost: () => void;
  onUserPress: (userId: string) => void;
};

function SmartFeedMediaMiniCardComponent({
  post,
  variant,
  width,
  height,
  viewerUserId,
  onOpenPost,
  onUserPress,
}: SmartFeedMediaMiniCardProps) {
  const { colors, isDark } = useTheme();
  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const reactorTotal =
    post.reaction_counts.funny + post.reaction_counts.smart + post.reaction_counts.god;
  const shouldShowReactors =
    reactorTotal > 0 && (!post.reactions_hidden || isOwnPost);

  return (
    <Pressable
      onPress={onOpenPost}
      style={[
        styles.card,
        {
          width,
          height,
          backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.primary + '0a',
          borderColor: isDark ? 'rgba(255,255,255,0.1)' : colors.primary + '22',
        },
      ]}
    >
      <View style={styles.mediaArea}>
        {variant === 'video' && post.video_url ? (
          <>
            <VideoPosterImage
              videoUrl={post.video_url}
              videoThumbnailUrl={post.video_thumbnail_url}
              style={StyleSheet.absoluteFill}
              recyclingKey={post.id}
            />
            <View style={styles.playBadge}>
              <Ionicons name="play" size={14} color="#fff" />
            </View>
          </>
        ) : post.image_url ? (
          <Image
            source={{ uri: post.image_url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
            recyclingKey={post.id}
          />
        ) : (
          <View style={[styles.mediaFallback, { backgroundColor: colors.surfaceElevated }]}>
            <Ionicons
              name={variant === 'video' ? 'videocam-outline' : 'image-outline'}
              size={22}
              color={colors.textTertiary}
            />
          </View>
        )}
      </View>

      <View style={[styles.footer, { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight }]}>
        <View style={styles.footerRow}>
          <View style={styles.authorSlot}>
            <SmartFeedAuthorRow
              post={post}
              viewerUserId={viewerUserId}
              onUserPress={onUserPress}
              layout="grid"
            />
          </View>
          {shouldShowReactors ? (
            <View style={styles.reactorSlot}>
              <ReactorStack
                postId={post.id}
                totalCount={reactorTotal}
                onUserPress={onUserPress}
                variant="grid"
              />
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexDirection: 'column',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  mediaArea: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    backgroundColor: '#101018',
  },
  mediaFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    position: 'absolute',
    right: Spacing.xs + 2,
    bottom: Spacing.xs + 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  footer: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.xs + 2,
    paddingBottom: Spacing.sm,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  authorSlot: {
    flex: 1,
    minWidth: 0,
  },
  reactorSlot: {
    flexShrink: 0,
    alignSelf: 'flex-end',
    paddingBottom: 1,
  },
});

export const SmartFeedMediaMiniCard = memo(SmartFeedMediaMiniCardComponent);
