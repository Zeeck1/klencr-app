import React, { useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Linking,
  Alert,
  Platform,
} from 'react-native';
import type { AiTableAlignment, AiTableData } from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

type AiTableBlockProps = {
  table: AiTableData;
  isDark: boolean;
  colors: ThemeColors;
};

const INLINE_TOKEN_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|`([^`\n]+)`/g;
const CODE_FONT = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

function renderCellContent(
  raw: string,
  textColor: string,
  linkColor: string,
  codeBg: string,
  onOpenUrl: (url: string) => void,
): React.ReactNode {
  const cleaned = raw.replace(/\*\*([\s\S]+?)\*\*/g, '$1').replace(/\*([^*\n]+?)\*/g, '$1');
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_TOKEN_RE.lastIndex = 0;

  while ((match = INLINE_TOKEN_RE.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(cleaned.slice(lastIndex, match.index));
    }
    if (match[1] && match[2]) {
      const label = match[1];
      const url = match[2];
      nodes.push(
        <Text
          key={`lnk-${match.index}`}
          onPress={(e) => {
            e?.stopPropagation?.();
            onOpenUrl(url);
          }}
          style={{ color: linkColor, fontWeight: '600', textDecorationLine: 'underline' }}
        >
          {label}
        </Text>,
      );
    } else if (match[3]) {
      nodes.push(
        <Text
          key={`cd-${match.index}`}
          style={{
            fontFamily: CODE_FONT,
            fontSize: FontSize.xs,
            backgroundColor: codeBg,
            color: textColor,
          }}
        >
          {` ${match[3]} `}
        </Text>,
      );
    }
    lastIndex = INLINE_TOKEN_RE.lastIndex;
  }

  if (lastIndex < cleaned.length) {
    nodes.push(cleaned.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : cleaned;
}

function alignStyle(alignment: AiTableAlignment): 'left' | 'center' | 'right' {
  return alignment;
}

export function AiTableBlock({ table, isDark, colors }: AiTableBlockProps) {
  const openUrl = useCallback((url: string) => {
    void Linking.openURL(url).catch(() => {
      Alert.alert('Cannot open link', 'This link could not be opened on your device.');
    });
  }, []);

  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;
  const headerBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(108,92,231,0.07)';
  const stripeBg = isDark ? 'rgba(255,255,255,0.025)' : 'rgba(15,23,42,0.02)';
  const surfaceBg = isDark ? 'rgba(255,255,255,0.03)' : colors.surface;
  const codeBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)';

  // Compute balanced column min-widths based on content length
  const colWidths = table.headers.map((header, colIdx) => {
    const maxChars = Math.max(
      header.length,
      ...table.rows.map((r) => (r[colIdx] ?? '').length),
    );
    return Math.max(88, Math.min(200, maxChars * 7.4 + 24));
  });

  return (
    <View style={[styles.wrap, { borderColor, backgroundColor: surfaceBg }]}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
      >
        <View>
          {/* Header Row */}
          <View style={[styles.row, { backgroundColor: headerBg, borderBottomColor: borderColor }]}>
            {table.headers.map((header, colIdx) => (
              <View
                key={`th-${colIdx}`}
                style={[
                  styles.cell,
                  {
                    width: colWidths[colIdx],
                    borderRightColor: borderColor,
                    borderRightWidth: colIdx < table.headers.length - 1 ? StyleSheet.hairlineWidth : 0,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.headerText,
                    {
                      color: colors.text,
                      textAlign: alignStyle(table.alignments[colIdx] ?? 'left'),
                    },
                  ]}
                >
                  {renderCellContent(header, colors.text, colors.primary, codeBg, openUrl)}
                </Text>
              </View>
            ))}
          </View>

          {/* Body Rows */}
          {table.rows.map((row, rowIdx) => {
            const isLast = rowIdx === table.rows.length - 1;
            return (
              <View
                key={`tr-${rowIdx}`}
                style={[
                  styles.row,
                  {
                    backgroundColor: rowIdx % 2 === 1 ? stripeBg : 'transparent',
                    borderBottomColor: borderColor,
                    borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                {table.headers.map((_, colIdx) => (
                  <View
                    key={`td-${rowIdx}-${colIdx}`}
                    style={[
                      styles.cell,
                      {
                        width: colWidths[colIdx],
                        borderRightColor: borderColor,
                        borderRightWidth: colIdx < table.headers.length - 1 ? StyleSheet.hairlineWidth : 0,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.cellText,
                        {
                          color: colors.text,
                          textAlign: alignStyle(table.alignments[colIdx] ?? 'left'),
                        },
                      ]}
                    >
                      {renderCellContent(row[colIdx] ?? '', colors.text, colors.primary, codeBg, openUrl)}
                    </Text>
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cell: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.sm,
    justifyContent: 'center',
  },
  headerText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
    lineHeight: 18,
  },
  cellText: {
    fontSize: FontSize.sm - 1,
    lineHeight: 19,
  },
});
