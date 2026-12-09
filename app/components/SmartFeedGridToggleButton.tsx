import React from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../constants/theme';
import { SMART_FEED_MEDIA_OVERLAY } from '../lib/smartFeedMediaOverlay';

type SmartFeedGridToggleButtonProps = {
  active?: boolean;
  onPress: () => void;
  /** Light icon on dark media hero (default) vs themed pill on text cards. */
  variant?: 'media' | 'text';
  color?: string;
  backgroundColor?: string;
};

export function SmartFeedGridToggleButton({
  active = false,
  onPress,
  variant = 'media',
  color = SMART_FEED_MEDIA_OVERLAY.iconColor,
  backgroundColor = 'transparent',
}: SmartFeedGridToggleButtonProps) {
  const isMedia = variant === 'media';

  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={active ? 'Show single post view' : 'Show grid view'}
      style={[
        isMedia ? styles.mediaButton : styles.textButton,
        !isMedia ? { backgroundColor } : null,
      ]}
      activeOpacity={0.88}
    >
      <Ionicons
        name={active ? 'albums-outline' : 'grid-outline'}
        size={isMedia ? SMART_FEED_MEDIA_OVERLAY.iconGlyphSize : 16}
        color={color}
      />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  mediaButton: {
    width: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    height: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    borderRadius: SMART_FEED_MEDIA_OVERLAY.iconButtonSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textButton: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const SMART_FEED_GRID_TOGGLE_INSET = Spacing.md;
