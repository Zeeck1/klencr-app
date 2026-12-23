import React, { memo } from 'react';
import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { triggerLightHaptic } from '../lib/haptics';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

type SmartFeedAdviceToggleProps = {
  adviceCount: number;
  active: boolean;
  onPress: () => void;
  compact?: boolean;
};

function SmartFeedAdviceToggleComponent({
  adviceCount,
  active,
  onPress,
  compact = false,
}: SmartFeedAdviceToggleProps) {
  const { colors, isDark } = useTheme();
  const buttonSize = compact ? 36 : 40;
  const iconSize = compact ? 18 : 20;

  return (
    <TouchableOpacity
      onPress={() => {
        triggerLightHaptic();
        onPress();
      }}
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={`Advices, ${adviceCount}${active ? ', showing section' : ', tap to show section'}`}
      accessibilityState={{ selected: active }}
      style={[
        styles.button,
        {
          width: buttonSize,
          height: buttonSize,
          backgroundColor: active
            ? colors.primaryLight + (isDark ? '40' : '35')
            : isDark
              ? 'rgba(255,255,255,0.08)'
              : colors.borderLight,
          borderColor: active ? colors.primary + '66' : 'transparent',
        },
      ]}
    >
      <Ionicons
        name={active ? 'chatbubbles' : 'chatbubbles-outline'}
        size={iconSize}
        color={active ? colors.primary : colors.textSecondary}
      />
      {adviceCount > 0 ? (
        <View
          style={[
            styles.badge,
            {
              backgroundColor: active ? colors.primary : colors.textTertiary,
            },
          ]}
        >
          <Text style={[styles.badgeText, { color: colors.white }]}>
            {adviceCount > 99 ? '99+' : adviceCount}
          </Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});

export const SmartFeedAdviceToggle = memo(SmartFeedAdviceToggleComponent);
