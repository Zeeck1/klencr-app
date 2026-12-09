import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

/** Folder-style tab label for posts published with Surprised! — sits above question / image. */
export function SurprisedPostTab({ noOuterMargin }: { noOuterMargin?: boolean }) {
  const { colors } = useTheme();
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
            backgroundColor: colors.primary + '1A',
            borderColor: colors.primary + '55',
          },
        ]}
      >
        <Text style={[styles.label, { color: colors.primary }]}>surprised</Text>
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
    borderTopLeftRadius: BorderRadius.sm,
    borderTopRightRadius: BorderRadius.sm,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: BorderRadius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.15,
    textTransform: 'lowercase',
  },
});
