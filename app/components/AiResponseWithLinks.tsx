import React from 'react';
import { AiResponseContent } from './AiResponseContent';
import type { ThemeColors } from '../constants/theme';
import type { TextProps, TextStyle } from 'react-native';

type AiResponseWithLinksProps = {
  text: string;
  isDark: boolean;
  colors: ThemeColors;
  textStyle?: TextStyle | TextStyle[];
  textProps?: Omit<TextProps, 'children' | 'style'>;
};

/** Renders AI reply prose, fenced code blocks, and link preview cards. */
export function AiResponseWithLinks(props: AiResponseWithLinksProps) {
  return <AiResponseContent {...props} />;
}
