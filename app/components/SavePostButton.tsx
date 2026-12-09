import React from 'react';
import { TouchableOpacity, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useSavePost } from '../hooks/useSavePost';
import { BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { showAddedToCollectionsToast } from '../lib/collectionToast';

type SavePostButtonProps = {
  postId: string;
  saved?: boolean;
  onSavedChange?: (saved: boolean) => void;
  size?: 'xs' | 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  /** Smart Feed: pill toast when a post is newly collected. */
  showAddedToast?: boolean;
};

const SIZES = {
  xs: { button: 28, icon: 15 },
  sm: { button: 36, icon: 18 },
  md: { button: 40, icon: 20 },
} as const;

export function SavePostButton({
  postId,
  saved: initialSaved = false,
  onSavedChange,
  size = 'md',
  style,
  disabled = false,
  showAddedToast = false,
}: SavePostButtonProps) {
  const { colors, isDark } = useTheme();
  const { saved, busy, toggle } = useSavePost(postId, initialSaved);
  const dims = SIZES[size];

  const handlePress = async () => {
    if (disabled || busy) return;
    const wasSaved = saved;
    try {
      await toggle();
      if (!wasSaved) {
        onSavedChange?.(true);
        if (showAddedToast) showAddedToCollectionsToast();
      } else {
        onSavedChange?.(false);
      }
    } catch {
      /* hook reverts optimistic state */
    }
  };

  return (
    <TouchableOpacity
      onPress={() => void handlePress()}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={saved ? SocialLabels.removeFromCollection : SocialLabels.collectPost}
      accessibilityState={{ disabled: disabled || busy, selected: saved }}
      style={[
        styles.button,
        {
          width: dims.button,
          height: dims.button,
          backgroundColor: saved
            ? colors.primaryLight + (isDark ? '40' : '35')
            : isDark
              ? 'rgba(255,255,255,0.08)'
              : colors.borderLight,
          borderColor: saved ? colors.primary + '66' : 'transparent',
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      <Ionicons
        name={saved ? 'bookmark' : 'bookmark-outline'}
        size={dims.icon}
        color={saved ? colors.primary : colors.textSecondary}
      />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
