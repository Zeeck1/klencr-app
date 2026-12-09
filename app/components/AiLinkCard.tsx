import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Linking, Alert, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { getLinkDisplayMeta } from '../lib/parseAiResponseLinks';
import { fetchLinkPreview, getSiteIconUrl, type LinkPreview } from '../lib/linkPreview';
import { FontSize, BorderRadius, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiLinkCardProps = {
  url: string;
  label?: string;
  isDark: boolean;
  colors: ThemeColors;
  variant?: 'full' | 'carousel';
  width?: number;
};

export function AiLinkCard({
  url,
  label,
  isDark,
  colors,
  variant = 'full',
  width,
}: AiLinkCardProps) {
  const fallbackMeta = useMemo(() => getLinkDisplayMeta(url, label), [url, label]);
  const placeholderIcon = useMemo(() => getSiteIconUrl(url), [url]);
  const accent = colors.primary;
  const [preview, setPreview] = useState<LinkPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setImageFailed(false);
    void fetchLinkPreview(url, label).then((data) => {
      if (!cancelled) {
        setPreview(data);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url, label]);

  const title = preview?.title ?? fallbackMeta.title;
  const subtitle = preview?.siteName ?? preview?.description ?? fallbackMeta.subtitle;
  const previewImageUrl = preview?.imageUrl ?? null;
  const previewImageFit = preview?.imageFit ?? 'cover';
  const heroUrl =
    previewImageUrl && !imageFailed
      ? previewImageUrl
      : placeholderIcon;
  const heroFit =
    previewImageUrl && !imageFailed && previewImageFit === 'cover' ? 'cover' : 'contain';
  const showImage = Boolean(heroUrl);

  const openLink = useCallback(async () => {
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        Alert.alert('Cannot open link', 'This link is not supported on your device.');
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert('Cannot open link', 'Please try again or copy the URL manually.');
    }
  }, [url]);

  const isCarousel = variant === 'carousel';

  return (
    <Pressable
      onPress={openLink}
      style={({ pressed }) => [
        styles.card,
        isCarousel && styles.cardCarousel,
        width != null && { width },
        {
          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surface,
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight,
          opacity: pressed ? 0.92 : 1,
        },
      ]}
      accessibilityRole="link"
      accessibilityLabel={`Open link ${title}`}
      accessibilityHint={url}
    >
      <View
        style={[
          styles.mediaWrap,
          isCarousel && styles.mediaWrapCarousel,
          { backgroundColor: isDark ? '#141414' : '#ECECF0' },
        ]}
      >
        {showImage ? (
          <View style={[styles.previewImageWrap, heroFit === 'contain' && styles.previewIconPad]}>
            <Image
              source={{ uri: heroUrl! }}
              style={styles.previewImageFill}
              contentFit={heroFit}
              cachePolicy="memory-disk"
              transition={200}
              onError={() => {
                if (previewImageUrl && heroUrl === previewImageUrl) {
                  setImageFailed(true);
                }
              }}
            />
          </View>
        ) : (
          <View style={[styles.previewFallback, { backgroundColor: `${accent}${isDark ? '28' : '16'}` }]}>
            {loading ? (
              <ActivityIndicator size="small" color={accent} />
            ) : (
              <Ionicons name="globe-outline" size={40} color={accent} />
            )}
          </View>
        )}
        <View style={[styles.openFab, { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.92)' }]}>
          <Ionicons name="open-outline" size={16} color={isDark ? '#fff' : accent} />
        </View>
      </View>

      <View style={[styles.footer, isCarousel && styles.footerCarousel]}>
        <View style={styles.footerText}>
          <Text
            style={[
              styles.title,
              isCarousel && styles.titleCarousel,
              { color: isDark ? '#FFFFFF' : colors.text },
            ]}
            numberOfLines={isCarousel ? 2 : 2}
          >
            {title}
          </Text>
          <Text
            style={[
              styles.subtitle,
              isCarousel && styles.subtitleCarousel,
              { color: isDark ? 'rgba(255,255,255,0.52)' : colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
        {!isCarousel ? (
          <Ionicons name="chevron-forward" size={18} color={isDark ? 'rgba(255,255,255,0.35)' : colors.textTertiary} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg + 2,
    marginTop: Spacing.sm,
    overflow: 'hidden',
  },
  cardCarousel: {
    marginTop: 0,
    borderRadius: BorderRadius.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
  },
  mediaWrap: {
    width: '100%',
    height: 148,
    position: 'relative',
    backgroundColor: '#111',
  },
  mediaWrapCarousel: {
    height: 112,
  },
  previewImageWrap: {
    ...StyleSheet.absoluteFill,
  },
  previewIconPad: {
    padding: 28,
  },
  previewImageFill: {
    width: '100%',
    height: '100%',
  },
  previewFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openFab: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: Spacing.sm,
  },
  footerCarousel: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.sm,
  },
  footerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: FontSize.md,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  titleCarousel: {
    fontSize: FontSize.sm,
    lineHeight: 18,
  },
  subtitle: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    marginTop: 4,
  },
  subtitleCarousel: {
    fontSize: 11,
    marginTop: 2,
  },
});
