import { classifyMediaUrl } from './classifyMediaUrl';

export type AiResponseSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; url: string; label?: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'video'; url: string; label?: string };

const MARKDOWN_IMAGE_RE = /!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/;
const MARKDOWN_LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/;
const PAREN_URL_RE = /\(((?:https?:\/\/)?(?:www\.)?[a-z0-9][-a-z0-9.]*\.[a-z]{2,}(?:\/[^\s)]*)?)\)/i;
const BARE_URL_RE = /https?:\/\/[^\s<>\[\]()]+[^\s<>\[\]().,;:!?'"]/i;

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[)\].,;:!?]+$/, '');
}

function isBlockedLinkHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
  } catch {
    return false;
  }
}

function segmentFromUrl(url: string, label?: string, excludeVideos = false): AiResponseSegment {
  if (isBlockedLinkHost(url)) {
    return { type: 'text', text: label?.trim() || '' };
  }
  const kind = classifyMediaUrl(url);
  if (kind === 'image') {
    return { type: 'image', url, alt: label };
  }
  if (kind === 'video') {
    if (excludeVideos) {
      if (label?.trim()) return { type: 'text', text: label.trim() };
      return { type: 'text', text: '' };
    }
    return { type: 'video', url, label };
  }
  return { type: 'link', url, label };
}

function normalizeHttpUrl(raw: string): string {
  const trimmed = trimTrailingPunctuation(raw.trim());
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function nextMatch(
  source: string,
  from: number,
  excludeVideos = false,
): { index: number; length: number; segment: AiResponseSegment } | null {
  const slice = source.slice(from);

  const image = slice.match(MARKDOWN_IMAGE_RE);
  if (image && image.index != null) {
    const url = trimTrailingPunctuation(image[2]);
    return {
      index: from + image.index,
      length: image[0].length,
      segment: { type: 'image', url, alt: image[1].trim() || undefined },
    };
  }

  const md = slice.match(MARKDOWN_LINK_RE);
  if (md && md.index != null) {
    const url = trimTrailingPunctuation(md[2]);
    return {
      index: from + md.index,
      length: md[0].length,
      segment: segmentFromUrl(url, md[1].trim(), excludeVideos),
    };
  }

  const paren = slice.match(PAREN_URL_RE);
  if (paren && paren.index != null) {
    const url = normalizeHttpUrl(paren[1]);
    return {
      index: from + paren.index,
      length: paren[0].length,
      segment: segmentFromUrl(url, undefined, excludeVideos),
    };
  }

  const bare = slice.match(BARE_URL_RE);
  if (bare && bare.index != null) {
    const url = trimTrailingPunctuation(bare[0]);
    return {
      index: from + bare.index,
      length: bare[0].length,
      segment: segmentFromUrl(url, undefined, excludeVideos),
    };
  }

  return null;
}

export type ParseAiResponseSegmentsOptions = {
  /** When true, video URLs are omitted (Smart Feed AI responses). */
  excludeVideos?: boolean;
};

/** Split AI reply text into prose, images, videos, and link segments. */
export function parseAiResponseSegments(
  source: string,
  options?: ParseAiResponseSegmentsOptions,
): AiResponseSegment[] {
  if (!source) return [{ type: 'text', text: '' }];

  const excludeVideos = options?.excludeVideos ?? false;
  const segments: AiResponseSegment[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const hit = nextMatch(source, cursor, excludeVideos);
    if (!hit) {
      segments.push({ type: 'text', text: source.slice(cursor) });
      break;
    }

    if (hit.index > cursor) {
      segments.push({ type: 'text', text: source.slice(cursor, hit.index) });
    }

    segments.push(hit.segment);
    cursor = hit.index + hit.length;
  }

  return segments.length > 0 ? segments : [{ type: 'text', text: source }];
}

export type LinkDisplayMeta = {
  hostname: string;
  title: string;
  subtitle: string;
};

export function getLinkDisplayMeta(url: string, label?: string): LinkDisplayMeta {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./i, '') || url;
    const path = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
    const subtitle = path && path !== '/' ? `${hostname}${path}` : hostname;
    const trimmedSubtitle = subtitle.length > 72 ? `${subtitle.slice(0, 69)}…` : subtitle;

    return {
      hostname,
      title: label?.trim() || hostname,
      subtitle: trimmedSubtitle,
    };
  } catch {
    const trimmed = url.length > 72 ? `${url.slice(0, 69)}…` : url;
    return {
      hostname: 'Link',
      title: label?.trim() || 'Open link',
      subtitle: trimmed,
    };
  }
}
