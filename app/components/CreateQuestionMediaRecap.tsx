import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import ImageView from 'react-native-image-viewing';
import { useTheme } from '../contexts/ThemeContext';
import { makeImageViewerHeader } from './ImageViewerSafeHeader';
import { PremiumBlueMark } from './PremiumBlueMark';
import { formatVideoDuration } from '../lib/videoUpload';
import type { SubmittedQuestionMedia } from '../hooks/useQuestion';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

type CreateQuestionMediaRecapProps = {
  media: SubmittedQuestionMedia;
  caption: string;
  authorName?: string;
  authorAvatarUrl?: string | null;
  isPremium?: boolean;
};

export function CreateQuestionMediaRecap({
  media,
  caption,
  authorName = 'You',
  authorAvatarUrl,
  isPremium = false,
}: CreateQuestionMediaRecapProps) {
  const { colors, isDark } = useTheme();
  const [viewerOpen, setViewerOpen] = useState(false);
  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setViewerOpen(false)),
    [],
  );
  const isVideo = media.type === 'video';
  const initial = authorName.trim().charAt(0).toUpperCase() || 'U';

  return (
    <>
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderLight,
            shadowColor: colors.black,
          },
        ]}
      >
        <View style={[styles.accentBar, { backgroundColor: isVideo ? colors.primary : colors.warning }]} />

        <View style={styles.headerRow}>
          <View style={[styles.headerIconWrap, { backgroundColor: (isVideo ? colors.primary : colors.warning) + '22' }]}>
            <Ionicons
              name={isVideo ? 'videocam' : 'image'}
              size={18}
              color={isVideo ? colors.primary : colors.warning}
            />
          </View>
          <View style={styles.headerTextCol}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>
              {isVideo ? 'Your video post' : 'Your photo post'}
            </Text>
            <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
              All selected AIs can see this {isVideo ? 'clip frame' : 'image'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => setViewerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={isVideo ? 'View video frame' : 'View full size photo'}
        >
          <View
            style={[
              styles.mediaFrame,
              {
                aspectRatio: isVideo ? 9 / 16 : 4 / 3,
                backgroundColor: isDark ? '#0a0a0c' : '#111',
                borderColor: isVideo ? colors.primary + '55' : colors.warning + '55',
              },
            ]}
          >
            <Image
              source={{ uri: media.previewUrl }}
              style={styles.mediaImage}
              contentFit={isVideo ? 'cover' : 'contain'}
              accessibilityIgnoresInvertColors
            />
            <View style={styles.mediaScrim} pointerEvents="none" />

            <View style={[styles.visionPill, { backgroundColor: colors.warning }]}>
              <Ionicons name="eye-outline" size={11} color={colors.white} />
              <Text style={[styles.visionPillText, { color: colors.white }]}>AI Vision</Text>
            </View>

            {isVideo ? (
              <>
                <View style={[styles.typePill, { backgroundColor: colors.primary }]}>
                  <Ionicons name="videocam" size={11} color={colors.white} />
                  <Text style={styles.typePillText}>Video</Text>
                </View>
                <View style={styles.durationPill}>
                  <Text style={styles.durationText}>{formatVideoDuration(media.durationSec)}</Text>
                </View>
                <View style={styles.playHint}>
                  <View style={[styles.playCircle, { backgroundColor: colors.primary }]}>
                    <Ionicons name="play" size={22} color={colors.white} style={{ marginLeft: 2 }} />
                  </View>
                </View>
              </>
            ) : (
              <View style={[styles.typePill, { backgroundColor: 'rgba(0,0,0,0.62)' }]}>
                <Ionicons name="image-outline" size={11} color="#fff" />
                <Text style={styles.typePillText}>Photo</Text>
              </View>
            )}

            <View style={styles.expandHint} pointerEvents="none">
              <Ionicons name="expand-outline" size={14} color="rgba(255,255,255,0.85)" />
            </View>
          </View>
        </TouchableOpacity>

        <View style={[styles.captionBlock, { borderTopColor: colors.borderLight }]}>
          <View style={styles.authorRow}>
            <View style={[styles.avatar, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
              {authorAvatarUrl ? (
                <Image source={{ uri: authorAvatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <Text style={[styles.avatarLetter, { color: colors.white }]}>{initial}</Text>
              )}
            </View>
            <View style={styles.authorMeta}>
              <View style={styles.authorNameRow}>
                <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                  {authorName}
                </Text>
                {isPremium ? <PremiumBlueMark size={16} style={{ flexShrink: 0 }} /> : null}
              </View>
            </View>
          </View>
          <Text style={[styles.captionText, { color: colors.text }]}>{caption}</Text>
        </View>
      </View>

      <ImageView
        visible={viewerOpen}
        images={[{ uri: media.previewUrl }]}
        imageIndex={0}
        onRequestClose={() => setViewerOpen(false)}
        HeaderComponent={ImageViewerHeader}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.08,
        shadowRadius: 20,
      },
      default: { elevation: 3 },
    }),
  },
  accentBar: {
    height: 4,
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  headerSub: {
    marginTop: 2,
    fontSize: FontSize.xs,
    fontWeight: '500',
  },
  mediaFrame: {
    marginHorizontal: Spacing.lg,
    maxHeight: 320,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    overflow: 'hidden',
    position: 'relative',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  visionPill: {
    position: 'absolute',
    bottom: Spacing.sm,
    left: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  visionPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  typePill: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  typePillText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  durationPill: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.78)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  durationText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  playHint: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.92,
  },
  expandHint: {
    position: 'absolute',
    bottom: Spacing.sm,
    right: Spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionBlock: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Spacing.md,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  authorName: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    flexShrink: 1,
  },
  captionText: {
    fontSize: FontSize.md,
    lineHeight: 24,
    fontWeight: '500',
  },
});
