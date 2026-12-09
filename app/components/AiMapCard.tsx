import React, { useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Linking,
  Platform,
  Alert,
} from 'react-native';
import Svg, { Rect, Path, Circle, Line } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { showCopiedToast } from '../lib/copyToast';
import type { AiMapData } from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

type AiMapCardProps = {
  map: AiMapData;
  isDark: boolean;
  colors: ThemeColors;
};

function buildNativeMapUrl(map: AiMapData): string {
  if (map.url) return map.url;
  const query = encodeURIComponent(map.address || map.title);
  if (map.lat != null && map.lng != null) {
    if (Platform.OS === 'ios') {
      return `https://maps.apple.com/?ll=${map.lat},${map.lng}&q=${query}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${map.lat},${map.lng}`;
  }
  if (Platform.OS === 'ios') {
    return `https://maps.apple.com/?q=${query}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export function AiMapCard({ map, isDark, colors }: AiMapCardProps) {
  const openMaps = useCallback(() => {
    const targetUrl = buildNativeMapUrl(map);
    void Linking.openURL(targetUrl).catch(() => {
      Alert.alert('Cannot open Maps', 'Could not open this location on your device.');
    });
  }, [map]);

  const copyAddress = useCallback(async () => {
    const text =
      map.address ||
      (map.lat != null && map.lng != null ? `${map.lat.toFixed(5)}, ${map.lng.toFixed(5)}` : map.title);
    try {
      await Clipboard.setStringAsync(text);
      showCopiedToast('Location copied');
    } catch {
      showCopiedToast('Copy failed');
    }
  }, [map]);

  const cardBg = isDark ? 'rgba(255,255,255,0.05)' : colors.surface;
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;
  const mapBg = isDark ? '#151B28' : '#E8EEF5';
  const roadMajor = isDark ? 'rgba(255,255,255,0.14)' : '#FFFFFF';
  const roadMinor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';
  const parkFill = isDark ? 'rgba(16,185,129,0.14)' : 'rgba(16,185,129,0.16)';
  const waterFill = isDark ? 'rgba(59,130,246,0.18)' : 'rgba(59,130,246,0.16)';

  const coordsText =
    map.lat != null && map.lng != null
      ? `${map.lat.toFixed(4)}, ${map.lng.toFixed(4)}`
      : null;

  return (
    <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
      <Pressable
        onPress={openMaps}
        style={({ pressed }) => [styles.previewWrap, { backgroundColor: mapBg, opacity: pressed ? 0.92 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={`Open ${map.title} in Maps`}
      >
        <Svg width="100%" height={124} viewBox="0 0 320 124" preserveAspectRatio="xMidYMid slice">
          <Rect x={0} y={0} width={320} height={124} fill={mapBg} />
          {/* Park & water accents */}
          <Rect x={14} y={14} width={74} height={42} rx={10} fill={parkFill} />
          <Path d="M 220 0 Q 250 54 320 68 L 320 0 Z" fill={waterFill} />
          {/* Street grid */}
          <Line x1={0} y1={34} x2={320} y2={34} stroke={roadMinor} strokeWidth={2} />
          <Line x1={0} y1={84} x2={320} y2={84} stroke={roadMinor} strokeWidth={2} />
          <Line x1={96} y1={0} x2={96} y2={124} stroke={roadMinor} strokeWidth={2} />
          <Line x1={212} y1={0} x2={212} y2={124} stroke={roadMinor} strokeWidth={2} />
          {/* Major avenues */}
          <Path d="M -10 105 Q 110 62 330 28" stroke={roadMajor} strokeWidth={7} fill="none" />
          <Path d="M 135 -10 Q 160 65 188 134" stroke={roadMajor} strokeWidth={5.5} fill="none" />
          {/* Glowing pin */}
          <Circle cx={160} cy={62} r={22} fill={colors.primary} opacity={0.18} />
          <Circle cx={160} cy={62} r={11} fill={colors.primary} opacity={0.34} />
          <Circle cx={160} cy={62} r={6} fill={colors.primary} stroke="#FFFFFF" strokeWidth={2.5} />
        </Svg>

        {map.category ? (
          <View style={[styles.categoryBadge, { backgroundColor: isDark ? 'rgba(0,0,0,0.62)' : 'rgba(255,255,255,0.92)' }]}>
            <Ionicons name="location" size={11} color={colors.primary} />
            <Text style={[styles.categoryText, { color: isDark ? '#FFFFFF' : colors.text }]}>
              {map.category}
            </Text>
          </View>
        ) : null}

        {coordsText ? (
          <View style={[styles.coordsPill, { backgroundColor: isDark ? 'rgba(0,0,0,0.62)' : 'rgba(255,255,255,0.92)' }]}>
            <Text style={[styles.coordsText, { color: isDark ? 'rgba(255,255,255,0.85)' : colors.textSecondary }]}>
              {coordsText}
            </Text>
          </View>
        ) : null}
      </Pressable>

      <View style={styles.body}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {map.title}
        </Text>
        {map.address ? (
          <Text style={[styles.address, { color: colors.textSecondary }]} numberOfLines={2}>
            {map.address}
          </Text>
        ) : null}
        {map.description ? (
          <Text style={[styles.description, { color: colors.textTertiary }]} numberOfLines={2}>
            {map.description}
          </Text>
        ) : null}

        <View style={styles.actionsRow}>
          <Pressable
            onPress={openMaps}
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open in Maps"
          >
            <Ionicons name="navigate-outline" size={14} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Open in Maps</Text>
          </Pressable>

          <Pressable
            onPress={() => void copyAddress()}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)',
                opacity: pressed ? 0.78 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Copy location"
          >
            <Ionicons name="copy-outline" size={14} color={colors.text} />
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Copy</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  previewWrap: {
    width: '100%',
    height: 124,
    position: 'relative',
  },
  categoryBadge: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '700',
  },
  coordsPill: {
    position: 'absolute',
    bottom: Spacing.sm,
    right: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  coordsText: {
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  body: {
    padding: Spacing.md,
    gap: 4,
  },
  title: {
    fontSize: FontSize.sm + 1,
    fontWeight: '700',
  },
  address: {
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
  },
  description: {
    fontSize: FontSize.xs,
    lineHeight: 17,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  secondaryBtnText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
});
