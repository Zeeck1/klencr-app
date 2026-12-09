import type { NativeSyntheticEvent, TextLayoutEventData } from 'react-native';

/** Conservative for Latin; complex scripts (Myanmar, Arabic, Thai, etc.) wrap sooner. */
const FALLBACK_CHARS_PER_LINE = 32;

/** Heuristic when onTextLayout under-reports (nested formatted text). */
export function textLikelyOverflows(fullText: string, lineLimit: number): boolean {
  const trimmed = fullText.trim();
  if (!trimmed) return false;
  if (trimmed.split('\n').length > lineLimit) return true;
  return trimmed.length > lineLimit * FALLBACK_CHARS_PER_LINE;
}

/** True when rendered lines hit the limit but full text is longer (needs See more). */
export function textExceedsLineLimit(
  event: NativeSyntheticEvent<TextLayoutEventData>,
  fullText: string,
  lineLimit: number,
): boolean {
  if (textLikelyOverflows(fullText, lineLimit)) return true;
  const { lines } = event.nativeEvent;
  if (lines.length > lineLimit) return true;
  if (lines.length < lineLimit) return false;
  const rendered = lines.map((l) => l.text).join('');
  return rendered.length < fullText.trim().length;
}
