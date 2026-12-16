import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const MODERATION_MODEL =
  (Deno.env.get('OPENROUTER_MODERATION_MODEL') ??
    Deno.env.get('OPENROUTER_GEMINI_MODEL') ??
    'google/gemini-2.0-flash-001').trim();
const MODERATION_MODEL_FALLBACKS = [
  'google/gemini-2.0-flash-001',
  'openai/gpt-4o-mini',
  'google/gemini-2.5-flash',
];
const VISION_SUPPORTED_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const VISION_FETCH_MAX_BYTES = 6 * 1024 * 1024;

const BLOCKED_USER_MESSAGE =
  'This photo or video cannot be uploaded because it may contain inappropriate content.';

const SYSTEM_PROMPT = `You are a strict content safety classifier for a social media upload filter.
Analyze the image and respond with ONLY valid JSON (no markdown, no extra text):
{"blocked": boolean, "categories": string[]}

Set blocked=true if ANY of these apply:
- Nudity, explicit sexual content, or pornography
- Sexualized imagery involving minors (anyone who appears under 18)
- Sexual exploitation, grooming imagery, or suggestive content targeting children
- Non-consensual intimate imagery
- Strongly sexualized imagery focused on women or girls in an exploitative context

Set blocked=false for normal safe content (landscapes, clothed people in everyday settings, memes, screenshots, art without nudity, etc.).

Be conservative: when uncertain about minors in sexual or suggestive context, set blocked=true.
categories should list matched policy labels (e.g. "nudity", "minor_sexual_content") or be empty when blocked=false.`;

type ModerationResult = { allowed: boolean; reason?: string };

function getOpenRouterApiKey(): string {
  const single = (Deno.env.get('OPENROUTER_API_KEY') ?? '').trim();
  if (single) return single;
  const multi = (Deno.env.get('OPENROUTER_API_KEYS') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  return multi[0] ?? '';
}

function getOpenRouterReferer(): string {
  const fromEnv = (Deno.env.get('OPENROUTER_HTTP_REFERER') ?? '').trim();
  if (fromEnv) return fromEnv;
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  if (supabaseUrl) return supabaseUrl;
  return 'https://flip.questionnaire';
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function normalizeHeaderMime(raw: string | null): string | null {
  if (!raw) return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base || null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function normalizeMimeType(raw: string | null | undefined): string {
  const base = (raw ?? 'image/jpeg').split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return VISION_SUPPORTED_MIMES.has(base) ? base : 'image/jpeg';
}

function buildVisionDataUrl(base64: string, mimeType?: string | null): string {
  const mime = normalizeMimeType(mimeType);
  return `data:${mime};base64,${base64.replace(/\s/g, '')}`;
}

function isSafePublicMediaUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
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

async function fetchImageAsDataUrl(imageUrl: string): Promise<string> {
  let currentUrl = imageUrl;
  let res: Response | null = null;
  for (let hop = 0; hop <= 3; hop++) {
    if (!isSafePublicMediaUrl(currentUrl)) {
      throw new Error('Blocked unsafe image URL');
    }
    res = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      currentUrl = new URL(loc, currentUrl).href;
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    throw new Error(`Could not fetch image (${res?.status ?? 0})`);
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error('Image file is empty');
  }
  if (buffer.byteLength > VISION_FETCH_MAX_BYTES) {
    throw new Error('Image is too large for moderation (max 6 MB)');
  }

  const bytes = new Uint8Array(buffer);
  const sniffed = sniffImageMime(bytes);
  const headerMime = normalizeHeaderMime(res.headers.get('content-type'));
  let mime = sniffed ?? headerMime ?? 'image/jpeg';

  if (!VISION_SUPPORTED_MIMES.has(mime)) {
    if (sniffed && VISION_SUPPORTED_MIMES.has(sniffed)) {
      mime = sniffed;
    } else {
      mime = 'image/jpeg';
    }
  }

  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

function parseModerationJson(raw: string): { blocked: boolean; categories: string[] } {
  const trimmed = raw.trim();
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  const candidate = jsonMatch ? jsonMatch[0] : trimmed;
  const parsed = JSON.parse(candidate) as { blocked?: unknown; categories?: unknown };
  const blocked =
    parsed.blocked === true ||
    parsed.blocked === 'true' ||
    parsed.blocked === 1;
  const categories = Array.isArray(parsed.categories)
    ? parsed.categories.filter((c): c is string => typeof c === 'string')
    : [];
  return { blocked, categories };
}

function extractOpenRouterText(content: unknown): string | null {
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const parts = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (typeof part === 'object' && part !== null && 'text' in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === 'string' ? text : '';
        }
        return '';
      })
      .filter(Boolean);
    const joined = parts.join('\n').trim();
    return joined || null;
  }
  return null;
}

function moderationModelsToTry(): string[] {
  const models = [MODERATION_MODEL, ...MODERATION_MODEL_FALLBACKS];
  return [...new Set(models.filter(Boolean))];
}

async function callModerationModel(
  dataUrl: string,
  apiKey: string,
  model: string,
): Promise<{ ok: true; result: ModerationResult } | { ok: false; error: string }> {
  const response = await fetch(OPENROUTER_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': getOpenRouterReferer(),
      'X-Title': 'klencr Media Moderation',
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 256,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Classify this image for upload safety. Reply with JSON only.' },
            { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return {
      ok: false,
      error: `OpenRouter ${response.status} (${model}): ${errText.slice(0, 200)}`,
    };
  }

  const payload = await response.json();
  const message = payload?.choices?.[0]?.message as Record<string, unknown> | undefined;
  const content = extractOpenRouterText(message?.content);
  if (!content) {
    return { ok: false, error: `Empty model response (${model})` };
  }

  try {
    const { blocked, categories } = parseModerationJson(content);
    if (blocked) {
      console.log('mediaModeration blocked:', model, categories.join(', ') || 'unspecified');
      return { ok: true, result: { allowed: false, reason: BLOCKED_USER_MESSAGE } };
    }
    return { ok: true, result: { allowed: true } };
  } catch (e) {
    return { ok: false, error: `Parse error (${model}): ${String(e)} — ${content.slice(0, 120)}` };
  }
}

async function moderateVisionImageDataUrl(
  dataUrl: string,
  apiKey: string,
): Promise<ModerationResult> {
  if (!apiKey) {
    console.warn('mediaModeration: OPENROUTER_API_KEY missing — allowing upload (ask-ai re-checks)');
    return { allowed: true };
  }

  let lastError = 'Unknown moderation error';
  for (const model of moderationModelsToTry()) {
    try {
      const attempt = await callModerationModel(dataUrl, apiKey, model);
      if (attempt.ok) return attempt.result;
      lastError = attempt.error;
      console.warn('mediaModeration attempt failed:', attempt.error);
    } catch (e) {
      lastError = String(e);
      console.warn('mediaModeration attempt threw:', e);
    }
  }

  console.error('mediaModeration all models failed:', lastError);
  return { allowed: true };
}

async function moderateImageUrl(imageUrl: string, apiKey: string): Promise<ModerationResult> {
  const dataUrl = await fetchImageAsDataUrl(imageUrl);
  return moderateVisionImageDataUrl(dataUrl, apiKey);
}

async function moderateImageBase64(
  base64: string,
  mimeType: string | undefined,
  apiKey: string,
): Promise<ModerationResult> {
  const dataUrl = buildVisionDataUrl(base64, mimeType);
  return moderateVisionImageDataUrl(dataUrl, apiKey);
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

    const body = await req.json() as {
      imageBase64?: string;
      mimeType?: string;
      imageUrl?: string;
    };

    const apiKey = getOpenRouterApiKey();
    let result;

    if (typeof body.imageBase64 === 'string' && body.imageBase64.trim().length > 0) {
      if (body.imageBase64.length > Math.ceil(VISION_FETCH_MAX_BYTES * 1.4)) {
        return new Response(JSON.stringify({ error: 'Image payload too large' }), {
          status: 413,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      result = await moderateImageBase64(body.imageBase64, body.mimeType, apiKey);
    } else if (typeof body.imageUrl === 'string' && body.imageUrl.trim().length > 0) {
      result = await moderateImageUrl(body.imageUrl.trim(), apiKey);
    } else {
      return new Response(JSON.stringify({ error: 'Provide imageBase64 or imageUrl' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('moderate-media error:', e);
    return new Response(JSON.stringify({ allowed: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
