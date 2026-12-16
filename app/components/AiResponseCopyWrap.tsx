import React, { useCallback, useState } from 'react';
import {
  View,
  Pressable,
  Text,
  Platform,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Toast from 'react-native-toast-message';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, Spacing, BorderRadius } from '../constants/theme';

export type AiResponseCopyWrapProps = {
  /** Plain answer string shown and copied (asterisk markdown removed). */
  plainText: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Optional control rendered directly below the copy icon (e.g. AI answer reactions). */
  belowCopyControl?: React.ReactNode;
};

/**
 * AI answer body wrapper: web shows a Copy control on hover; native shows a copy icon
 * beside the text. Copies the sanitized plain-text answer.
 */
export function AiResponseCopyWrap({
  plainText,
  children,
  style,
  belowCopyControl,
}: AiResponseCopyWrapProps) {
  const { colors } = useTheme();
  const [hovered, setHovered] = useState(false);
  const canCopy = plainText.trim().length > 0;

  const copy = useCallback(async () => {
    if (!canCopy) return;
    try {
      await Clipboard.setStringAsync(plainText);
      Toast.show({
        type: 'success',
        text1: 'Copied',
        text2: 'Answer copied to clipboard',
        position: 'bottom',
        visibilityTime: 1800,
      });
    } catch {
      Toast.show({ type: 'error', text1: 'Copy failed', position: 'bottom' });
    }
  }, [plainText, canCopy]);

  const webShowCopy = Platform.OS === 'web' && canCopy && hovered;

  const copyControl = canCopy ? (
    <Pressable
      onPress={(e) => {
        if (Platform.OS === 'web') {
          const ne = e?.nativeEvent as unknown as { stopPropagation?: () => void };
          ne?.stopPropagation?.();
        }
        void copy();
      }}
      style={({ pressed }) => [
        styles.copyPill,
        {
          backgroundColor: colors.surface,
          borderColor: colors.borderLight,
          opacity: pressed ? 0.88 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Copy answer text"
      hitSlop={10}
    >
      <Ionicons name="copy-outline" size={15} color={colors.textSecondary} />
      {Platform.OS === 'web' && (
        <Text style={[styles.copyLabel, { color: colors.textSecondary }]}>Copy</Text>
      )}
    </Pressable>
  ) : null;

  if (Platform.OS !== 'web') {
    if (!canCopy && !belowCopyControl) {
      return <View style={style}>{children}</View>;
    }
    return (
      <View style={[styles.row, style]}>
        <View style={styles.rowBody}>{children}</View>
        <View style={styles.rightCol}>
          {copyControl}
          {belowCopyControl}
        </View>
      </View>
    );
  }

  const webHoverProps =
    Platform.OS === 'web'
      ? {
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
        }
      : null;

  return (
    <View style={[styles.webWrap, style]} {...(webHoverProps ?? {})}>
      <View style={[styles.webInner, webShowCopy && styles.webInnerPadded]}>{children}</View>
      {webShowCopy ? (
        <View style={styles.webCopySlot} pointerEvents="box-none">
          {copyControl}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    flexShrink: 1,
  },
  rightCol: {
    alignItems: 'center',
    gap: 6,
    marginLeft: Spacing.sm,
    flexShrink: 0,
  },
  webWrap: {
    position: 'relative',
    alignSelf: 'stretch',
  },
  webInner: {
    alignSelf: 'stretch',
  },
  webInnerPadded: {
    paddingRight: 76,
  },
  webCopySlot: {
    position: 'absolute',
    top: 0,
    right: 0,
    zIndex: 4,
  },
  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: BorderRadius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 5,
  },
  copyLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
});
