import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES = 512_000;

type LinkPreviewPayload = {
  url: string;
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  siteName?: string | null;
};

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function isPublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (
      /^0\./.test(host) ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
    ) {
      return false;
    }
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveUrl(base: string, relative: string): string | null {
  try {
    return new URL(relative, base).href;
  } catch {
    return null;
  }
}

function extractMetaContent(html: string, keys: string[]): string | null {
  for (const key of keys) {
    const patterns = [
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
        'i',
      ),
      new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
        'i',
      ),
    ];
    for (const re of patterns) {
      const match = html.match(re);
      if (match?.[1]) {
        return decodeHtmlEntities(match[1].trim());
      }
    }
  }
  return null;
}

function extractTitle(html: string): string | null {
  const og = extractMetaContent(html, ['og:title', 'twitter:title']);
  if (og) return og;
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match?.[1] ? decodeHtmlEntities(match[1].trim()) : null;
}

function hostnameFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'Link';
  }
}

async function fetchLinkPreview(url: string): Promise<LinkPreviewPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      if (!isPublicHttpUrl(currentUrl)) {
        throw new Error('Blocked unsafe URL');
      }
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; klencrLinkPreview/1.0; +https://flip.questionnaire)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        currentUrl = new URL(loc, currentUrl).href;
        continue;
      }
      break;
    }
    if (!res) {
      throw new Error('No response');
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const buffer = await res.arrayBuffer();
    const bytes = buffer.byteLength > MAX_HTML_BYTES ? buffer.slice(0, MAX_HTML_BYTES) : buffer;
    const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);

    const title = extractTitle(html) ?? hostnameFromUrl(url);
    const description =
      extractMetaContent(html, ['og:description', 'twitter:description', 'description']) ?? null;
    const siteName = extractMetaContent(html, ['og:site_name']) ?? hostnameFromUrl(url);
    const rawImage =
      extractMetaContent(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']) ??
      null;
    let imageUrl = rawImage ? resolveUrl(url, rawImage) : null;

    if (!imageUrl) {
      imageUrl = await fetchMicrolinkImage(url);
    }

    return {
      url,
      title,
      description,
      imageUrl,
      siteName,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMicrolinkImage(url: string): Promise<string | null> {
  try {
    const endpoint =
      `https://api.microlink.io/?url=${encodeURIComponent(url)}` +
      '&screenshot=false&video=false&audio=false&iframe=false&palette=false';
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { image?: { url?: string }; logo?: { url?: string } };
    };
    const image =
      (typeof json.data?.image?.url === 'string' && json.data.image.url.trim()) ||
      (typeof json.data?.logo?.url === 'string' && json.data.logo.url.trim()) ||
      null;
    return image;
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing auth token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(
      authHeader.replace('Bearer ', ''),
    );

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json() as { url?: string };
    const url = typeof body.url === 'string' ? body.url.trim() : '';

    if (!url || !isPublicHttpUrl(url)) {
      return new Response(JSON.stringify({ error: 'Invalid URL' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const preview = await fetchLinkPreview(url);

    return new Response(JSON.stringify(preview), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('link-preview error:', e);
    return new Response(JSON.stringify({ error: 'Could not fetch link preview' }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
