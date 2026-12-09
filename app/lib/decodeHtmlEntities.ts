/**
 * Decodes common HTML entities when the API/DB returns escaped text (e.g. &quot; for ").
 * Order: numeric/named entities first, then &amp; so sequences like &amp;quot; become ".
 */
import { resolveAiAnswerDisplay } from './aiAnswerErrors';
import { sanitizeAiResponseText } from './sanitizeAiResponseText';

export function decodeHtmlEntities(text: string): string {
  if (!text) return text;
  let s = text;
  s = s.replace(/&#x([\da-fA-F]+);/g, (_, hex) => {
    const code = parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCodePoint(code) : _;
  });
  s = s.replace(/&#(\d+);/g, (_, dec) => {
    const code = parseInt(dec, 10);
    return Number.isFinite(code) && code >= 0 ? String.fromCodePoint(code) : _;
  });
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, '\u00a0')
      .replace(/&amp;/g, '&');
    if (s === before) break;
  }
  return s;
}

/**
 * Normalizes text spacing so posts render consistently across devices/fonts.
 * - converts non-breaking spaces to regular spaces
 * - trims each line
 * - collapses repeated spaces/tabs
 * - keeps single line breaks while removing excessive empty lines
 */
export function normalizeTextContent(text: string): string {
  if (!text) return text;
  const normalizedLines = text
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim());
  return normalizedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Decode, normalize spacing, and strip asterisk markdown from AI answers. */
export function prepareAiResponseText(text: string): string {
  const resolved = resolveAiAnswerDisplay(decodeHtmlEntities(text));
  if (resolved.isServiceError) return '';
  return sanitizeAiResponseText(normalizeTextContent(resolved.content));
}

export { resolveAiAnswerDisplay } from './aiAnswerErrors';
