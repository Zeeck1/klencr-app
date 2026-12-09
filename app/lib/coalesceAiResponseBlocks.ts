import type {
  AiActionButtonItem,
  AiCalloutData,
  AiChartData,
  AiChecklistItem,
  AiExpandableSectionItem,
  AiMapData,
  AiProductItem,
  AiResponseBlock,
  AiStatItem,
  AiTableData,
} from './parseAiResponseBlocks';

export type AiResponseLinkItem = {
  url: string;
  label?: string;
};

export type AiResponseRenderBlock =
  | { type: 'text'; text: string }
  | { type: 'linkGroup'; links: AiResponseLinkItem[] }
  | { type: 'code'; code: string; language?: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'video'; url: string; label?: string }
  | { type: 'link'; url: string; label?: string }
  | { type: 'table'; table: AiTableData }
  | { type: 'products'; items: AiProductItem[] }
  | { type: 'buttons'; items: AiActionButtonItem[] }
  | { type: 'chart'; chart: AiChartData }
  | { type: 'expandable'; items: AiExpandableSectionItem[] }
  | { type: 'map'; map: AiMapData }
  | { type: 'callout'; callout: AiCalloutData }
  | { type: 'stats'; items: AiStatItem[] }
  | { type: 'checklist'; items: AiChecklistItem[] };

function trimTextBeforeLinkGroup(text: string): string {
  return text.replace(/\s*\(\s*$/, '').replace(/\s+$/, '');
}

function trimTextAfterLinkGroup(text: string): string {
  return text.replace(/^\s*\)\s*,?\s*/, '').replace(/^\s+/, '');
}

/** Text that only wraps inline link cards, e.g. " ), The New York Times ( ". */
function isLinkWrapperText(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^\s*\(\s*$/.test(t)) return true;
  if (/^\s*\)\s*,?\s*$/.test(t)) return true;
  if (/^\s*\)\s*,?\s+.+\(\s*$/s.test(t)) return true;
  if (/^\s*,\s*$/.test(t)) return true;
  if (/^\s*(?:,?\s*and\s+|or\s+)$/i.test(t)) return true;
  return false;
}

function toRenderBlock(block: AiResponseBlock): AiResponseRenderBlock | null {
  if (block.type === 'text') {
    if (!block.text.trim()) return null;
    return { type: 'text', text: block.text };
  }
  return block;
}

/** Merge consecutive links into a carousel group and tidy wrapper punctuation around them. */
export function coalesceAiResponseBlocks(blocks: AiResponseBlock[]): AiResponseRenderBlock[] {
  const result: AiResponseRenderBlock[] = [];
  let i = 0;

  while (i < blocks.length) {
    const block = blocks[i];

    if (block.type !== 'link') {
      const rendered = toRenderBlock(block);
      if (rendered) result.push(rendered);
      i += 1;
      continue;
    }

    const links: AiResponseLinkItem[] = [];

    if (result.length > 0 && result[result.length - 1].type === 'text') {
      const prev = result[result.length - 1] as Extract<AiResponseRenderBlock, { type: 'text' }>;
      prev.text = trimTextBeforeLinkGroup(prev.text);
      if (!prev.text.trim()) {
        result.pop();
      }
    }

    while (i < blocks.length) {
      if (blocks[i].type === 'link') {
        const linkBlock = blocks[i] as Extract<AiResponseBlock, { type: 'link' }>;
        links.push({ url: linkBlock.url, label: linkBlock.label });
        i += 1;

        if (i < blocks.length && blocks[i].type === 'text' && isLinkWrapperText((blocks[i] as Extract<AiResponseBlock, { type: 'text' }>).text)) {
          i += 1;
          continue;
        }
        continue;
      }
      break;
    }

    if (i < blocks.length && blocks[i].type === 'text') {
      const textBlock = blocks[i] as Extract<AiResponseBlock, { type: 'text' }>;
      const nextText = trimTextAfterLinkGroup(textBlock.text);
      if (nextText !== textBlock.text) {
        if (nextText.trim()) {
          blocks[i] = { type: 'text', text: nextText };
        } else {
          i += 1;
        }
      }
    }

    if (links.length === 1) {
      result.push({ type: 'link', url: links[0].url, label: links[0].label });
    } else if (links.length > 1) {
      result.push({ type: 'linkGroup', links });
    }
  }

  return result;
}
