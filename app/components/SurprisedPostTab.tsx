import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

/** Folder-style tab label for posts published with Surprised! — sits above question / image. */
export function SurprisedPostTab({ noOuterMargin }: { noOuterMargin?: boolean }) {
  const { isDark } = useTheme();
  return (
    <View
      style={[styles.row, noOuterMargin ? { marginBottom: 0 } : null]}
      accessibilityRole="text"
      accessibilityLabel="Surprised post"
    >
      <View
        style={[
          styles.tab,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.07)',
          },
        ]}
      >
        <Text
          style={[
            styles.label,
            { color: isDark ? 'rgba(255, 255, 255, 0.85)' : '#52525B' },
          ]}
        >
          surprised
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignSelf: 'flex-start',
    marginBottom: Spacing.xs,
  },
  tab: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
  },
  label: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.15,
    textTransform: 'lowercase',
  },
});
