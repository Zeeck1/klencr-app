import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { CachedImageViewer, makeImageViewerHeader } from './ImageViewerSafeHeader';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiImageCardProps = {
  url: string;
  alt?: string;
  isDark: boolean;
  colors: ThemeColors;
};

export function AiImageCard({ url, alt, isDark, colors }: AiImageCardProps) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const caption = alt?.trim() || 'Image';
  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setViewerOpen(false)),
    [],
  );

  return (
    <>
      <Pressable
        onPress={() => setViewerOpen(true)}
        disabled={failed}
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surface,
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight,
            opacity: pressed ? 0.94 : 1,
          },
        ]}
        accessibilityRole="imagebutton"
        accessibilityLabel={`View image: ${caption}`}
      >
        <View style={[styles.mediaWrap, { backgroundColor: isDark ? '#101014' : '#ECECF0' }]}>
          {!failed ? (
            <Image
              source={{ uri: url }}
              style={styles.image}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={220}
              onLoadStart={() => setLoading(true)}
              onLoad={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setFailed(true);
              }}
            />
          ) : (
            <View style={styles.fallback}>
              <Ionicons name="image-outline" size={36} color={colors.primary} />
              <Text style={[styles.fallbackText, { color: isDark ? 'rgba(255,255,255,0.55)' : colors.textSecondary }]}>
                Could not load image
              </Text>
            </View>
          )}

          {loading && !failed ? (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : null}

          <View style={styles.bottomScrim} pointerEvents="none" />

          <View style={[styles.expandFab, { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.92)' }]}>
            <Ionicons name="expand-outline" size={16} color={isDark ? '#fff' : colors.primary} />
          </View>

          <View style={styles.captionRow} pointerEvents="none">
            <View style={styles.mediaBadge}>
              <Ionicons name="image" size={12} color="#fff" />
              <Text style={styles.mediaBadgeText}>Image</Text>
            </View>
            {alt?.trim() ? (
              <Text style={styles.caption} numberOfLines={2}>
                {alt.trim()}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>

      <CachedImageViewer
        visible={viewerOpen && !failed}
        uri={url}
        onRequestClose={() => setViewerOpen(false)}
        HeaderComponent={ImageViewerHeader}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '72%',
    maxWidth: 260,
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    marginTop: Spacing.sm,
    overflow: 'hidden',
  },
  mediaWrap: {
    width: '100%',
    minHeight: 220,
    maxHeight: 360,
    aspectRatio: 9 / 14,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  fallbackText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 96,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  expandFab: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionRow: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    bottom: Spacing.sm + 2,
    gap: 6,
  },
  mediaBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  mediaBadgeText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  caption: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '600',
    lineHeight: 19,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
