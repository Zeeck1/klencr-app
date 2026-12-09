import type { WebSearchResult } from '../services/serper.js';

function clip(text: string, max = 320): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

/** Plain-text block injected into AI system prompts. */
export function formatSearchForAi(result: WebSearchResult): string {
  const lines: string[] = [`Query: ${result.query}`, ''];

  if (result.answerBox) {
    const box = result.answerBox;
    lines.push('Featured answer:');
    if (box.title) lines.push(`- ${box.title}`);
    if (box.answer) lines.push(`  ${clip(box.answer)}`);
    else if (box.snippet) lines.push(`  ${clip(box.snippet)}`);
    if (box.link) lines.push(`  ${box.link}`);
    lines.push('');
  }

  if (result.knowledgeGraph) {
    const kg = result.knowledgeGraph;
    lines.push('Knowledge panel:');
    if (kg.title) lines.push(`- ${kg.title}`);
    if (kg.description) lines.push(`  ${clip(kg.description)}`);
    const link = kg.descriptionLink ?? kg.website;
    if (link) lines.push(`  ${link}`);
    lines.push('');
  }

  const organic = result.organic.slice(0, 12);
  if (organic.length > 0) {
    lines.push('Web results:');
    organic.forEach((item, index) => {
      const title = item.title?.trim() || `Result ${index + 1}`;
      const snippet = item.snippet?.trim();
      const link = item.link?.trim();
      lines.push(`${index + 1}. ${title}`);
      if (snippet) lines.push(`   ${clip(snippet, 260)}`);
      if (link) lines.push(`   ${link}`);
    });
  } else {
    lines.push('No organic web results returned.');
  }

  return lines.join('\n').trim();
}
