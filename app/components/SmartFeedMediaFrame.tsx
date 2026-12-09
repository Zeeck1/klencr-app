import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import type { ThemeColors } from '../constants/theme';
import { BorderRadius, Spacing } from '../constants/theme';
import { SMART_FEED_MEDIA_BEZEL } from '../lib/smartFeedMediaFrame';

interface SmartFeedMediaFrameProps {
  contentWidth: number;
  contentHeight: number;
  colors: ThemeColors;
  children: React.ReactNode;
  /** Drops outer margin when embedded in Smart Feed collapsing header. */
  compact?: boolean;
}

/** Border frame sized to match home-feed media dimensions. */
export function SmartFeedMediaFrame({
  contentWidth,
  contentHeight,
  colors,
  children,
  compact = false,
}: SmartFeedMediaFrameProps) {
  const { isDark } = useTheme();
  const accentGradientId = 'smart-feed-media-frame-accent';
  const glowGradientId = 'smart-feed-media-frame-glow';
  const outerWidth = contentWidth + SMART_FEED_MEDIA_BEZEL * 2;
  const outerHeight = contentHeight + SMART_FEED_MEDIA_BEZEL * 2;
  const photoAccent = isDark ? '#93C5FD' : '#2563EB';
  const frameBorder = isDark ? 'rgba(147,197,253,0.28)' : 'rgba(37,99,235,0.22)';

  return (
    <View style={[styles.shell, compact && styles.shellCompact, { width: outerWidth, height: outerHeight }]}>
      <View
        style={[
          styles.frame,
          {
            borderColor: frameBorder,
            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.72)',
            shadowColor: photoAccent,
          },
        ]}
      >
        <View style={styles.accentBar} pointerEvents="none">
          <Svg width="100%" height={3} preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={accentGradientId} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={photoAccent} stopOpacity="0" />
                <Stop offset="0.2" stopColor={photoAccent} stopOpacity={isDark ? 0.65 : 0.85} />
                <Stop offset="0.5" stopColor={colors.primaryLight} stopOpacity="1" />
                <Stop offset="0.8" stopColor={photoAccent} stopOpacity={isDark ? 0.65 : 0.85} />
                <Stop offset="1" stopColor={photoAccent} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="3" fill={`url(#${accentGradientId})`} />
          </Svg>
        </View>

        <View style={[styles.mediaSlot, { width: contentWidth, height: contentHeight }]}>
          {children}
          <View style={styles.vignette} pointerEvents="none">
            <Svg width="100%" height="100%" preserveAspectRatio="none">
              <Defs>
                <RadialGradient id={glowGradientId} cx="50%" cy="50%" rx="72%" ry="68%">
                  <Stop offset="0.55" stopColor="#000" stopOpacity="0" />
                  <Stop offset="1" stopColor="#000" stopOpacity={isDark ? 0.22 : 0.12} />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${glowGradientId})`} />
            </Svg>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  shellCompact: {
    marginBottom: 0,
  },
  frame: {
    flex: 1,
    borderRadius: BorderRadius.xl + 4,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SMART_FEED_MEDIA_BEZEL,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.16,
        shadowRadius: 18,
      },
      android: {
        elevation: 7,
      },
    }),
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: SMART_FEED_MEDIA_BEZEL,
    right: SMART_FEED_MEDIA_BEZEL,
    height: 3,
    zIndex: 2,
    borderTopLeftRadius: BorderRadius.lg + 2,
    borderTopRightRadius: BorderRadius.lg + 2,
    overflow: 'hidden',
  },
  mediaSlot: {
    overflow: 'hidden',
    borderRadius: BorderRadius.lg + 2,
    backgroundColor: 'transparent',
  },
  vignette: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
  },
});
