import React, { useMemo } from 'react';
import { View, StyleSheet, type TextProps, type TextStyle } from 'react-native';
import { FormattedAiResponseText } from './FormattedAiResponseText';
import { AiLinkCard } from './AiLinkCard';
import { AiLinkCarousel } from './AiLinkCarousel';
import { AiCodeBlock } from './AiCodeBlock';
import { AiImageCard } from './AiImageCard';
import { AiVideoCard } from './AiVideoCard';
import { AiTableBlock } from './AiTableBlock';
import { AiProductCards } from './AiProductCard';
import { AiActionButtons } from './AiActionButtons';
import { AiChartCard } from './AiChartCard';
import { AiMapCard } from './AiMapCard';
import {
  AiCalloutCard,
  AiChecklistCard,
  AiExpandableBlock,
  AiStatsGrid,
} from './AiRichBlocks';
import { coalesceAiResponseBlocks } from '../lib/coalesceAiResponseBlocks';
import { parseAiResponseBlocks, type AiActionButtonItem } from '../lib/parseAiResponseBlocks';
import { classifyAiServiceError, isAiServiceErrorContent } from '../lib/aiAnswerErrors';
import { useTheme } from '../contexts/ThemeContext';
import type { ThemeColors } from '../constants/theme';

type AiResponseContentProps = {
  text: string;
  isDark?: boolean;
  colors?: ThemeColors;
  textStyle?: TextStyle | TextStyle[];
  textProps?: Omit<TextProps, 'children' | 'style'>;
  /** When true, omit embedded video cards and video URLs. Defaults to false so rich video previews work. */
  excludeVideos?: boolean;
  /** Optional handler when an interactive AI button is tapped. */
  onActionPress?: (item: AiActionButtonItem) => void;
};

export function AiResponseContent({
  text,
  isDark,
  colors,
  textStyle,
  textProps,
  excludeVideos = false,
  onActionPress,
}: AiResponseContentProps) {
  const theme = useTheme();
  const resolvedDark = isDark ?? theme.isDark;
  const resolvedColors = colors ?? theme.colors;
  const blocks = useMemo(() => {
    if (isAiServiceErrorContent(text)) {
      return [{ type: 'text' as const, text: classifyAiServiceError(text) }];
    }
    return coalesceAiResponseBlocks(parseAiResponseBlocks(text, { excludeVideos }));
  }, [text, excludeVideos]);

  return (
    <View style={styles.root}>
      {blocks.map((block, index) => {
        if (block.type === 'text') {
          if (!block.text) return null;
          return (
            <FormattedAiResponseText key={`t-${index}`} style={textStyle} {...textProps}>
              {block.text}
            </FormattedAiResponseText>
          );
        }

        if (block.type === 'table') {
          return (
            <AiTableBlock
              key={`tbl-${index}`}
              table={block.table}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'products') {
          return (
            <AiProductCards
              key={`prd-${index}`}
              items={block.items}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'buttons') {
          return (
            <AiActionButtons
              key={`btn-${index}`}
              items={block.items}
              isDark={resolvedDark}
              colors={resolvedColors}
              onActionPress={onActionPress}
            />
          );
        }

        if (block.type === 'chart') {
          return (
            <AiChartCard
              key={`cht-${index}`}
              chart={block.chart}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'map') {
          return (
            <AiMapCard
              key={`map-${index}`}
              map={block.map}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'expandable') {
          return (
            <AiExpandableBlock
              key={`exp-${index}`}
              items={block.items}
              isDark={resolvedDark}
              colors={resolvedColors}
              renderContent={(nested) => (
                <AiResponseContent
                  text={nested}
                  isDark={resolvedDark}
                  colors={resolvedColors}
                  textStyle={textStyle}
                  excludeVideos={excludeVideos}
                  onActionPress={onActionPress}
                />
              )}
            />
          );
        }

        if (block.type === 'callout') {
          return (
            <AiCalloutCard
              key={`clt-${index}`}
              callout={block.callout}
              isDark={resolvedDark}
              colors={resolvedColors}
              renderContent={(nested) => (
                <AiResponseContent
                  text={nested}
                  isDark={resolvedDark}
                  colors={resolvedColors}
                  textStyle={textStyle}
                  excludeVideos={excludeVideos}
                  onActionPress={onActionPress}
                />
              )}
            />
          );
        }

        if (block.type === 'stats') {
          return (
            <AiStatsGrid
              key={`sts-${index}`}
              items={block.items}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'checklist') {
          return (
            <AiChecklistCard
              key={`chk-${index}`}
              items={block.items}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'linkGroup') {
          return (
            <AiLinkCarousel
              key={`lg-${index}`}
              links={block.links}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'code') {
          return (
            <AiCodeBlock
              key={`c-${index}-${block.language ?? 'plain'}`}
              code={block.code}
              language={block.language}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'image') {
          return (
            <AiImageCard
              key={`i-${index}-${block.url}`}
              url={block.url}
              alt={block.alt}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        if (block.type === 'video') {
          if (excludeVideos) return null;
          return (
            <AiVideoCard
              key={`v-${index}-${block.url}`}
              url={block.url}
              label={block.label}
              isDark={resolvedDark}
              colors={resolvedColors}
            />
          );
        }

        return (
          <AiLinkCard
            key={`l-${index}-${block.url}`}
            url={block.url}
            label={block.label}
            isDark={resolvedDark}
            colors={resolvedColors}
          />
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
});
