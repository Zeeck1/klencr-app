import React from 'react';
import { View, Text } from 'react-native';
import { getModelAccent, getModelAccentBg, AI_MODELS, type AiModelName } from '../types/models';
import { FontSize, BorderRadius, Spacing } from '../constants/theme';
import { useTheme } from '../contexts/ThemeContext';

interface ModelBadgeProps {
  model: AiModelName;
  size?: 'small' | 'medium' | 'large';
}

const SIZE_CONFIG = {
  small: { px: Spacing.sm, py: 2, nameSize: FontSize.xs },
  medium: { px: Spacing.md, py: Spacing.xs, nameSize: FontSize.sm },
  large: { px: Spacing.lg, py: Spacing.sm, nameSize: FontSize.md },
};

export function ModelBadge({ model, size = 'medium' }: ModelBadgeProps) {
  const { colors } = useTheme();
  const config = AI_MODELS[model];
  const s = SIZE_CONFIG[size];
  const accent = getModelAccent(model, colors);
  const bgColor = getModelAccentBg(model, colors);

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: BorderRadius.full,
        backgroundColor: bgColor,
        paddingHorizontal: s.px,
        paddingVertical: s.py,
      }}
    >
      <Text style={{ fontWeight: '600', color: accent, fontSize: s.nameSize }}>{config.displayName}</Text>
    </View>
  );
}
