import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FormattedAiResponseText } from './FormattedAiResponseText';
import { chatMessageTextStyle } from '../lib/multilingualText';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';
import type { TextProps, TextStyle } from 'react-native';

type AiResponseNoteProps = {
  text: string;
  isDark: boolean;
  colors: ThemeColors;
  textStyle?: TextStyle | TextStyle[];
  textProps?: Omit<TextProps, 'children' | 'style'>;
};

function noteKind(text: string): 'news' | 'tip' | 'summary' {
  const lower = text.toLowerCase();
  if (/\b(news|headline|report|breaking|update|today|yesterday)\b/.test(lower)) return 'news';
  if (/\b(tip|note|remember|heads-up|fyi)\b/.test(lower)) return 'tip';
  return 'summary';
}

const NOTE_META = {
  news: { label: 'News brief', icon: 'newspaper-outline' as const },
  tip: { label: 'Quick note', icon: 'bulb-outline' as const },
  summary: { label: 'Summary', icon: 'reader-outline' as const },
};

export function AiResponseNote({ text, isDark, colors, textStyle, textProps }: AiResponseNoteProps) {
  const kind = useMemo(() => noteKind(text), [text]);
  const meta = NOTE_META[kind];

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : `${colors.primary}06`,
          borderColor: isDark ? 'rgba(255,255,255,0.1)' : `${colors.primary}18`,
          shadowColor: colors.primary,
          shadowOpacity: isDark ? 0 : 0.06,
        },
      ]}
    >
      <View style={[styles.accent, { backgroundColor: colors.primary }]} />
      <View style={styles.content}>
        <View style={styles.labelRow}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}${isDark ? '24' : '14'}` }]}>
            <Ionicons name={meta.icon} size={14} color={colors.primary} />
          </View>
          <Text style={[styles.label, { color: colors.primary }]}>{meta.label}</Text>
        </View>
        <FormattedAiResponseText
          style={chatMessageTextStyle([
            styles.noteText,
            { color: isDark ? 'rgba(255,255,255,0.92)' : colors.text },
            textStyle,
          ])}
          {...textProps}
        >
          {text}
        </FormattedAiResponseText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg + 2,
    overflow: 'visible',
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 10,
    elevation: 2,
  },
  accent: {
    width: 3,
  },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    gap: Spacing.sm,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconWrap: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  noteText: {
    fontSize: FontSize.sm,
  },
});
