import React, { useEffect } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_NAME, APP_TAGLINE, APP_VERSION } from '../constants/appBranding';
import { LAUNCH_BACKGROUND, LAUNCH_GRADIENT, LAUNCH_LOGO } from '../constants/launchBranding';
import { FontSize, Spacing } from '../constants/theme';

const PRIMARY = '#6C5CE7';
const PRIMARY_LIGHT = '#A29BFE';
const ACCENT = '#00CEC9';

function LaunchDot({ delayMs }: { delayMs: number }) {
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(-7, { duration: 360, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 360, easing: Easing.in(Easing.quad) }),
        ),
        -1,
        false,
      ),
    );
  }, [delayMs, translateY]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[styles.dot, style]} />;
}

export function AppLaunchLoader() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const logoScale = useSharedValue(0.9);
  const logoOpacity = useSharedValue(0);
  const ringScale = useSharedValue(0.88);
  const ringOpacity = useSharedValue(0.28);
  const shimmerX = useSharedValue(-1);
  const copyOpacity = useSharedValue(0);

  useEffect(() => {
    logoOpacity.value = withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) });
    copyOpacity.value = withDelay(180, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
    logoScale.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }),
        withTiming(1.04, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      false,
    );
    ringScale.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1500, easing: Easing.out(Easing.cubic) }),
        withTiming(1.22, { duration: 1500, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      true,
    );
    ringOpacity.value = withRepeat(
      withSequence(
        withTiming(0.38, { duration: 1500 }),
        withTiming(0.1, { duration: 1500 }),
      ),
      -1,
      true,
    );
    shimmerX.value = withRepeat(
      withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [copyOpacity, logoOpacity, logoScale, ringOpacity, ringScale, shimmerX]);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  const copyStyle = useAnimatedStyle(() => ({
    opacity: copyOpacity.value,
  }));

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value * 120 }],
  }));

  return (
    <View style={styles.root}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="launch-bg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LAUNCH_GRADIENT.top} stopOpacity="1" />
            <Stop offset="0.42" stopColor={LAUNCH_GRADIENT.mid} stopOpacity="1" />
            <Stop offset="1" stopColor={LAUNCH_GRADIENT.bottom} stopOpacity="0.95" />
          </LinearGradient>
          <RadialGradient id="launch-orb" cx="50%" cy="38%" rx="42%" ry="28%">
            <Stop offset="0" stopColor={PRIMARY_LIGHT} stopOpacity="0.22" />
            <Stop offset="1" stopColor={ACCENT} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width={width} height={height} fill="url(#launch-bg)" />
        <Rect x="0" y="0" width={width} height={height} fill="url(#launch-orb)" />
        <Circle cx={width * 0.18} cy={height * 0.14} r={42} fill={PRIMARY} opacity={0.08} />
        <Circle cx={width * 0.84} cy={height * 0.22} r={28} fill={ACCENT} opacity={0.1} />
        <Circle cx={width * 0.72} cy={height * 0.78} r={56} fill={PRIMARY_LIGHT} opacity={0.07} />
      </Svg>

      <View
        style={[
          styles.content,
          {
            paddingTop: insets.top + Spacing.xl,
            paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.md,
          },
        ]}
      >
        <View style={styles.hero}>
          <Animated.View style={[styles.glowRingOuter, ringStyle]} />
          <Animated.View style={[styles.glowRingInner, ringStyle]} />
          <Animated.View style={[styles.logoWrap, logoStyle]}>
            <Image
              source={LAUNCH_LOGO}
              style={styles.logo}
              contentFit="contain"
              cachePolicy="memory-disk"
              accessibilityLabel={APP_NAME}
            />
          </Animated.View>
        </View>

        <Animated.View style={[styles.copyBlock, copyStyle]}>
          <Text style={styles.appName}>{APP_NAME}</Text>
          <Text style={styles.tagline} numberOfLines={2}>
            {APP_TAGLINE}
          </Text>
        </Animated.View>

        <View style={styles.loaderBlock}>
          <View style={styles.dotsRow}>
            <LaunchDot delayMs={0} />
            <LaunchDot delayMs={120} />
            <LaunchDot delayMs={240} />
          </View>
          <Text style={styles.loadingLabel}>Getting things ready…</Text>
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressShimmer, shimmerStyle]} />
          </View>
          <Text style={styles.versionLabel}>v{APP_VERSION}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: LAUNCH_BACKGROUND,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  glowRingOuter: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: PRIMARY_LIGHT,
  },
  glowRingInner: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: ACCENT,
    opacity: 0.35,
  },
  logoWrap: {
    width: 168,
    height: 168,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 168,
    height: 168,
  },
  copyBlock: {
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  appName: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1,
  },
  tagline: {
    color: 'rgba(255,255,255,0.74)',
    fontSize: FontSize.md,
    lineHeight: 24,
    textAlign: 'center',
    maxWidth: 320,
  },
  loaderBlock: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 18,
    marginBottom: Spacing.xs,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#FFFFFF',
    opacity: 0.92,
  },
  loadingLabel: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: FontSize.sm,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  progressTrack: {
    width: '56%',
    maxWidth: 220,
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginTop: Spacing.xs,
  },
  progressShimmer: {
    width: 72,
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  versionLabel: {
    marginTop: Spacing.sm,
    color: 'rgba(255,255,255,0.28)',
    fontSize: FontSize.xs,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
});
