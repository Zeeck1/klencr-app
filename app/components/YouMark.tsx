import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, BorderRadius, Spacing } from '../constants/theme';

/** Label shown when the viewer is the author of the post. */
export function YouMark({ size = 'default' }: { size?: 'default' | 'large' }) {
  const { colors } = useTheme();
  const isLarge = size === 'large';

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: colors.primary + '22',
          paddingHorizontal: isLarge ? Spacing.sm : Spacing.xs + 2,
          paddingVertical: isLarge ? 3 : 2,
        },
      ]}
      accessibilityLabel="Your post"
      accessibilityRole="text"
    >
      <Text
        style={[
          styles.label,
          {
            color: colors.primary,
            fontSize: isLarge ? FontSize.sm : FontSize.xs,
          },
        ]}
      >
        You
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: BorderRadius.full,
    flexShrink: 0,
  },
  label: {
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
