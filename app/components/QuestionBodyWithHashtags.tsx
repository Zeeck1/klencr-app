import React, { useCallback, useMemo } from 'react';
import {
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
  Platform,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import type { RootStackParamList } from '../navigation/types';
import { parseQuestionTextSegments } from '../lib/parseHashtags';
import {
  withMultilingualTextStyle,
  minHeightForCollapsedQuestionLines,
  COMPOSE_QUESTION_FONT_SIZE,
} from '../lib/multilingualText';

type Props = {
  text: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  maxFontSizeMultiplier?: number;
  onTextLayout?: (e: NativeSyntheticEvent<TextLayoutEventData>) => void;
  selectable?: boolean;
  /** Android-only; defaults to `highQuality` for complex scripts. */
  textBreakStrategy?: 'simple' | 'highQuality' | 'balanced';
  /** Skip reserved min-height for collapsed lines (e.g. tight video overlay captions). */
  disableCollapsedMinHeight?: boolean;
};

export function QuestionBodyWithHashtags({
  text,
  style,
  numberOfLines,
  maxFontSizeMultiplier,
  onTextLayout,
  selectable,
  textBreakStrategy,
  disableCollapsedMinHeight = false,
}: Props) {
  const { colors } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const segments = useMemo(() => parseQuestionTextSegments(text), [text]);
  const hasTags = useMemo(() => segments.some((s) => s.kind === 'tag'), [segments]);
  const resolvedStyle = useMemo(() => withMultilingualTextStyle(style), [style]);
  const tagLineStyle = useMemo(
    () =>
      ({
        color: colors.primary,
        fontWeight: '600',
        lineHeight: resolvedStyle.lineHeight,
        fontSize: resolvedStyle.fontSize,
      }) as TextStyle,
    [colors.primary, resolvedStyle.fontSize, resolvedStyle.lineHeight],
  );

  const collapsedWrapStyle = useMemo((): StyleProp<ViewStyle> => {
    if (disableCollapsedMinHeight) return undefined;
    if (numberOfLines == null || numberOfLines <= 0) return undefined;
    const fontSize =
      typeof resolvedStyle.fontSize === 'number' ? resolvedStyle.fontSize : COMPOSE_QUESTION_FONT_SIZE;
    return {
      alignSelf: 'stretch',
      width: '100%',
      overflow: 'visible',
      minHeight: minHeightForCollapsedQuestionLines(numberOfLines, fontSize),
    };
  }, [disableCollapsedMinHeight, numberOfLines, resolvedStyle.fontSize]);

  const onTagPress = useCallback(
    (tag: string) => {
      navigation.navigate('Search', {
        initialQuery: `#${tag}`,
        initialTab: 'posts',
      });
    },
    [navigation],
  );

  if (!text) {
    return null;
  }

  const androidText =
    Platform.OS === 'android'
      ? ({ textBreakStrategy: textBreakStrategy ?? 'highQuality' } as const)
      : {};

  const body = !hasTags ? (
    <Text
      style={resolvedStyle}
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      onTextLayout={onTextLayout}
      selectable={selectable}
      {...androidText}
    >
      {text}
    </Text>
  ) : (
    <Text
      style={resolvedStyle}
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      onTextLayout={onTextLayout}
      selectable={selectable}
      {...androidText}
    >
      {segments.map((seg, i) =>
        seg.kind === 'text' ? (
          seg.value
        ) : (
          <Text
            key={`${i}-${seg.tag}`}
            style={tagLineStyle}
            onPress={() => onTagPress(seg.tag)}
            accessibilityRole="link"
            accessibilityLabel={`Search posts tagged ${seg.tag}`}
          >
            {seg.display}
          </Text>
        ),
      )}
    </Text>
  );

  if (collapsedWrapStyle) {
    return <View style={collapsedWrapStyle}>{body}</View>;
  }

  return body;
}
