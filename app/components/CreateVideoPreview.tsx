import React, { useRef, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Video, ResizeMode, type AVPlaybackStatus } from '../lib/expoAvCompat';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import type { PreparedVideo } from '../lib/videoUpload';
import { formatVideoDuration, videoCompressionHint } from '../lib/videoUpload';
import { VIDEO_MAX_DURATION_LABEL } from '../constants/video';
import type { SmartfeedNormalAiQuota } from '../constants/smartfeedNormalAiQuota';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

type CreateVideoPreviewProps = {
  video: PreparedVideo;
  videosUsedToday: number;
  dailyVideoLimit: number;
  quotaLoading: boolean;
  onRemove: () => void;
  /** When set, quota UI reflects Normal AI daily Smart Feed limit instead of daily Pro video cap. */
  weeklyQuota?: SmartfeedNormalAiQuota | null;
  weeklyQuotaLoading?: boolean;
};

export function CreateVideoPreview({
  video,
  videosUsedToday,
  dailyVideoLimit,
  quotaLoading,
  onRemove,
  weeklyQuota = null,
  weeklyQuotaLoading = false,
}: CreateVideoPreviewProps) {
  const { colors, isDark } = useTheme();
  const videoRef = useRef<Video>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);

  const usesNormalAiQuota = weeklyQuota != null;
  const hasVideoLimit = usesNormalAiQuota || Number.isFinite(dailyVideoLimit);
  const quotaUsed = usesNormalAiQuota ? weeklyQuota.used : videosUsedToday;
  const quotaLimit = usesNormalAiQuota ? weeklyQuota.limit : dailyVideoLimit;
  const quotaRemaining = usesNormalAiQuota
    ? weeklyQuota.remaining
    : hasVideoLimit
      ? Math.max(0, dailyVideoLimit - videosUsedToday)
      : Infinity;
  const quotaPct = hasVideoLimit && quotaLimit > 0 ? Math.min(1, quotaUsed / quotaLimit) : 0;
  const isQuotaLoading = usesNormalAiQuota ? weeklyQuotaLoading : quotaLoading;

  const onStatus = useCallback((s: AVPlaybackStatus) => {
    if (s.isLoaded) {
      setLoading(false);
      setPlaying(s.isPlaying);
    }
  }, []);

  const togglePlay = useCallback(async () => {
    const ref = videoRef.current;
    if (!ref) return;
    if (playing) {
      await ref.pauseAsync();
    } else {
      await ref.playAsync();
    }
  }, [playing]);

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.frame,
          {
            backgroundColor: isDark ? '#0d0d0f' : '#111',
            borderColor: colors.primary + '66',
          },
        ]}
      >
        <Video
          ref={videoRef}
          source={{ uri: video.uri }}
          style={StyleSheet.absoluteFill}
          resizeMode={ResizeMode.CONTAIN}
          isLooping
          isMuted={false}
          shouldPlay={false}
          onPlaybackStatusUpdate={onStatus}
        />
        <View style={styles.scrim} pointerEvents="none" />
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.white} size="large" />
          </View>
        ) : null}
        <TouchableOpacity style={styles.center} onPress={togglePlay} activeOpacity={0.9}>
          {!playing ? (
            <View style={[styles.playBtn, { backgroundColor: colors.primary }]}>
              <Ionicons name="play" size={30} color={colors.white} style={{ marginLeft: 4 }} />
            </View>
          ) : null}
        </TouchableOpacity>
        <View style={[styles.proPill, { backgroundColor: colors.primary }]}>
          <Ionicons name={usesNormalAiQuota ? 'videocam' : 'sparkles'} size={12} color={colors.white} />
          <Text style={styles.proPillText}>{usesNormalAiQuota ? 'Video' : 'Pro video'}</Text>
        </View>
        <View style={styles.durationPill}>
          <Text style={styles.durationText}>{formatVideoDuration(video.durationSec)}</Text>
        </View>
      </View>

      <View style={[styles.metaCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.borderLight }]}>
        <View style={styles.metaRow}>
          <Ionicons name="film-outline" size={18} color={colors.primary} />
          <Text style={[styles.metaPrimary, { color: colors.text }]}>{videoCompressionHint(video)}</Text>
        </View>
        <Text style={[styles.metaSub, { color: colors.textSecondary }]}>
          Max {VIDEO_MAX_DURATION_LABEL} per clip
          {usesNormalAiQuota
            ? ` · counts toward your ${quotaLimit} Normal AI post${quotaLimit === 1 ? '' : 's'} today`
            : hasVideoLimit
              ? ` · ${dailyVideoLimit} post${dailyVideoLimit === 1 ? '' : 's'} per day on Pro`
              : ' · Unlimited on Pro'}
        </Text>
        {hasVideoLimit ? (
          <>
            <View style={[styles.quotaTrack, { backgroundColor: colors.borderLight }]}>
              <View
                style={[
                  styles.quotaFill,
                  {
                    width: `${Math.max(quotaPct * 100, quotaUsed > 0 ? 8 : 0)}%`,
                    backgroundColor: quotaRemaining > 0 ? colors.primary : colors.error,
                  },
                ]}
              />
            </View>
            <Text style={[styles.quotaLabel, { color: colors.textTertiary }]}>
              {isQuotaLoading
                ? usesNormalAiQuota
                  ? 'Checking Normal AI daily quota…'
                  : 'Checking today’s video quota…'
                : `${quotaUsed} of ${quotaLimit} ${usesNormalAiQuota ? 'Normal AI post' : 'video post'}${quotaLimit === 1 ? '' : 's'} used today · ${quotaRemaining} left`}
            </Text>
          </>
        ) : null}
      </View>

      <TouchableOpacity
        style={[styles.removeBtn, { backgroundColor: colors.error }]}
        onPress={onRemove}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel="Remove video"
      >
        <Ionicons name="close" size={16} color={colors.white} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: Spacing.md,
    position: 'relative',
  },
  frame: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 280,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.15)',
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  proPill: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  proPillText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  durationPill: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  durationText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  metaCard: {
    marginTop: Spacing.sm,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: 4,
  },
  metaPrimary: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    flex: 1,
  },
  metaSub: {
    fontSize: FontSize.xs,
    lineHeight: 18,
    marginBottom: Spacing.sm,
  },
  quotaTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 6,
  },
  quotaFill: {
    height: '100%',
    borderRadius: 3,
  },
  quotaLabel: {
    fontSize: FontSize.xs,
  },
  removeBtn: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
});
