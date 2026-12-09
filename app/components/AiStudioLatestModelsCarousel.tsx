import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { AI_MODEL_TIER_DISPLAY } from '../constants/aiModelTier';
import { AI_MODEL_ORDER, MODEL_BRAND, getModelAccent, type AiModelName } from '../types/models';
import { AiModelLogo } from './AiModelLogo';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

const LATEST_MODELS = AI_MODEL_ORDER;
const AUTO_SWIPE_MS = 4500;

type AiStudioLatestModelsCarouselProps = {
  isDark: boolean;
};

export function AiStudioLatestModelsCarousel({ isDark }: AiStudioLatestModelsCarouselProps) {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const cardGap = Spacing.md;
  const horizontalPad = Spacing.lg;
  const cardWidth = windowWidth - horizontalPad * 2;
  const snapInterval = cardWidth + cardGap;
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<FlatList<AiModelName>>(null);
  const activeIndexRef = useRef(0);
  const userInteractingRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToIndex = useCallback(
    (index: number, animated = true) => {
      const clamped = ((index % LATEST_MODELS.length) + LATEST_MODELS.length) % LATEST_MODELS.length;
      activeIndexRef.current = clamped;
      setActiveIndex(clamped);
      listRef.current?.scrollToOffset({ offset: clamped * snapInterval, animated });
    },
    [snapInterval],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      if (userInteractingRef.current) return;
      scrollToIndex(activeIndexRef.current + 1);
    }, AUTO_SWIPE_MS);
    return () => clearInterval(timer);
  }, [scrollToIndex]);

  const onScrollBeginDrag = useCallback(() => {
    userInteractingRef.current = true;
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
  }, []);

  const onScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const idx = Math.round(x / snapInterval);
      const clamped = Math.max(0, Math.min(LATEST_MODELS.length - 1, idx));
      activeIndexRef.current = clamped;
      setActiveIndex(clamped);

      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = setTimeout(() => {
        userInteractingRef.current = false;
      }, AUTO_SWIPE_MS);
    },
    [snapInterval],
  );

  useEffect(
    () => () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    },
    [],
  );

  return (
    <View
      style={[
        styles.wrap,
        {
          borderBottomColor: colors.borderLight,
          backgroundColor: isDark ? '#000000' : colors.background,
        },
      ]}
    >
      <FlatList
        ref={listRef}
        horizontal
        data={LATEST_MODELS}
        keyExtractor={(m) => m}
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={snapInterval}
        snapToAlignment="start"
        disableIntervalMomentum
        onScrollBeginDrag={onScrollBeginDrag}
        onMomentumScrollEnd={onScrollEnd}
        contentContainerStyle={{ paddingHorizontal: horizontalPad, gap: cardGap }}
        renderItem={({ item: model }) => {
          const accent = getModelAccent(model, colors);
          const latestName = AI_MODEL_TIER_DISPLAY.latest[model];
          const cardBg = isDark ? 'rgba(255,255,255,0.05)' : colors.surface;
          const glow = accent + (isDark ? '28' : '18');

          return (
            <View
              style={[
                styles.card,
                {
                  width: cardWidth,
                  backgroundColor: cardBg,
                  borderColor: accent + (isDark ? '44' : '33'),
                  shadowColor: accent,
                },
              ]}
            >
              <View style={[styles.cardGlow, { backgroundColor: glow }]} pointerEvents="none" />
              <View style={[styles.cardGlowSecondary, { backgroundColor: glow }]} pointerEvents="none" />

              <View style={styles.cardInner}>
                <AiModelLogo model={model} size={42} isDark={isDark} />

                <View style={styles.cardTextCol}>
                  <Text style={[styles.brand, { color: colors.text }]}>{MODEL_BRAND[model]}</Text>
                  <Text style={[styles.modelName, { color: accent }]} numberOfLines={1}>
                    {latestName}
                  </Text>
                </View>

                <View style={[styles.latestBadge, { backgroundColor: accent }]}>
                  <Text style={styles.latestBadgeText}>Latest</Text>
                </View>
              </View>
            </View>
          );
        }}
      />

      <View style={styles.dotsRow}>
        {LATEST_MODELS.map((model, i) => (
          <View
            key={model}
            style={[
              styles.dot,
              {
                backgroundColor: i === activeIndex ? colors.primary : colors.border,
                opacity: i === activeIndex ? 1 : 0.55,
                width: i === activeIndex ? 20 : 6,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  card: {
    height: 132,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 8,
  },
  cardGlow: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    top: -72,
    right: -36,
    opacity: 0.9,
  },
  cardGlowSecondary: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    bottom: -60,
    left: -24,
    opacity: 0.55,
  },
  cardInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.md,
  },
  cardTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  brand: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  modelName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    marginTop: 4,
    letterSpacing: -0.2,
  },
  latestBadge: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  latestBadgeText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
});
