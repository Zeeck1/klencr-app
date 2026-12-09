import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, Spacing } from '../constants/theme';
import { textExceedsLineLimit, textLikelyOverflows } from '../lib/textOverflow';
import { aiResponseHasRichMedia } from '../lib/parseAiResponseBlocks';
import { sanitizeAiResponseText } from '../lib/sanitizeAiResponseText';
import { AiResponseContent } from './AiResponseContent';
import { AiResponseCopyWrap } from './AiResponseCopyWrap';
import { ExpandableTextSection } from './ExpandableTextSection';

export type ExpandableAiResponseTextProps = {
  /** Plain answer body (already decoded/normalized). */
  text: string;
  collapsedLines?: number;
  defaultExpanded?: boolean;
  /** Optional controlled expand state (keeps parent ScrollView & text strictly in sync). */
  expanded?: boolean;
  expandedStyle?: StyleProp<TextStyle>;
  collapsedStyle?: StyleProp<TextStyle>;
  linkStyle?: StyleProp<TextStyle>;
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  captureTouches?: boolean;
  onToggle?: (expanded: boolean) => void;
  /** Reset expand state when this key changes (e.g. answer id). */
  resetKey?: string;
  pressTarget?: 'text' | 'all' | 'link';
  /** Smart Feed: omit video cards and video URLs from AI replies. */
  excludeVideos?: boolean;
};

export function ExpandableAiResponseText({
  text,
  collapsedLines = 2,
  defaultExpanded = false,
  expanded: controlledExpanded,
  expandedStyle,
  collapsedStyle,
  linkStyle,
  blockSiblingPressRef,
  captureTouches = false,
  onToggle,
  resetKey,
  pressTarget = 'text',
  excludeVideos = false,
}: ExpandableAiResponseTextProps) {
  const { colors } = useTheme();
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const isControlled = controlledExpanded !== undefined;
  const expanded = isControlled ? controlledExpanded : internalExpanded;
  const [hasOverflow, setHasOverflow] = useState(false);
  const displayText = useMemo(() => sanitizeAiResponseText(text), [text]);
  const hasRichBlocks = useMemo(() => aiResponseHasRichMedia(text), [text]);
  const overflowsHeuristically = useMemo(
    () => hasRichBlocks || textLikelyOverflows(displayText, collapsedLines),
    [hasRichBlocks, displayText, collapsedLines],
  );

  useEffect(() => {
    if (!isControlled) setInternalExpanded(defaultExpanded);
    setHasOverflow(false);
  }, [resetKey, defaultExpanded, isControlled]);

  useEffect(() => {
    if (expanded) return;
    if (overflowsHeuristically) {
      setHasOverflow(true);
    }
  }, [expanded, overflowsHeuristically]);

  const bodyExpandedStyle = useMemo(
    () =>
      expandedStyle ?? {
        fontSize: FontSize.md,
        color: colors.text,
        marginTop: Spacing.sm,
        lineHeight: 30,
        letterSpacing: 0 as const,
        fontWeight: '400' as const,
      },
    [expandedStyle, colors.text],
  );

  const bodyCollapsedStyle = useMemo(
    () =>
      collapsedStyle ?? {
        fontSize: FontSize.sm,
        color: colors.textSecondary,
        marginTop: Spacing.xs,
        lineHeight: 24,
        letterSpacing: 0 as const,
        fontWeight: '400' as const,
      },
    [collapsedStyle, colors.textSecondary],
  );

  const toggleExpanded = useCallback(() => {
    const next = !expanded;
    if (!isControlled) {
      setInternalExpanded(next);
    }
    onToggle?.(next);
  }, [expanded, isControlled, onToggle]);

  const resolvedLinkStyle = useMemo(
    () =>
      linkStyle ?? {
        fontSize: FontSize.xs,
        fontWeight: '700' as const,
        color: colors.primary,
        marginTop: Spacing.xs,
      },
    [linkStyle, colors.primary],
  );

  if (!displayText.trim()) {
    return null;
  }

  return (
    <AiResponseCopyWrap plainText={displayText}>
      <ExpandableTextSection
        expandable={hasOverflow || overflowsHeuristically || expanded}
        expanded={expanded}
        onToggle={toggleExpanded}
        blockSiblingPressRef={blockSiblingPressRef}
        captureTouches={captureTouches}
        pressTarget={pressTarget}
        linkStyle={resolvedLinkStyle}
      >
        <AiResponseContent
          text={displayText}
          excludeVideos={excludeVideos}
          textStyle={expanded ? bodyExpandedStyle : bodyCollapsedStyle}
          textProps={{
            numberOfLines: expanded ? undefined : collapsedLines,
            onTextLayout: (e) => {
              if (expanded) return;
              if (textExceedsLineLimit(e, displayText, collapsedLines)) {
                setHasOverflow(true);
              }
            },
          }}
        />
      </ExpandableTextSection>
    </AiResponseCopyWrap>
  );
}
