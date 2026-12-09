import { supabase } from './supabase';
import { getLinkDisplayMeta } from './parseAiResponseLinks';

export type LinkPreview = {
  url: string;
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  siteName?: string | null;
  /** `cover` for og/screenshot images; `contain` for small site icons. */
  imageFit?: 'cover' | 'contain';
};

const CACHE_VERSION = 2;
const FETCH_TIMEOUT_MS = 12_000;

const cache = new Map<string, LinkPreview>();
const inflight = new Map<string, Promise<LinkPreview>>();

export function clearLinkPreviewCache(): void {
  cache.clear();
  inflight.clear();
}

/** Normalize bare or markdown-wrapped URLs before fetching previews. */
export function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export function getSiteIconUrl(url: string): string | null {
  return siteIconUrl(normalizeLinkUrl(url));
}

function hostnameFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return null;
  }
}

function youtubeThumbnail(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let id: string | null = null;
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      id = parsed.searchParams.get('v');
    }
    return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
  } catch {
    return null;
  }
}

function siteIconUrl(url: string): string | null {
  const host = hostnameFromUrl(url);
  if (!host) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
}

function fallbackPreview(url: string, label?: string): LinkPreview {
  const meta = getLinkDisplayMeta(url, label);
  const yt = youtubeThumbnail(url);
  return {
    url,
    title: meta.title,
    description: meta.subtitle,
    imageUrl: yt,
    siteName: meta.hostname,
    imageFit: yt ? 'cover' : undefined,
  };
}

type MicrolinkPayload = {
  status?: string;
  data?: {
    title?: string;
    description?: string;
    publisher?: string;
    image?: { url?: string };
    logo?: { url?: string };
  };
};

async function fetchMicrolinkPreview(url: string): Promise<Partial<LinkPreview> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const endpoint =
      `https://api.microlink.io/?url=${encodeURIComponent(url)}` +
      '&screenshot=false&video=false&audio=false&iframe=false&palette=false';
    const res = await fetch(endpoint, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'klencr/1.0 link-preview',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const json = (await res.json()) as MicrolinkPayload;
    const data = json.data;
    if (!data) return null;

    const imageUrl =
      (typeof data.image?.url === 'string' && data.image.url.trim()) ||
      (typeof data.logo?.url === 'string' && data.logo.url.trim()) ||
      null;

    return {
      url,
      title: typeof data.title === 'string' ? data.title.trim() : undefined,
      description: typeof data.description === 'string' ? data.description.trim() : null,
      siteName: typeof data.publisher === 'string' ? data.publisher.trim() : null,
      imageUrl,
      imageFit: imageUrl ? 'cover' : undefined,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEdgePreview(url: string): Promise<Partial<LinkPreview> | null> {
  try {
    const { data, error } = await supabase.functions.invoke<LinkPreview>('link-preview', {
      body: { url },
    });
    if (error || !data?.url) return null;
    return {
      url: data.url,
      title: data.title,
      description: data.description ?? null,
      imageUrl: data.imageUrl ?? null,
      siteName: data.siteName ?? null,
      imageFit: data.imageUrl ? 'cover' : undefined,
    };
  } catch {
    return null;
  }
}

function mergePreview(base: LinkPreview, patch: Partial<LinkPreview>, label?: string): LinkPreview {
  return {
    url: base.url,
    title: label?.trim() || patch.title || base.title,
    description: patch.description ?? base.description,
    siteName: patch.siteName ?? base.siteName,
    imageUrl: patch.imageUrl ?? base.imageUrl,
    imageFit: patch.imageUrl ? (patch.imageFit ?? 'cover') : base.imageFit,
  };
}

export async function fetchLinkPreview(url: string, label?: string): Promise<LinkPreview> {
  const normalizedUrl = normalizeLinkUrl(url);
  const cacheKey = `${CACHE_VERSION}::${normalizedUrl}::${label ?? ''}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const pending = inflight.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    let result = fallbackPreview(normalizedUrl, label);

    const [micro, edge] = await Promise.all([
      fetchMicrolinkPreview(normalizedUrl),
      fetchEdgePreview(normalizedUrl),
    ]);

    if (micro) {
      result = mergePreview(result, micro, label);
    }

    if (result.imageFit !== 'cover' && edge?.imageUrl) {
      result = mergePreview(result, edge, label);
    }

    if (!result.imageUrl) {
      const icon = siteIconUrl(normalizedUrl);
      if (icon) {
        result = { ...result, imageUrl: icon, imageFit: 'contain' };
      }
    }

    cache.set(cacheKey, result);
    return result;
  })().finally(() => {
    inflight.delete(cacheKey);
  });

  inflight.set(cacheKey, task);
  return task;
}
