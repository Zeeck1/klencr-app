import { Platform, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { FontSize } from '../constants/theme';

/** Extra line height for stacked diacritics (Myanmar, Arabic, Thai, Devanagari, etc.). */
export const MULTILINGUAL_LINE_HEIGHT_RATIO = 1.85;

/** Direct messages (ChatThread) — baseline line height at `FontSize.md`. */
export const DIRECT_CHAT_MESSAGE_LINE_HEIGHT = 28;

/** Minimum line-height ratio so stacked scripts are not clipped in chat bubbles. */
const CHAT_SCRIPT_SAFE_LINE_HEIGHT_RATIO = 1.68;

/** Matches Ask a Question `whiteboardInput` / recap body. */
export const COMPOSE_QUESTION_FONT_SIZE = FontSize.lg;

const DEFAULT_FONT_SIZE = 14;

export function multilingualLineHeight(fontSize: number, ratio = MULTILINGUAL_LINE_HEIGHT_RATIO): number {
  return Math.ceil(fontSize * ratio);
}

/** Base styles so body text renders complex scripts without vertical clipping. */
export const multilingualBodyTextStyle: TextStyle = {
  alignSelf: 'stretch',
  ...(Platform.OS === 'android'
    ? {
        includeFontPadding: true,
        textBreakStrategy: 'highQuality',
      }
    : {}),
  ...(Platform.OS === 'ios'
    ? {
        writingDirection: 'auto',
      }
    : {}),
};

function resolveFontSize(style: TextStyle): number {
  const fontSize = style.fontSize;
  if (typeof fontSize === 'number' && fontSize > 0) return fontSize;
  return DEFAULT_FONT_SIZE;
}

function withoutNegativeLetterSpacing(style: TextStyle): TextStyle {
  const { letterSpacing, ...rest } = style;
  if (typeof letterSpacing === 'number' && letterSpacing < 0) {
    return rest;
  }
  return style;
}

/** Merge caller styles with multilingual-safe defaults for question/body text. */
export function withMultilingualTextStyle(
  style?: StyleProp<TextStyle>,
  lineHeightRatio = MULTILINGUAL_LINE_HEIGHT_RATIO,
): TextStyle {
  const merged = StyleSheet.flatten([multilingualBodyTextStyle, style]) as TextStyle | undefined;
  if (!merged) return { ...multilingualBodyTextStyle };

  const normalized = withoutNegativeLetterSpacing(merged);
  const fontSize = resolveFontSize(normalized);
  const minLineHeight = multilingualLineHeight(fontSize, lineHeightRatio);
  const lineHeight =
    typeof normalized.lineHeight === 'number' && normalized.lineHeight >= minLineHeight
      ? normalized.lineHeight
      : minLineHeight;

  return {
    ...normalized,
    lineHeight,
  };
}

/** Vertical inset so glyphs are not clipped by `numberOfLines` or parent overflow. */
export function composeQuestionTextPadding(): Pick<TextStyle, 'paddingTop' | 'paddingBottom'> {
  return Platform.OS === 'android'
    ? { paddingTop: 5, paddingBottom: 8 }
    : { paddingTop: 3, paddingBottom: 5 };
}

/** Typography for question/caption text (compose screen + Smart Feed text cards). */
export function composeQuestionTextStyle(extra?: StyleProp<TextStyle>): TextStyle {
  const flat = extra != null ? (StyleSheet.flatten(extra) as TextStyle | undefined) : undefined;
  return withMultilingualTextStyle({
    alignSelf: 'stretch',
    width: '100%',
    fontSize: COMPOSE_QUESTION_FONT_SIZE,
    fontWeight: '500',
    ...composeQuestionTextPadding(),
    ...flat,
  });
}

/** Line height for chat-style message text, scaled from the direct-message baseline. */
export function directChatMessageLineHeight(fontSize: number = FontSize.md): number {
  return Math.max(
    Math.ceil(DIRECT_CHAT_MESSAGE_LINE_HEIGHT * (fontSize / FontSize.md)),
    Math.ceil(fontSize * CHAT_SCRIPT_SAFE_LINE_HEIGHT_RATIO),
  );
}

/** Small vertical inset so bubble `overflow: hidden` does not clip diacritics. */
function chatMessageTextPadding(): Pick<TextStyle, 'paddingTop' | 'paddingBottom'> {
  return Platform.OS === 'android'
    ? { paddingTop: 2, paddingBottom: 3 }
    : { paddingTop: 1, paddingBottom: 2 };
}

/**
 * Direct messages + AI Studio — chat bubble typography with script-safe metrics.
 */
export function directChatMessageTextStyle(extra?: StyleProp<TextStyle>): TextStyle {
  const flat = extra != null ? (StyleSheet.flatten(extra) as TextStyle | undefined) : undefined;
  const fontSize = typeof flat?.fontSize === 'number' ? flat.fontSize : FontSize.md;
  const lineHeight =
    typeof flat?.lineHeight === 'number' && flat.lineHeight >= directChatMessageLineHeight(fontSize)
      ? flat.lineHeight
      : directChatMessageLineHeight(fontSize);

  return {
    ...multilingualBodyTextStyle,
    ...chatMessageTextPadding(),
    ...flat,
    fontSize,
    fontWeight: flat?.fontWeight ?? '400',
    lineHeight,
    letterSpacing: 0,
  };
}

/** @alias directChatMessageTextStyle */
export function chatMessageTextStyle(extra?: StyleProp<TextStyle>): TextStyle {
  return directChatMessageTextStyle(extra);
}

/** Min height so `numberOfLines` does not clip stacked scripts (matches compose whiteboard). */
export function minHeightForCollapsedQuestionLines(
  lineCount: number,
  fontSize: number = COMPOSE_QUESTION_FONT_SIZE,
): number {
  const perLine = multilingualLineHeight(fontSize);
  const pad = composeQuestionTextPadding();
  const buffer = Platform.OS === 'android' ? 12 : 6;
  return Math.ceil(lineCount * perLine) + (pad.paddingTop ?? 0) + (pad.paddingBottom ?? 0) + buffer;
}
