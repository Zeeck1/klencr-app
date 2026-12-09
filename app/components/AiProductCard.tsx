import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  Linking,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { AiProductItem } from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

type AiProductCardsProps = {
  items: AiProductItem[];
  isDark: boolean;
  colors: ThemeColors;
};

function ProductCardItem({
  item,
  compact,
  isDark,
  colors,
}: {
  item: AiProductItem;
  compact: boolean;
  isDark: boolean;
  colors: ThemeColors;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  const openProduct = useCallback(() => {
    if (!item.url) return;
    void Linking.openURL(item.url).catch(() => {
      Alert.alert('Cannot open link', 'This product link could not be opened on your device.');
    });
  }, [item.url]);

  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : colors.surface;
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;
  const imageBg = isDark ? 'rgba(255,255,255,0.04)' : '#F2F4F8';

  return (
    <View
      style={[
        styles.card,
        compact ? styles.cardCarousel : styles.cardFull,
        { backgroundColor: cardBg, borderColor },
      ]}
    >
      <View style={[styles.imageWrap, { backgroundColor: imageBg }]}>
        {item.imageUrl && !imageFailed ? (
          <Image
            source={{ uri: item.imageUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={180}
            onError={() => setImageFailed(true)}
          />
        ) : (
          <View style={styles.imageFallback}>
            <Ionicons name="bag-handle-outline" size={28} color={colors.primary} />
          </View>
        )}
        {item.badge ? (
          <View style={[styles.badge, { backgroundColor: colors.primary }]}>
            <Text style={styles.badgeText} numberOfLines={1}>
              {item.badge}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        {item.merchant ? (
          <Text style={[styles.merchant, { color: colors.textTertiary }]} numberOfLines={1}>
            {item.merchant}
          </Text>
        ) : null}

        <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
          {item.name}
        </Text>

        {item.rating != null ? (
          <View style={styles.ratingRow}>
            <Ionicons name="star" size={13} color="#F59E0B" />
            <Text style={[styles.ratingText, { color: colors.text }]}>
              {item.rating.toFixed(1)}
            </Text>
            {item.reviewCount != null ? (
              <Text style={[styles.reviewCount, { color: colors.textTertiary }]}>
                ({item.reviewCount})
              </Text>
            ) : null}
          </View>
        ) : null}

        {item.price ? (
          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: colors.text }]}>{item.price}</Text>
            {item.originalPrice ? (
              <Text style={[styles.originalPrice, { color: colors.textTertiary }]}>
                {item.originalPrice}
              </Text>
            ) : null}
          </View>
        ) : null}

        {item.description ? (
          <Text style={[styles.description, { color: colors.textSecondary }]} numberOfLines={2}>
            {item.description}
          </Text>
        ) : null}

        {item.url ? (
          <Pressable
            onPress={openProduct}
            style={({ pressed }) => [
              styles.ctaBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
            accessibilityRole="link"
            accessibilityLabel={item.ctaLabel || `View ${item.name}`}
          >
            <Text style={styles.ctaText}>{item.ctaLabel || 'View Product'}</Text>
            <Ionicons name="open-outline" size={13} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function AiProductCards({ items, isDark, colors }: AiProductCardsProps) {
  if (items.length === 0) return null;

  if (items.length === 1) {
    return (
      <View style={styles.singleWrap}>
        <ProductCardItem item={items[0]} compact={false} isDark={isDark} colors={colors} />
      </View>
    );
  }

  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.carouselContent}
      style={styles.carousel}
    >
      {items.map((item, idx) => (
        <ProductCardItem
          key={`${item.name}-${idx}`}
          item={item}
          compact
          isDark={isDark}
          colors={colors}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  singleWrap: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  carousel: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  carouselContent: {
    gap: Spacing.sm + 2,
    paddingRight: Spacing.sm,
  },
  card: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardFull: {
    width: '100%',
  },
  cardCarousel: {
    width: 224,
  },
  imageWrap: {
    width: '100%',
    height: 132,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  body: {
    padding: Spacing.md,
    gap: 4,
  },
  merchant: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  name: {
    fontSize: FontSize.sm + 1,
    fontWeight: '700',
    lineHeight: 20,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  ratingText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  reviewCount: {
    fontSize: FontSize.xs,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.xs + 2,
    marginTop: 2,
  },
  price: {
    fontSize: FontSize.md + 1,
    fontWeight: '800',
  },
  originalPrice: {
    fontSize: FontSize.xs + 1,
    textDecorationLine: 'line-through',
  },
  description: {
    fontSize: FontSize.xs + 1,
    lineHeight: 17,
    marginTop: 2,
  },
  ctaBtn: {
    marginTop: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  ctaText: {
    color: '#FFFFFF',
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
});
