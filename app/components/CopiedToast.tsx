import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ToastConfigParams } from 'react-native-toast-message';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize } from '../constants/theme';

export function CopiedToast({ text1 }: ToastConfigParams<{ text1?: string }>) {
  const { colors, isDark } = useTheme();

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: isDark ? 'rgba(28,28,30,0.96)' : 'rgba(255,255,255,0.98)',
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
          shadowColor: colors.black,
        },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.iconBadge, { backgroundColor: isDark ? 'rgba(52,199,89,0.22)' : 'rgba(52,199,89,0.14)' }]}>
        <Ionicons name="checkmark" size={15} color="#34C759" />
      </View>
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {text1 ?? 'Copied to clipboard'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
    maxWidth: '90%',
  },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    letterSpacing: 0.15,
  },
});
