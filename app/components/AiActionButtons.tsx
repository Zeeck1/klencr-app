import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Linking, Share, Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { showCopiedToast } from '../lib/copyToast';
import type { AiActionButtonItem } from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

type AiActionButtonsProps = {
  items: AiActionButtonItem[];
  isDark: boolean;
  colors: ThemeColors;
  onActionPress?: (item: AiActionButtonItem) => void;
};

function iconNameForButton(item: AiActionButtonItem, copied: boolean): keyof typeof Ionicons.glyphMap {
  if (copied) return 'checkmark-outline';
  if (item.action === 'copy') return 'copy-outline';
  if (item.action === 'share') return 'share-outline';
  if (item.action === 'search') return 'search-outline';
  return 'open-outline';
}

export function AiActionButtons({ items, isDark, colors, onActionPress }: AiActionButtonsProps) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handlePress = useCallback(
    async (item: AiActionButtonItem, idx: number) => {
      if (onActionPress) {
        onActionPress(item);
      }

      if (item.action === 'copy') {
        try {
          await Clipboard.setStringAsync(item.value ?? item.label);
          setCopiedIdx(idx);
          showCopiedToast('Copied to clipboard');
          setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 1800);
        } catch {
          showCopiedToast('Copy failed');
        }
        return;
      }

      if (item.action === 'share') {
        try {
          await Share.share({
            message: item.value ?? item.url ?? item.label,
            url: item.url,
          });
        } catch {
          /* cancelled */
        }
        return;
      }

      if (item.action === 'search') {
        const q = encodeURIComponent(item.value ?? item.label);
        const searchUrl = `https://www.google.com/search?q=${q}`;
        void Linking.openURL(searchUrl).catch(() => {
          Alert.alert('Cannot open search', 'Could not open browser on your device.');
        });
        return;
      }

      if (item.url) {
        void Linking.openURL(item.url).catch(() => {
          Alert.alert('Cannot open link', 'This link could not be opened on your device.');
        });
      }
    },
    [onActionPress],
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {items.map((item, idx) => {
        const isPrimary = item.variant === 'primary';
        const isOutline = item.variant === 'outline';
        const isCopied = copiedIdx === idx;
        const bg = isPrimary
          ? colors.primary
          : isOutline
            ? 'transparent'
            : isDark
              ? 'rgba(255,255,255,0.09)'
              : 'rgba(15,23,42,0.06)';
        const borderColor = isPrimary
          ? colors.primary
          : isOutline
            ? colors.primary + '70'
            : isDark
              ? 'rgba(255,255,255,0.14)'
              : colors.border;
        const textColor = isPrimary ? '#FFFFFF' : isOutline ? colors.primary : colors.text;

        return (
          <Pressable
            key={`${item.label}-${idx}`}
            onPress={() => void handlePress(item, idx)}
            style={({ pressed }) => [
              styles.btn,
              {
                backgroundColor: bg,
                borderColor,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={item.label}
          >
            <Ionicons name={iconNameForButton(item, isCopied)} size={14} color={textColor} />
            <Text style={[styles.label, { color: textColor }]} numberOfLines={1}>
              {isCopied ? 'Copied' : item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    maxWidth: '100%',
  },
  label: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
    flexShrink: 1,
  },
});
