import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions, NativeSyntheticEvent, NativeScrollEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AiLinkCard } from './AiLinkCard';
import type { AiResponseLinkItem } from '../lib/coalesceAiResponseBlocks';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiLinkCarouselProps = {
  links: AiResponseLinkItem[];
  isDark: boolean;
  colors: ThemeColors;
};

export function AiLinkCarousel({ links, isDark, colors }: AiLinkCarouselProps) {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.min(248, Math.round(screenWidth * 0.68));
  const snapInterval = cardWidth + Spacing.sm;
  const [activeIndex, setActiveIndex] = useState(0);

  const showDots = links.length > 1;

  const handleScroll = useMemo(
    () => (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const index = Math.round(x / snapInterval);
      setActiveIndex(Math.max(0, Math.min(index, links.length - 1)));
    },
    [links.length, snapInterval],
  );

  if (links.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: `${colors.primary}${isDark ? '22' : '14'}` }]}>
          <Ionicons name="newspaper-outline" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Sources</Text>
        <View style={[styles.countPill, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surfaceElevated }]}>
          <Text style={[styles.countText, { color: colors.textSecondary }]}>{links.length}</Text>
        </View>
        {links.length > 2 ? (
          <View style={styles.swipeHint}>
            <Ionicons name="chevron-back" size={12} color={colors.textTertiary} />
            <Text style={[styles.swipeHintText, { color: colors.textTertiary }]}>Swipe</Text>
            <Ionicons name="chevron-forward" size={12} color={colors.textTertiary} />
          </View>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={snapInterval}
        snapToAlignment="start"
        disableIntervalMomentum
        onScroll={handleScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.scrollContent}
      >
        {links.map((link, index) => (
          <AiLinkCard
            key={`${link.url}-${index}`}
            url={link.url}
            label={link.label}
            isDark={isDark}
            colors={colors}
            variant="carousel"
            width={cardWidth}
          />
        ))}
      </ScrollView>

      {showDots ? (
        <View style={styles.dotsRow}>
          {links.map((link, index) => (
            <View
              key={`dot-${link.url}-${index}`}
              style={[
                styles.dot,
                {
                  backgroundColor:
                    index === activeIndex
                      ? colors.primary
                      : isDark
                        ? 'rgba(255,255,255,0.18)'
                        : colors.border,
                  width: index === activeIndex ? 16 : 6,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: 2,
  },
  headerIcon: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  countPill: {
    minWidth: 26,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  swipeHint: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
  swipeHintText: {
    fontSize: 11,
    fontWeight: '600',
  },
  scrollContent: {
    paddingHorizontal: 2,
    paddingBottom: 2,
    gap: Spacing.sm,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 2,
  },
  dot: {
    height: 6,
    borderRadius: BorderRadius.full,
  },
});
