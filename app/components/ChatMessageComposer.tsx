import React, { useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
  type TextInputProps,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

export type ChatComposerReplyPreview = {
  senderName: string;
  text: string;
};

type ChatMessageComposerProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  sending?: boolean;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  bottomInset: number;
  keyboardVisible: boolean;
  /** When set, replaces the input with an info banner (blocked / muted states). */
  blockedMessage?: string | null;
  replyPreview?: ChatComposerReplyPreview | null;
  onCancelReply?: () => void;
  inputRef?: React.RefObject<TextInput | null>;
  onFocus?: TextInputProps['onFocus'];
};

export function ChatMessageComposer({
  value,
  onChangeText,
  onSend,
  sending = false,
  disabled = false,
  placeholder = 'Message…',
  maxLength = 2000,
  bottomInset,
  keyboardVisible,
  blockedMessage = null,
  replyPreview = null,
  onCancelReply,
  inputRef,
  onFocus,
}: ChatMessageComposerProps) {
  const { colors, isDark } = useTheme();
  const canSend = value.trim().length > 0 && !sending && !disabled;

  const shellStyle = useMemo(
    () => ({
      borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(108,92,231,0.12)',
      backgroundColor: isDark ? 'rgba(28,28,34,0.88)' : 'rgba(255,255,255,0.94)',
      shadowColor: isDark ? '#000' : colors.primary,
    }),
    [colors.primary, isDark],
  );

  const inputTint = isDark ? 'rgba(255,255,255,0.06)' : colors.inputBackground;

  return (
    <View
      style={[
        styles.dock,
        {
          paddingBottom: keyboardVisible ? Spacing.sm : Math.max(bottomInset, Spacing.sm),
        },
      ]}
    >
      {blockedMessage ? (
        <View
          style={[
            styles.blockedCard,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.borderLight,
              borderColor: isDark ? 'rgba(255,255,255,0.08)' : colors.border,
            },
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={colors.textSecondary}
            style={styles.blockedIcon}
          />
          <Text style={[styles.blockedText, { color: colors.textSecondary }]}>{blockedMessage}</Text>
        </View>
      ) : (
        <View style={[styles.shell, shellStyle]}>
          {Platform.OS === 'ios' ? (
            <BlurView
              tint={isDark ? 'dark' : 'light'}
              intensity={isDark ? 48 : 72}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            style={[
              styles.shellTint,
              {
                backgroundColor: Platform.OS === 'ios'
                  ? isDark
                    ? 'rgba(20,20,26,0.55)'
                    : 'rgba(255,255,255,0.72)'
                  : shellStyle.backgroundColor,
              },
            ]}
          />

          {replyPreview ? (
            <View
              style={[
                styles.replyPreview,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.primary + '10',
                  borderColor: isDark ? 'rgba(255,255,255,0.08)' : colors.primary + '22',
                },
              ]}
            >
              <View style={[styles.replyAccent, { backgroundColor: colors.primary }]} />
              <View style={styles.replyPreviewBody}>
                <Text style={[styles.replyPreviewName, { color: colors.primary }]} numberOfLines={1}>
                  Replying to {replyPreview.senderName}
                </Text>
                <Text style={[styles.replyPreviewText, { color: colors.textSecondary }]} numberOfLines={2}>
                  {replyPreview.text}
                </Text>
              </View>
              <TouchableOpacity
                onPress={onCancelReply}
                hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Cancel reply"
              >
                <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.row}>
            <View style={[styles.inputField, { backgroundColor: inputTint }]}>
              <TextInput
                ref={inputRef}
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                placeholderTextColor={colors.textTertiary}
                style={[styles.input, { color: colors.text }]}
                multiline
                maxLength={maxLength}
                editable={!disabled && !sending}
                onFocus={onFocus}
                returnKeyType="default"
                blurOnSubmit={false}
                {...(Platform.OS === 'android'
                  ? { textAlignVertical: 'top' as const, includeFontPadding: false }
                  : {})}
              />
            </View>

            <TouchableOpacity
              onPress={onSend}
              disabled={!canSend}
              activeOpacity={0.82}
              style={[
                styles.sendBtn,
                canSend
                  ? {
                      backgroundColor: colors.primary,
                      shadowColor: colors.primary,
                      shadowOpacity: 0.35,
                      shadowRadius: 8,
                      shadowOffset: { width: 0, height: 3 },
                      elevation: 4,
                    }
                  : {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
                    },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSend }}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons
                  name="arrow-up"
                  size={20}
                  color={canSend ? colors.white : colors.textTertiary}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
  },
  shell: {
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.14,
        shadowRadius: 20,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  shellTint: {
    ...StyleSheet.absoluteFill,
  },
  replyPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.sm,
    paddingRight: Spacing.sm,
    marginBottom: Spacing.xs,
    overflow: 'hidden',
  },
  replyAccent: {
    width: 3,
    alignSelf: 'stretch',
    marginRight: Spacing.sm,
  },
  replyPreviewBody: {
    flex: 1,
    minWidth: 0,
    paddingRight: Spacing.xs,
  },
  replyPreviewName: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    marginBottom: 2,
  },
  replyPreviewText: {
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  inputField: {
    flex: 1,
    borderRadius: BorderRadius.xl,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? Spacing.sm : Spacing.xs,
  },
  input: {
    flex: 1,
    fontSize: FontSize.md,
    lineHeight: 22,
    maxHeight: 120,
    paddingTop: 0,
    paddingBottom: 0,
    margin: 0,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  blockedCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  blockedIcon: {
    marginTop: 1,
    marginRight: Spacing.sm,
  },
  blockedText: {
    flex: 1,
    fontSize: FontSize.sm,
    lineHeight: 20,
    fontWeight: '500',
  },
});
