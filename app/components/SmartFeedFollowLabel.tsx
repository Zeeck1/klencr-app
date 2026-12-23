import React, { memo } from 'react';
import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';

type SmartFeedFollowLabelProps = {
  following: boolean;
  busy?: boolean;
  onPress: () => void;
  compact?: boolean;
  borderless?: boolean;
};

function SmartFeedFollowLabelComponent({
  following,
  busy = false,
  onPress,
  compact = false,
  borderless = false,
}: SmartFeedFollowLabelProps) {
  const { colors, isDark } = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={following ? SocialLabels.hookedTapToUnhook : SocialLabels.hookUser}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        following ? styles.buttonFollowing : styles.buttonFollow,
        borderless && styles.buttonBorderless,
        {
          backgroundColor: following
            ? isDark || borderless
              ? 'rgba(255,255,255,0.14)'
              : colors.borderLight
            : borderless
              ? colors.primary + '44'
              : isDark
                ? colors.primary + '32'
                : colors.primary + '16',
          borderColor: borderless || following ? 'transparent' : colors.primary + '55',
          opacity: busy ? 0.6 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          compact && styles.labelCompact,
          !following && styles.labelFollow,
          {
            color: borderless
              ? following
                ? 'rgba(255,255,255,0.82)'
                : '#FFFFFF'
              : following
                ? colors.textSecondary
                : colors.primary,
          },
        ]}
      >
        {following ? SocialLabels.hooked : SocialLabels.hook}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
    minWidth: 72,
    alignItems: 'center',
  },
  buttonFollow: {
    borderWidth: 1,
  },
  buttonFollowing: {},
  buttonCompact: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    minWidth: 64,
  },
  buttonBorderless: {
    borderWidth: 0,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  label: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  labelFollow: {
    fontWeight: '800',
  },
  labelCompact: {
    fontSize: 10,
  },
});

export const SmartFeedFollowLabel = memo(SmartFeedFollowLabelComponent);
