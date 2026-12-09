import React, { useEffect, useRef } from 'react';
import { View, Animated } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, Spacing } from '../constants/theme';

interface SkeletonLoaderProps {
  width?: number | string;
  height?: number;
  borderRadius?: number;
  style?: any;
}

export function SkeletonLoader({ width = '100%', height = 16, borderRadius = BorderRadius.sm, style }: SkeletonLoaderProps) {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const anim = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.7, duration: 800, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.3, duration: 800, useNativeDriver: true }),
    ]));
    anim.start();
    return () => anim.stop();
  }, [opacity]);

  return <Animated.View style={[{ width: width as any, height, borderRadius, backgroundColor: colors.skeleton, opacity }, style]} />;
}

interface PostCardSkeletonProps {
  /** Match home feed width when set (e.g. 97). */
  maxWidthPercent?: number;
}

export function PostCardSkeleton({ maxWidthPercent }: PostCardSkeletonProps = {}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderRadius: BorderRadius.xl + 4,
        borderWidth: 1,
        borderColor: colors.borderLight,
        padding: Spacing.lg,
        ...(maxWidthPercent != null
          ? { width: `${maxWidthPercent}%`, alignSelf: 'center' }
          : { marginHorizontal: Spacing.lg }),
        marginBottom: Spacing.md,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <SkeletonLoader width={40} height={40} borderRadius={20} />
        <View style={{ marginLeft: Spacing.md, flex: 1 }}>
          <SkeletonLoader width={120} height={14} />
          <SkeletonLoader width={80} height={12} style={{ marginTop: 4 }} />
        </View>
      </View>
      <SkeletonLoader height={180} borderRadius={BorderRadius.lg} style={{ marginTop: Spacing.md }} />
      <SkeletonLoader height={20} style={{ marginTop: Spacing.md }} />
      <SkeletonLoader width="80%" height={20} style={{ marginTop: Spacing.sm }} />
      <SkeletonLoader height={2} style={{ marginTop: Spacing.md, marginBottom: Spacing.md, opacity: 0.35 }} />
      {[0, 1, 2, 3].map((i) => (
        <SkeletonLoader key={i} height={60} borderRadius={BorderRadius.md} style={{ marginTop: Spacing.sm }} />
      ))}
    </View>
  );
}

export function AnswerCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.borderLight, borderRadius: BorderRadius.md, padding: Spacing.md }}>
      <SkeletonLoader width={80} height={28} borderRadius={14} />
      <SkeletonLoader height={14} style={{ marginTop: Spacing.sm }} />
      <SkeletonLoader height={14} style={{ marginTop: Spacing.xs }} />
      <SkeletonLoader width="60%" height={14} style={{ marginTop: Spacing.xs }} />
    </View>
  );
}
