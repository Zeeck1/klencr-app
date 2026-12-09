import React, { memo } from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../contexts/ThemeContext';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { VideoPosterImage } from './VideoPosterImage';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { getSmartFeedPostType } from '../lib/smartFeedPostType';
import type { QuestionWithAnswers } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

type ProfilePostCardProps = {
  post: QuestionWithAnswers;
  cardWidth: number;
  onPress: () => void;
  leaderboardRank?: LeaderboardRank;
  viewerUserId?: string | null;
  onSavedChange?: (postId: string, saved: boolean) => void;
  showInsightsAction?: boolean;
  onOpenInsights?: (postId: string) => void;
};

function postPreviewText(post: QuestionWithAnswers): string {
  if (post.question_text === '(Image analysis)' || post.question_text === '(Video analysis)') {
    return '';
  }
  return normalizeTextContent(decodeHtmlEntities(post.question_text));
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function ProfilePostCardComponent({
  post,
  cardWidth,
  onPress,
}: ProfilePostCardProps) {
  const { colors, isDark } = useTheme();
  const postType = getSmartFeedPostType(post);
  const preview = postPreviewText(post);
  const isVideo = postType === 'video' && !!post.video_url;
  const isPhoto = postType === 'photo' && !!post.image_url;
  const isMedia = isVideo || isPhoto;
  const typeLabel = isVideo ? 'Video' : isPhoto ? 'Photo' : 'Text';

  const aiResponseCount = (post.ai_answers ?? []).filter(
    (a) => typeof a.answer_text === 'string' && a.answer_text.trim().length > 0,
  ).length;

  const isCompact = cardWidth < 168;
  const mediaHeight = isVideo
    ? Math.round(cardWidth * 1.28)
    : Math.round(cardWidth * 1.05);
  const textCardMinHeight = Math.round(cardWidth * 0.92);
  const textPad = isCompact ? 10 : 12;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          width: cardWidth,
          height: isMedia ? mediaHeight : undefined,
          minHeight: isMedia ? undefined : textCardMinHeight,
          backgroundColor: isMedia ? (isDark ? '#14141c' : colors.borderLight) : colors.surface,
          borderColor: colors.borderLight,
          shadowColor: colors.black,
        },
        pressed ? styles.cardPressed : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={preview ? preview.slice(0, 80) : `${typeLabel} post`}
    >
      {isMedia ? (
        <View style={styles.mediaCardFill}>
          {isVideo && post.video_url ? (
            <VideoPosterImage
              videoUrl={post.video_url}
              videoThumbnailUrl={post.video_thumbnail_url}
              style={styles.mediaImage}
              recyclingKey={post.id}
            />
          ) : post.image_url ? (
            <Image
              source={{ uri: post.image_url }}
              style={styles.mediaImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={post.id}
            />
          ) : null}

          <View style={styles.mediaInlineBadge}>
            <Text style={styles.mediaInlineBadgeText} numberOfLines={1}>
              {formatCompactCount(aiResponseCount)} AI
            </Text>
          </View>
        </View>
      ) : (
        <View style={[styles.textCardInner, { padding: textPad }]}>
          <View style={styles.textPreviewWrap} pointerEvents="none">
            {preview ? (
              <QuestionBodyWithHashtags
                text={preview}
                style={[
                  styles.textQuestion,
                  { color: colors.text },
                  Platform.OS === 'android' ? styles.textAndroid : null,
                ]}
                numberOfLines={5}
                disableCollapsedMinHeight
                maxFontSizeMultiplier={1.1}
                textBreakStrategy={Platform.OS === 'android' ? 'highQuality' : undefined}
              />
            ) : null}
          </View>

          <View
            style={[
              styles.textInlineBadge,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.primary + '12',
              },
            ]}
          >
            <Text style={[styles.textInlineBadgeText, { color: colors.textSecondary }]} numberOfLines={1}>
              {formatCompactCount(aiResponseCount)} AI
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

export const ProfilePostCard = memo(ProfilePostCardComponent);

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.9,
  },
  mediaCardFill: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaInlineBadge: {
    position: 'absolute',
    left: Spacing.xs + 3,
    bottom: Spacing.xs + 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  mediaInlineBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  textCardInner: {
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  textPreviewWrap: {
    flexGrow: 1,
    justifyContent: 'flex-start',
  },
  textQuestion: {
    fontSize: FontSize.sm,
    lineHeight: 19,
    fontWeight: '600',
  },
  textAndroid: {
    includeFontPadding: true,
  },
  textInlineBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: BorderRadius.full,
  },
  textInlineBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
