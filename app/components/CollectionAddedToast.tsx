import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ToastConfigParams } from 'react-native-toast-message';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize } from '../constants/theme';

export function CollectionAddedToast({ text1 }: ToastConfigParams<{ text1?: string }>) {
  const { colors, isDark } = useTheme();

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: isDark ? 'rgba(28,28,30,0.94)' : 'rgba(255,255,255,0.98)',
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
          shadowColor: colors.black,
        },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.iconBadge, { backgroundColor: colors.primary + (isDark ? '33' : '18') }]}>
        <Ionicons name="bookmark" size={14} color={colors.primary} />
      </View>
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {text1}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 6,
    maxWidth: '88%',
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
});
