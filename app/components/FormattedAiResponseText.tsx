import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  Linking,
  Alert,
  type TextProps,
  type TextStyle,
  Platform,
  StyleSheet,
  useWindowDimensions,
  type StyleProp,
} from 'react-native';
import { sanitizeAiResponseText } from '../lib/sanitizeAiResponseText';
import {
  chatMessageTextStyle,
  directChatMessageLineHeight,
  multilingualBodyTextStyle,
} from '../lib/multilingualText';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { useTheme } from '../contexts/ThemeContext';

const CODE_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

/**
 * Split legacy `**bold**` / `*bold*` markers into segments (sanitizer usually removes these first).
 */
export function splitBoldByAsterisks(source: string): { text: string; bold: boolean }[] {
  if (!source) return [{ text: '', bold: false }];
  const segments: { text: string; bold: boolean }[] = [];
  const re = /\*\*([\s\S]+?)\*\*|\*([^*\n]+?)\*/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m.index > lastIndex) {
      segments.push({ text: source.slice(lastIndex, m.index), bold: false });
    }
    segments.push({ text: m[1] ?? m[2] ?? '', bold: true });
    lastIndex = re.lastIndex;
  }
  if (lastIndex < source.length) {
    segments.push({ text: source.slice(lastIndex), bold: false });
  }
  return segments.length ? segments : [{ text: source, bold: false }];
}

/** Inline markdown tokens: links `[label](url)`, inline code `` `code` ``, bold `**text**`, bare `https://` URLs. */
const INLINE_RICH_RE =
  /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|`([^`\n]+)`|\*\*([\s\S]+?)\*\*|(https?:\/\/[^\s<>\[\]()]+[^\s<>\[\]().,;:!?'"])/g;

function renderInlineRichSegments(
  text: string,
  keyPrefix: string,
  opts: {
    bodyStyle?: TextStyle;
    boldStyle?: TextStyle | TextStyle[];
    linkColor: string;
    codeBg: string;
    onOpenUrl: (url: string) => void;
  },
): React.ReactNode[] {
  if (!text) return [];
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_RICH_RE.lastIndex = 0;

  while ((match = INLINE_RICH_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    if (match[1] && match[2]) {
      const label = match[1];
      const url = match[2];
      nodes.push(
        <Text
          key={`${keyPrefix}-lnk-${match.index}`}
          onPress={(e) => {
            e?.stopPropagation?.();
            opts.onOpenUrl(url);
          }}
          style={[
            opts.bodyStyle,
            { color: opts.linkColor, fontWeight: '600', textDecorationLine: 'underline' },
          ]}
        >
          {label}
        </Text>,
      );
    } else if (match[3]) {
      nodes.push(
        <Text
          key={`${keyPrefix}-cd-${match.index}`}
          style={[
            opts.bodyStyle,
            {
              fontFamily: CODE_FONT,
              fontSize: typeof opts.bodyStyle?.fontSize === 'number'
                ? Math.max(11, opts.bodyStyle.fontSize - 1)
                : FontSize.xs + 1,
              backgroundColor: opts.codeBg,
            },
          ]}
        >
          {` ${match[3]} `}
        </Text>,
      );
    } else if (match[4]) {
      nodes.push(
        <Text
          key={`${keyPrefix}-b-${match.index}`}
          style={[opts.bodyStyle, { fontWeight: '700' }, opts.boldStyle]}
        >
          {match[4]}
        </Text>,
      );
    } else if (match[5]) {
      const url = match[5];
      nodes.push(
        <Text
          key={`${keyPrefix}-url-${match.index}`}
          onPress={(e) => {
            e?.stopPropagation?.();
            opts.onOpenUrl(url);
          }}
          style={[
            opts.bodyStyle,
            { color: opts.linkColor, fontWeight: '600', textDecorationLine: 'underline' },
          ]}
        >
          {url}
        </Text>,
      );
    }

    lastIndex = INLINE_RICH_RE.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [text];
}

/** Markdown-style ATX heading at line start only: `#` … `######` plus spaces, then title (hashes not shown). */
const LINE_HEADER_RE = /^(#{1,6})\s+(.+)$/;
const BULLET_LINE_RE = /^(\s*)(?:•|-|\*)\s+(.+)$/;
const NUMBERED_LINE_RE = /^(\s*)(\d+)[.)]\s+(.+)$/;
const CALLOUT_OPEN_RE =
  /^\s*(?:>\s*)?\[!(NOTE|TIP|PROTIP|PRO-TIP|SUCCESS|WARNING|WARN|ALERT|IMPORTANT|HIGHLIGHT|TAKEAWAY|SUMMARY|KEY|CAUTION|DANGER|ERROR|INFO)\]:?\s*(.*)$/i;
const BLOCKQUOTE_LINE_RE = /^\s*>\s?(.*)$/;
const HR_LINE_RE = /^\s*(?:-{3,}|_{3,}|={3,})\s*$/;

type ContentBlock =
  | { kind: 'header'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bulletList'; items: { indent: number; text: string }[] }
  | { kind: 'numberedList'; items: { indent: number; marker: string; text: string }[] }
  | { kind: 'callout'; tag: string; title?: string; text: string }
  | { kind: 'blockquote'; text: string }
  | { kind: 'divider' };

function parseContentBlocks(lines: string[]): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join('\n').trim();
    paragraphLines = [];
    if (joined) blocks.push({ kind: 'paragraph', text: joined });
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].replace(/\r$/, '');

    if (!line.trim()) {
      flushParagraph();
      i += 1;
      continue;
    }

    if (HR_LINE_RE.test(line)) {
      flushParagraph();
      blocks.push({ kind: 'divider' });
      i += 1;
      continue;
    }

    const header = line.match(LINE_HEADER_RE);
    if (header) {
      flushParagraph();
      blocks.push({ kind: 'header', level: header[1].length, text: header[2] });
      i += 1;
      continue;
    }

    const calloutMatch = line.match(CALLOUT_OPEN_RE);
    if (calloutMatch) {
      flushParagraph();
      const tag = calloutMatch[1].toUpperCase();
      const inlineRest = calloutMatch[2]?.trim() || '';
      const qLines: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j].replace(/\r$/, '');
        const nextMatch = nextLine.match(BLOCKQUOTE_LINE_RE);
        if (nextMatch) {
          qLines.push(nextMatch[1]);
          j += 1;
          continue;
        }
        if (qLines.length === 0 && !inlineRest && nextLine.trim() && !nextLine.match(CALLOUT_OPEN_RE)) {
          qLines.push(nextLine.trim());
          j += 1;
          continue;
        }
        break;
      }
      const qText = qLines.join('\n').trim();
      const bodyText = qText || inlineRest;
      if (bodyText) {
        blocks.push({
          kind: 'callout',
          tag,
          title: qText && inlineRest ? inlineRest : undefined,
          text: bodyText,
        });
        i = j;
        continue;
      }
    }

    const quoteMatch = line.match(BLOCKQUOTE_LINE_RE);
    if (quoteMatch) {
      flushParagraph();
      const qLines: string[] = [quoteMatch[1]];
      let j = i + 1;
      while (j < lines.length) {
        const nextMatch = lines[j].replace(/\r$/, '').match(BLOCKQUOTE_LINE_RE);
        if (!nextMatch) break;
        qLines.push(nextMatch[1]);
        j += 1;
      }
      const qText = qLines.join('\n').trim();
      if (qText) blocks.push({ kind: 'blockquote', text: qText });
      i = j;
      continue;
    }

    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      flushParagraph();
      const items: { indent: number; text: string }[] = [];
      let j = i;
      while (j < lines.length) {
        const m = lines[j].replace(/\r$/, '').match(BULLET_LINE_RE);
        if (!m) break;
        items.push({ indent: Math.min(2, Math.floor(m[1].length / 2)), text: m[2].trim() });
        j += 1;
      }
      blocks.push({ kind: 'bulletList', items });
      i = j;
      continue;
    }

    const numMatch = line.match(NUMBERED_LINE_RE);
    if (numMatch) {
      flushParagraph();
      const items: { indent: number; marker: string; text: string }[] = [];
      let j = i;
      while (j < lines.length) {
        const m = lines[j].replace(/\r$/, '').match(NUMBERED_LINE_RE);
        if (!m) break;
        items.push({
          indent: Math.min(2, Math.floor(m[1].length / 2)),
          marker: `${m[2]}.`,
          text: m[3].trim(),
        });
        j += 1;
      }
      blocks.push({ kind: 'numberedList', items });
      i = j;
      continue;
    }

    paragraphLines.push(line);
    i += 1;
  }

  flushParagraph();
  return blocks.length > 0 ? blocks : [{ kind: 'paragraph', text: '' }];
}

function flattenTextStyle(style?: StyleProp<TextStyle>): TextStyle {
  return (StyleSheet.flatten(style) as TextStyle | undefined) ?? {};
}

function headerStyle(level: number, body: TextStyle, isDark: boolean): TextStyle {
  const bodySize = typeof body.fontSize === 'number' ? body.fontSize : FontSize.md;
  const bodyColor = body.color;
  const sizes = [
    bodySize,
    bodySize + 8,
    bodySize + 5,
    bodySize + 3,
    bodySize + 2,
    bodySize + 1,
    bodySize,
  ];
  const fontSize = sizes[Math.min(level, 6)] ?? bodySize + 3;

  return {
    ...multilingualBodyTextStyle,
    fontSize,
    lineHeight: directChatMessageLineHeight(fontSize),
    fontWeight: level <= 2 ? '800' : '700',
    letterSpacing: 0,
    color: bodyColor ?? (isDark ? '#FFFFFF' : '#1C1C1E'),
    marginTop: level === 1 ? Spacing.md : Spacing.sm + 2,
    marginBottom: Spacing.xs + 2,
    paddingTop: 1,
    paddingBottom: 2,
  };
}

export type FormattedAiResponseTextProps = Omit<TextProps, 'children'> & {
  children: string;
  boldStyle?: TextStyle | TextStyle[] | undefined;
};

export function FormattedAiResponseText({
  children,
  style,
  boldStyle,
  ...textProps
}: FormattedAiResponseTextProps) {
  const { colors, isDark: themeIsDark } = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const displayText = useMemo(() => sanitizeAiResponseText(children), [children]);
  const lines = useMemo(() => displayText.split('\n'), [displayText]);
  const blocks = useMemo(() => parseContentBlocks(lines), [lines]);
  const resolvedBodyStyle = useMemo(() => chatMessageTextStyle(style), [style]);
  const flatStyle = flattenTextStyle(resolvedBodyStyle);
  const bodyFontSize =
    typeof flatStyle.fontSize === 'number' && flatStyle.fontSize > 0
      ? flatStyle.fontSize
      : FontSize.md;
  const bodyLineHeight =
    typeof flatStyle.lineHeight === 'number' && flatStyle.lineHeight > 0
      ? flatStyle.lineHeight
      : directChatMessageLineHeight(bodyFontSize);
  const bodyPaddingTop =
    typeof flatStyle.paddingTop === 'number' ? flatStyle.paddingTop : 0;
  const effectiveFontScale = Math.max(0.85, Math.min(fontScale || 1, 1.45));
  const isCompactWidth = windowWidth < 375;
  const bulletLineSlotHeight = Math.round(bodyLineHeight * effectiveFontScale);
  const bulletDotSize = Math.max(5, Math.min(8, Math.round(bodyFontSize * 0.4 * effectiveFontScale)));
  const listRowGap = isCompactWidth ? 7 : 9;
  const listIndentStep = isCompactWidth ? 10 : 14;
  const listNumberMinWidth = Math.max(
    18,
    Math.round(bodyFontSize * 1.45 * effectiveFontScale),
  );
  const isDark =
    themeIsDark ||
    flatStyle.color === '#FFFFFF' ||
    flatStyle.color === '#fff' ||
    (typeof flatStyle.color === 'string' && flatStyle.color.startsWith('rgba(255,255,255'));
  const androidBreak =
    Platform.OS === 'android' ? ({ textBreakStrategy: 'highQuality' as const } satisfies TextProps) : {};

  const openUrl = useCallback((url: string) => {
    void Linking.openURL(url).catch(() => {
      Alert.alert('Cannot open link', 'This link could not be opened on your device.');
    });
  }, []);

  const inlineOpts = useMemo(
    () => ({
      bodyStyle: resolvedBodyStyle,
      boldStyle,
      linkColor: colors.primary,
      codeBg: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)',
      onOpenUrl: openUrl,
    }),
    [boldStyle, colors.primary, isDark, openUrl, resolvedBodyStyle],
  );

  const { numberOfLines, onTextLayout, ...restTextProps } = textProps;

  if (numberOfLines != null) {
    return (
      <Text
        style={[{ alignSelf: 'stretch' }, resolvedBodyStyle]}
        {...androidBreak}
        {...restTextProps}
        numberOfLines={numberOfLines}
        onTextLayout={onTextLayout}
      >
        {lines.map((rawLine, lineIndex) => {
          const line = rawLine.replace(/\r$/, '');
          const header = line.match(LINE_HEADER_RE);
          const prefix = lineIndex > 0 ? '\n' : null;

          if (header) {
            const inner = header[2];
            return (
              <React.Fragment key={`ln-${lineIndex}`}>
                {prefix}
                <Text style={[resolvedBodyStyle, { fontWeight: '800' }]}>
                  {renderInlineRichSegments(inner, `ln-${lineIndex}-h`, inlineOpts)}
                </Text>
              </React.Fragment>
            );
          }

          const calloutLn = line.match(CALLOUT_OPEN_RE);
          if (calloutLn) {
            const tagLabel = calloutLn[1].charAt(0).toUpperCase() + calloutLn[1].slice(1).toLowerCase();
            const rest = calloutLn[2]?.trim();
            return (
              <React.Fragment key={`ln-${lineIndex}`}>
                {prefix}
                <Text style={[resolvedBodyStyle, { fontWeight: '700', color: colors.primary }]}>
                  {rest ? `${tagLabel}: ${rest}` : `${tagLabel}:`}
                </Text>
              </React.Fragment>
            );
          }

          const bulletLn = line.match(BULLET_LINE_RE);
          const cleanLine = bulletLn
            ? `• ${bulletLn[2].trim()}`
            : line.replace(/^\s*>\s?/, '');

          return (
            <React.Fragment key={`ln-${lineIndex}`}>
              {prefix}
              {renderInlineRichSegments(cleanLine, `ln-${lineIndex}-p`, inlineOpts)}
            </React.Fragment>
          );
        })}
      </Text>
    );
  }

  return (
    <View style={styles.root}>
      {blocks.map((block, index) => {
        if (block.kind === 'divider') {
          return (
            <View
              key={`hr-${index}`}
              style={[
                styles.divider,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.1)' },
              ]}
            />
          );
        }

        if (block.kind === 'header') {
          const hs = headerStyle(block.level, flatStyle, isDark);
          return (
            <View key={`h-${index}`} style={styles.headerBlock}>
              <Text style={hs} {...androidBreak} {...restTextProps}>
                {renderInlineRichSegments(block.text, `h-${index}`, {
                  ...inlineOpts,
                  bodyStyle: hs,
                })}
              </Text>
              {block.level <= 2 ? (
                <View
                  style={[
                    styles.headerRule,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)',
                    },
                  ]}
                />
              ) : null}
            </View>
          );
        }

        if (block.kind === 'callout') {
          const accent =
            block.tag === 'TIP' || block.tag === 'SUCCESS' || block.tag === 'PROTIP' || block.tag === 'PRO-TIP'
              ? '#10B981'
              : block.tag === 'WARNING' || block.tag === 'WARN' || block.tag === 'ALERT'
                ? '#F59E0B'
                : block.tag === 'CAUTION' || block.tag === 'DANGER' || block.tag === 'ERROR'
                  ? '#EF4444'
                  : colors.primary;
          const label =
            block.title ||
            block.tag.charAt(0).toUpperCase() + block.tag.slice(1).toLowerCase();
          return (
            <View
              key={`co-${index}`}
              style={[
                styles.blockquote,
                {
                  borderLeftColor: accent,
                  backgroundColor: accent + (isDark ? '1C' : '12'),
                },
              ]}
            >
              <Text style={[styles.calloutTag, { color: accent }]}>{label}</Text>
              <Text style={resolvedBodyStyle} {...androidBreak} {...restTextProps}>
                {renderInlineRichSegments(block.text, `co-${index}`, inlineOpts)}
              </Text>
            </View>
          );
        }

        if (block.kind === 'blockquote') {
          return (
            <View
              key={`bq-${index}`}
              style={[
                styles.blockquote,
                {
                  borderLeftColor: colors.primary,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(108,92,231,0.05)',
                },
              ]}
            >
              <Text style={[resolvedBodyStyle, styles.blockquoteText]} {...androidBreak} {...restTextProps}>
                {renderInlineRichSegments(block.text, `bq-${index}`, inlineOpts)}
              </Text>
            </View>
          );
        }

        if (block.kind === 'bulletList') {
          return (
            <View key={`ul-${index}`} style={styles.listWrap}>
              {block.items.map((item, itemIdx) => (
                <View
                  key={`li-${index}-${itemIdx}`}
                  style={[
                    styles.listRow,
                    { gap: listRowGap },
                    item.indent > 0 && { paddingLeft: item.indent * listIndentStep },
                  ]}
                >
                  <View
                    style={[
                      styles.bulletSlot,
                      {
                        height: bulletLineSlotHeight,
                        marginTop: bodyPaddingTop,
                      },
                    ]}
                  >
                    <View
                      style={{
                        width: bulletDotSize,
                        height: bulletDotSize,
                        borderRadius: bulletDotSize / 2,
                        backgroundColor: colors.primary,
                      }}
                    />
                  </View>
                  <Text
                    style={[resolvedBodyStyle, styles.listItemText]}
                    {...androidBreak}
                    {...restTextProps}
                  >
                    {renderInlineRichSegments(item.text, `ul-${index}-${itemIdx}`, inlineOpts)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }

        if (block.kind === 'numberedList') {
          return (
            <View key={`ol-${index}`} style={styles.listWrap}>
              {block.items.map((item, itemIdx) => (
                <View
                  key={`oli-${index}-${itemIdx}`}
                  style={[
                    styles.listRow,
                    { gap: listRowGap },
                    item.indent > 0 && { paddingLeft: item.indent * listIndentStep },
                  ]}
                >
                  <Text
                    style={[
                      styles.listNumber,
                      {
                        color: colors.primary,
                        fontSize: bodyFontSize,
                        lineHeight: bodyLineHeight,
                        paddingTop: bodyPaddingTop,
                        minWidth: listNumberMinWidth,
                      },
                    ]}
                  >
                    {item.marker}
                  </Text>
                  <Text
                    style={[resolvedBodyStyle, styles.listItemText]}
                    {...androidBreak}
                    {...restTextProps}
                  >
                    {renderInlineRichSegments(item.text, `ol-${index}-${itemIdx}`, inlineOpts)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }

        if (!block.text) return null;

        return (
          <Text
            key={`p-${index}`}
            style={[resolvedBodyStyle, styles.paragraph, index === 0 ? styles.firstParagraph : null]}
            {...androidBreak}
            {...restTextProps}
            onTextLayout={index === blocks.length - 1 ? onTextLayout : undefined}
          >
            {renderInlineRichSegments(block.text, `p-${index}`, inlineOpts)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: 'stretch',
    overflow: 'visible',
  },
  headerBlock: {
    alignSelf: 'stretch',
  },
  headerRule: {
    height: StyleSheet.hairlineWidth,
    marginBottom: Spacing.xs,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.sm + 2,
    alignSelf: 'stretch',
  },
  paragraph: {
    alignSelf: 'stretch',
    marginTop: Spacing.xs + 2,
  },
  firstParagraph: {
    marginTop: 0,
  },
  blockquote: {
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.xs + 2,
    marginBottom: Spacing.xs,
  },
  blockquoteText: {
    fontStyle: 'italic',
  },
  calloutTag: {
    fontSize: FontSize.xs + 1,
    fontWeight: '800',
    marginBottom: 3,
  },
  listWrap: {
    marginTop: Spacing.xs + 2,
    marginBottom: Spacing.xs,
    gap: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bulletSlot: {
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  listNumber: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  listItemText: {
    flex: 1,
    minWidth: 0,
  },
});
