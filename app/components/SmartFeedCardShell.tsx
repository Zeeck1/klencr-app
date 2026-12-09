import React from 'react';
import { View, Text, StyleSheet, Platform, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import {
  SMART_FEED_POST_TYPE_LABEL,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const TYPE_ICON: Record<SmartFeedPostType, keyof typeof Ionicons.glyphMap> = {
  text: 'document-text-outline',
  photo: 'image-outline',
  video: 'videocam-outline',
};

type SmartFeedCardShellProps = {
  children: React.ReactNode;
  postType: SmartFeedPostType;
  style?: StyleProp<ViewStyle>;
  variant?: 'default' | 'video' | 'text' | 'photo';
  /** Text cards that shrink-wrap a single post (not quad grid). */
  contentSized?: boolean;
};

export function SmartFeedCardShell({
  children,
  postType,
  style,
  variant = 'default',
  contentSized = false,
}: SmartFeedCardShellProps) {
  const { colors, isDark } = useTheme();
  const shellVariant = variant === 'default' ? postType : variant;
  const isVideo = shellVariant === 'video';
  const isText = shellVariant === 'text';
  const isPhoto = shellVariant === 'photo';
  const accentGradientId = `smart-feed-card-accent-${postType}`;
  const glowGradientId = `smart-feed-card-glow-${postType}`;

  const pillIconBg = isText
    ? isDark
      ? 'rgba(167,139,250,0.22)'
      : 'rgba(108,92,231,0.12)'
    : isPhoto
      ? isDark
        ? 'rgba(96,165,250,0.22)'
        : 'rgba(59,130,246,0.12)'
      : isDark
        ? 'rgba(255,255,255,0.1)'
        : 'rgba(255,255,255,0.92)';

  const pillIconColor = isPhoto ? (isDark ? '#93C5FD' : '#2563EB') : colors.primary;

  return (
    <View
      style={[
        styles.shell,
        isVideo && styles.shellVideo,
        isText && styles.shellText,
        isText && contentSized && styles.shellTextSized,
        isPhoto && styles.shellPhoto,
        {
          backgroundColor: colors.surface,
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.92)',
          shadowColor: isDark ? '#000' : colors.primary,
        },
        style,
      ]}
    >
      {!isVideo ? (
        <>
          <View style={styles.accentBar} pointerEvents="none">
            <Svg width="100%" height={4} preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={accentGradientId} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={colors.primary} stopOpacity={isDark ? 0.45 : 0.95} />
                  <Stop offset="0.45" stopColor={colors.primaryLight} stopOpacity={isDark ? 0.55 : 1} />
                  <Stop offset="1" stopColor={colors.primary} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="4" fill={`url(#${accentGradientId})`} />
            </Svg>
          </View>

          <View style={styles.cornerGlow} pointerEvents="none">
            <Svg width="100%" height="100%" preserveAspectRatio="none">
              <Defs>
                <RadialGradient
                  id={glowGradientId}
                  cx={isPhoto ? '88%' : '12%'}
                  cy="8%"
                  rx="55%"
                  ry="42%"
                >
                  <Stop
                    offset="0"
                    stopColor={isPhoto ? '#60A5FA' : colors.primaryLight}
                    stopOpacity={isDark ? 0.16 : 0.14}
                  />
                  <Stop offset="1" stopColor={colors.surface} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${glowGradientId})`} />
            </Svg>
          </View>

          {!isText && !isPhoto ? (
            <View
              style={[
                styles.typePill,
                {
                  backgroundColor: isDark ? 'rgba(16,16,24,0.72)' : 'rgba(255,255,255,0.94)',
                  borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.98)',
                  shadowColor: isDark ? '#000' : colors.primary,
                },
              ]}
            >
              <View style={[styles.typePillIconWell, { backgroundColor: pillIconBg }]}>
                <Ionicons name={TYPE_ICON[postType]} size={12} color={pillIconColor} />
              </View>
              <Text style={[styles.typePillText, { color: pillIconColor }]}>
                {SMART_FEED_POST_TYPE_LABEL[postType]}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}

      <View style={[styles.content, isText && contentSized && styles.contentTextSized]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    borderRadius: BorderRadius.xl + 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.14,
    shadowRadius: 26,
    elevation: 10,
  },
  shellText: {
    borderRadius: 28,
  },
  shellTextSized: {
    flex: 0,
    alignSelf: 'stretch',
  },
  shellPhoto: {
    borderRadius: 28,
  },
  shellVideo: {
    borderRadius: 28,
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.2,
    shadowRadius: 28,
    elevation: 12,
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    zIndex: 3,
    overflow: 'hidden',
  },
  cornerGlow: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
  },
  typePill: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    zIndex: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 8,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  typePillIconWell: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typePillText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.35,
    textTransform: 'uppercase',
  },
  content: {
    flex: 1,
    zIndex: 2,
  },
  contentTextSized: {
    flex: 0,
    overflow: 'visible',
  },
});
