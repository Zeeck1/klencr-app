import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  View,
  Text,
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  Platform,
  type ScrollViewProps,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const PULL_THRESHOLD = 68;

export type SmartFeedPullPhase = 'idle' | 'pull' | 'release';

type SmartFeedPullRefreshHintPillProps = {
  phase: SmartFeedPullPhase;
  refreshing: boolean;
};

/** Floating pull-to-refresh pill — rendered above the header in SmartFeedScreen. */
export function SmartFeedPullRefreshHintPill({ phase, refreshing }: SmartFeedPullRefreshHintPillProps) {
  const { isDark } = useTheme();

  const softText = isDark ? 'rgba(255,255,255,0.62)' : 'rgba(60,60,72,0.58)';
  const softIcon = isDark ? 'rgba(255,255,255,0.48)' : 'rgba(80,80,96,0.45)';
  const softBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)';

  const hintLabel = refreshing ? 'Refreshing…' : phase === 'release' ? 'Release' : 'Pull to refresh';

  const hintBody = (
    <>
      {refreshing ? (
        <ActivityIndicator size="small" color={softIcon} />
      ) : (
        <View style={{ transform: [{ rotate: phase === 'release' ? '180deg' : '0deg' }] }}>
          <Ionicons name="arrow-down" size={14} color={softIcon} />
        </View>
      )}
      <Text style={[styles.hintTitle, { color: softText }]}>{hintLabel}</Text>
    </>
  );

  return Platform.OS === 'ios' ? (
    <BlurView
      intensity={isDark ? 28 : 36}
      tint={isDark ? 'dark' : 'light'}
      style={[
        styles.hintPill,
        {
          borderColor: softBorder,
          shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.18)',
        },
      ]}
    >
      {hintBody}
    </BlurView>
  ) : (
    <View
      style={[
        styles.hintPill,
        {
          backgroundColor: isDark ? 'rgba(28,28,38,0.78)' : 'rgba(255,255,255,0.72)',
          borderColor: softBorder,
          shadowColor: isDark ? '#000' : 'rgba(0,0,0,0.12)',
        },
      ]}
    >
      {hintBody}
    </View>
  );
}

type ScrollableTarget = {
  scrollTo?: (opts: { y: number; animated?: boolean }) => void;
  getNode?: () => { scrollTo?: (opts: { y: number; animated?: boolean }) => void } | null;
};

type SmartFeedCardPullRefreshScrollProps = Omit<ScrollViewProps, 'refreshControl'> & {
  refreshing: boolean;
  onRefresh: () => void;
  /** When false, pull still works but phase callbacks are suppressed (off-screen carousel slides). */
  showPullHint?: boolean;
  onPullPhaseChange?: (phase: SmartFeedPullPhase) => void;
  pullScrollRef?: React.MutableRefObject<ScrollableTarget | null>;
};

export function SmartFeedCardPullRefreshScroll({
  refreshing,
  onRefresh,
  showPullHint = true,
  onPullPhaseChange,
  pullScrollRef,
  children,
  contentContainerStyle,
  onScroll: onScrollProp,
  onScrollEndDrag: onScrollEndDragProp,
  ...rest
}: SmartFeedCardPullRefreshScrollProps) {
  const scrollY = useRef(new Animated.Value(0)).current;
  const [pullPhase, setPullPhase] = useState<SmartFeedPullPhase>('idle');

  const emitPullPhase = useCallback(
    (phase: SmartFeedPullPhase) => {
      setPullPhase(phase);
      if (showPullHint) onPullPhaseChange?.(phase);
    },
    [onPullPhaseChange, showPullHint],
  );

  const updatePullPhase = useCallback(
    (y: number) => {
      if (refreshing) return;
      if (y < -PULL_THRESHOLD) emitPullPhase('release');
      else if (y < -12) emitPullPhase('pull');
      else emitPullPhase('idle');
    },
    [emitPullPhase, refreshing],
  );

  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: false,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          updatePullPhase(e.nativeEvent.contentOffset.y);
          if (typeof onScrollProp === 'function') {
            onScrollProp(e);
          }
        },
      }),
    [scrollY, updatePullPhase, onScrollProp],
  );

  const handleScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScrollEndDragProp?.(e);
      if (!refreshing) emitPullPhase('idle');
    },
    [emitPullPhase, onScrollEndDragProp, refreshing],
  );

  useEffect(() => {
    if (!showPullHint && pullPhase !== 'idle') {
      emitPullPhase('idle');
    }
  }, [emitPullPhase, pullPhase, showPullHint]);

  const hiddenRefreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor="transparent"
      colors={['transparent']}
      progressBackgroundColor="transparent"
      progressViewOffset={-9999}
    />
  );

  return (
    <View style={styles.wrap}>
      <Animated.ScrollView
        ref={(node: unknown) => {
          if (pullScrollRef) {
            pullScrollRef.current = node as ScrollableTarget | null;
          }
        }}
        {...rest}
        onScroll={handleScroll}
        onScrollEndDrag={handleScrollEndDrag}
        scrollEventThrottle={16}
        refreshControl={hiddenRefreshControl}
        bounces
        overScrollMode="always"
        contentContainerStyle={contentContainerStyle}
      >
        {children}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  hintTitle: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
});
