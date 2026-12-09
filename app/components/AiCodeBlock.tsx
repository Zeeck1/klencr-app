import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { showCopiedToast } from '../lib/copyToast';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiCodeBlockProps = {
  code: string;
  language?: string;
  isDark: boolean;
  colors: ThemeColors;
};

const CODE_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

function formatLanguageLabel(language?: string): string {
  if (!language) return 'Code';
  const normalized = language.trim().toLowerCase();
  const labels: Record<string, string> = {
    js: 'JavaScript',
    javascript: 'JavaScript',
    ts: 'TypeScript',
    typescript: 'TypeScript',
    tsx: 'TSX',
    jsx: 'JSX',
    py: 'Python',
    python: 'Python',
    rb: 'Ruby',
    ruby: 'Ruby',
    sh: 'Shell',
    bash: 'Bash',
    zsh: 'Shell',
    shell: 'Shell',
    json: 'JSON',
    html: 'HTML',
    css: 'CSS',
    sql: 'SQL',
    go: 'Go',
    rust: 'Rust',
    java: 'Java',
    kotlin: 'Kotlin',
    swift: 'Swift',
    c: 'C',
    cpp: 'C++',
    'c++': 'C++',
    csharp: 'C#',
    'c#': 'C#',
    cs: 'C#',
    yaml: 'YAML',
    yml: 'YAML',
    md: 'Markdown',
    markdown: 'Markdown',
  };
  return labels[normalized] ?? language;
}

export function AiCodeBlock({ code, language, isDark, colors }: AiCodeBlockProps) {
  const body = code.replace(/\n$/, '');
  const label = formatLanguageLabel(language);
  const [copied, setCopied] = useState(false);

  const copyCode = useCallback(async () => {
    if (!body.trim()) return;
    try {
      await Clipboard.setStringAsync(body);
      setCopied(true);
      showCopiedToast('Code copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showCopiedToast('Copy failed');
    }
  }, [body]);

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: isDark ? '#0D1117' : '#F6F8FA',
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
            borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
          },
        ]}
      >
        <Text style={[styles.language, { color: isDark ? 'rgba(255,255,255,0.55)' : colors.textSecondary }]}>
          {label}
        </Text>
        <Pressable
          onPress={() => void copyCode()}
          hitSlop={8}
          style={({ pressed }) => [styles.copyBtn, { opacity: pressed ? 0.7 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel={copied ? 'Copied' : 'Copy code'}
        >
          <Ionicons
            name={copied ? 'checkmark-outline' : 'copy-outline'}
            size={14}
            color={copied ? colors.success : isDark ? 'rgba(255,255,255,0.72)' : colors.textSecondary}
          />
          <Text
            style={[
              styles.copyText,
              { color: copied ? colors.success : isDark ? 'rgba(255,255,255,0.72)' : colors.textSecondary },
            ]}
          >
            {copied ? 'Copied' : 'Copy'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator
        contentContainerStyle={styles.scrollContent}
      >
        <Text
          selectable
          style={[
            styles.code,
            {
              color: isDark ? '#E6EDF3' : '#24292F',
              fontFamily: CODE_FONT,
            },
          ]}
        >
          {body}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  language: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
  },
  copyText: {
    fontSize: 11,
    fontWeight: '600',
  },
  scrollContent: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.sm,
  },
  code: {
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
});
