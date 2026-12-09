/**
 * Strip asterisk markdown from AI prose so replies never show literal * markers,
 * while preserving fenced code blocks and structured JSON blocks verbatim.
 */
export function sanitizeAiResponseText(text: string): string {
  if (!text) return text;
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```') && part.endsWith('```')) return part;
      let s = part;
      s = s.replace(/^(\s*)\*\s+/gm, '$1• ');
      s = s.replace(/\*\*([\s\S]+?)\*\*/g, '$1');
      s = s.replace(/\*([^*\n]+?)\*/g, '$1');
      s = s.replace(/\*/g, '');
      return s;
    })
    .join('');
}
