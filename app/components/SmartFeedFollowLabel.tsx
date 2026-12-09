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
};

function SmartFeedFollowLabelComponent({
  following,
  busy = false,
  onPress,
  compact = false,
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
        {
          backgroundColor: following
            ? isDark
              ? 'rgba(255,255,255,0.08)'
              : colors.borderLight
            : isDark
              ? colors.primary + '32'
              : colors.primary + '16',
          borderColor: following ? 'transparent' : colors.primary + '55',
          opacity: busy ? 0.6 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          compact && styles.labelCompact,
          !following && styles.labelFollow,
          { color: following ? colors.textSecondary : colors.primary },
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
