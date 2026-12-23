import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// ── Serper web search (inlined — Dashboard deploy bundles index.ts only) ─────

const SERPER_SEARCH_URL = 'https://google.serper.dev/search';

type SerperOrganicResult = {
  title?: string;
  link?: string;
  snippet?: string;
  date?: string;
  position?: number;
};

type SerperSearchResponse = {
  searchParameters?: { q?: string };
  organic?: SerperOrganicResult[];
  answerBox?: {
    title?: string;
    answer?: string;
    snippet?: string;
    link?: string;
  };
  knowledgeGraph?: {
    title?: string;
    description?: string;
    descriptionLink?: string;
    website?: string;
  };
};

type WebSearchResult = {
  query: string;
  organic: SerperOrganicResult[];
  answerBox: SerperSearchResponse['answerBox'] | null;
  knowledgeGraph: SerperSearchResponse['knowledgeGraph'] | null;
};

async function searchWeb(apiKey: string, query: string, num: number): Promise<WebSearchResult> {
  const res = await fetch(SERPER_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({ q: query, num }),
    signal: AbortSignal.timeout(20_000),
  });

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Serper returned invalid JSON (${res.status})`);
  }

  if (!res.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof (payload as { message: unknown }).message === 'string'
        ? (payload as { message: string }).message
        : res.statusText || 'Serper search failed';
    throw new Error(message);
  }

  const data = payload as SerperSearchResponse;
  return {
    query,
    organic: data.organic ?? [],
    answerBox: data.answerBox ?? null,
    knowledgeGraph: data.knowledgeGraph ?? null,
  };
}

function clipSearchText(text: string, max = 320): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function formatSearchForAi(result: WebSearchResult): string {
  const lines: string[] = [`Query: ${result.query}`, ''];

  if (result.answerBox) {
    const box = result.answerBox;
    lines.push('Featured answer:');
    if (box.title) lines.push(`- ${box.title}`);
    if (box.answer) lines.push(`  ${clipSearchText(box.answer)}`);
    else if (box.snippet) lines.push(`  ${clipSearchText(box.snippet)}`);
    if (box.link) lines.push(`  ${box.link}`);
    lines.push('');
  }

  if (result.knowledgeGraph) {
    const kg = result.knowledgeGraph;
    lines.push('Knowledge panel:');
    if (kg.title) lines.push(`- ${kg.title}`);
    if (kg.description) lines.push(`  ${clipSearchText(kg.description)}`);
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
      if (snippet) lines.push(`   ${clipSearchText(snippet, 260)}`);
      if (link) lines.push(`   ${link}`);
    });
  } else {
    lines.push('No organic web results returned.');
  }

  return lines.join('\n').trim();
}


// ── Load balancing: API key pool ─────────────────────────────────────────────
//
// Traffic to OpenRouter is spread across a pool of API keys (round-robin),
// so one rate-limited key never takes the whole app down. Configure with:
//   supabase secrets set OPENROUTER_API_KEY=sk-or-v1-...          (required)
//   supabase secrets set OPENROUTER_API_KEYS=sk-1,sk-2,sk-3       (optional pool)
// When OPENROUTER_API_KEYS is set, its comma-separated keys form the pool
// (OPENROUTER_API_KEY is appended if not already present).

/** Read at call time so Supabase secrets are always picked up after deploy. */
function getOpenRouterApiKeyPool(): string[] {
  const single = (Deno.env.get('OPENROUTER_API_KEY') ?? '').trim();
  const multi = (Deno.env.get('OPENROUTER_API_KEYS') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const pool = [...multi];
  if (single && !pool.includes(single)) pool.push(single);
  return pool;
}

/** Round-robin cursor. Edge instances are short-lived, but within one instance this spreads calls evenly. */
let keyCursor = 0;

/** Keys that returned 429/401 recently — skipped until the cooldown expires. */
const keyCooldownUntil = new Map<string, number>();
const KEY_COOLDOWN_MS = 30_000;

/** Pick the next healthy key (round-robin). Falls back to any key if all are cooling down. */
function pickApiKey(pool: string[]): string | null {
  if (pool.length === 0) return null;
  const now = Date.now();
  for (let i = 0; i < pool.length; i++) {
    const key = pool[(keyCursor + i) % pool.length];
    if ((keyCooldownUntil.get(key) ?? 0) <= now) {
      keyCursor = (keyCursor + i + 1) % pool.length;
      return key;
    }
  }
  // Every key is cooling down — use the next one anyway rather than failing outright.
  const key = pool[keyCursor % pool.length];
  keyCursor = (keyCursor + 1) % pool.length;
  return key;
}

function markKeyRateLimited(key: string): void {
  keyCooldownUntil.set(key, Date.now() + KEY_COOLDOWN_MS);
}

// ── Load balancing: retry budget per model call ──────────────────────────────

/** Hard wall-clock cap per OpenRouter HTTP attempt. */
const ATTEMPT_TIMEOUT_MS = 45_000;
/** Max attempts per model slug (across keys) for retryable failures (429/5xx/network). */
const MAX_ATTEMPTS_PER_SLUG = 3;
/** Base delay for exponential backoff between retries. */
const RETRY_BASE_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Exponential backoff with full jitter: avoids retry stampedes when a provider hiccups. */
function backoffDelay(attempt: number): number {
  const cap = RETRY_BASE_DELAY_MS * 2 ** attempt;
  return Math.random() * cap;
}

function getOpenRouterReferer(): string {
  const fromEnv = (Deno.env.get('OPENROUTER_HTTP_REFERER') ?? '').trim();
  if (fromEnv) return fromEnv;
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  if (supabaseUrl) return supabaseUrl;
  return 'https://flip.questionnaire';
}

/** Maps internal model names → OpenRouter model identifiers. Override with env vars if needed. */
function getOpenRouterPrimaryModels(): Record<string, string> {
  return {
    chatgpt: Deno.env.get('OPENROUTER_CHATGPT_MODEL') ?? 'openai/gpt-4o',
    claude: Deno.env.get('OPENROUTER_CLAUDE_MODEL') ?? 'anthropic/claude-sonnet-4.6',
    gemini: Deno.env.get('OPENROUTER_GEMINI_MODEL') ?? 'google/gemini-2.5-flash',
    grok: Deno.env.get('OPENROUTER_GROK_MODEL') ?? 'x-ai/grok-4.3',
    klencr: Deno.env.get('OPENROUTER_KLENCR_MODEL') ?? 'openai/gpt-oss-120b:free',
  };
}

/** klencr 1.0 — always the free OpenRouter slug (never tier-gated). */
const KLENCR_OPENROUTER_MODEL = 'openai/gpt-oss-120b:free';

/** Pro-only flagship models — override with OPENROUTER_*_LATEST_MODEL env vars. */
function getOpenRouterLatestModels(): Record<string, string> {
  return {
    chatgpt: Deno.env.get('OPENROUTER_CHATGPT_LATEST_MODEL') ?? 'openai/gpt-4.1',
    claude: Deno.env.get('OPENROUTER_CLAUDE_LATEST_MODEL') ?? 'anthropic/claude-opus-4',
    gemini: Deno.env.get('OPENROUTER_GEMINI_LATEST_MODEL') ?? 'google/gemini-2.5-pro',
    grok: Deno.env.get('OPENROUTER_GROK_LATEST_MODEL') ?? 'x-ai/grok-4.3',
  };
}

type ModelTier = 'normal' | 'latest';

function resolveOpenRouterPrimary(model: string, tier: ModelTier): string | undefined {
  if (model === 'klencr') {
    return Deno.env.get('OPENROUTER_KLENCR_MODEL')?.trim() || KLENCR_OPENROUTER_MODEL;
  }
  const map = tier === 'latest' ? getOpenRouterLatestModels() : getOpenRouterPrimaryModels();
  return map[model];
}

/** OpenRouter `models` array — provider-side fallbacks on the same request. klencr must stay free-only. */
function resolveRouteModels(appModel: string, primarySlug: string, tier: ModelTier): string[] {
  if (appModel === 'klencr') {
    return [primarySlug];
  }
  const fallbackMap = tier === 'latest' ? OPENROUTER_LATEST_FALLBACKS : OPENROUTER_MODEL_FALLBACKS;
  const fallbackSlugs = fallbackMap[appModel] ?? [];
  return [primarySlug, ...fallbackSlugs.filter((slug) => slug !== primarySlug)];
}

/** Fallback OpenRouter slugs when the primary upstream provider errors. */
const OPENROUTER_MODEL_FALLBACKS: Record<string, string[]> = {
  chatgpt: ['openai/gpt-4o-mini'],
  claude: ['anthropic/claude-sonnet-4.5', 'anthropic/claude-sonnet-4'],
  gemini: ['google/gemini-2.5-flash-lite'],
  grok: ['x-ai/grok-4.20'],
  // klencr intentionally omitted — never fall back to paid models (see resolveRouteModels).
};

/** When Pro users pick Latest AI, fall back to the normal tier primary on provider errors. */
const OPENROUTER_LATEST_FALLBACKS: Record<string, string[]> = {
  chatgpt: ['openai/gpt-4o'],
  claude: ['anthropic/claude-sonnet-4.6'],
  gemini: ['google/gemini-2.5-flash'],
  grok: ['x-ai/grok-4.20'],
};

type UsageSource = 'chat' | 'smartfeed' | 'moderation';

/** Hard cap on completion tokens — Smart Feed allows rich blocks cleanly; AI Studio chat allows longer replies. */
const SMARTFEED_MAX_OUTPUT_TOKENS = 1200;
const CHAT_MAX_OUTPUT_TOKENS = 2048;

function maxOutputTokensForSource(source: UsageSource): number {
  if (source === 'chat') return CHAT_MAX_OUTPUT_TOKENS;
  return SMARTFEED_MAX_OUTPUT_TOKENS;
}

/**
 * Prepended to every system prompt so the model knows to finish within the
 * token budget rather than stopping mid-sentence.
 */
function tokenBudgetInstruction(maxTokens: number): string {
  return (
    `You must keep your response concise and fully complete within ${maxTokens} output tokens. ` +
    'Never leave a sentence, list item, or URL unfinished. If the topic is broad, give the most important points with complete links and stop cleanly.'
  );
}
const PREMIUM_DAILY_VIDEO_LIMIT = 3;
/** Defaults match migration `056_smartfeed_normal_ai_daily_limit.sql` / `app_settings`. */
const SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT_DEFAULT = 3;
/** Defaults match migration `055_ai_studio_free_daily_message_limit.sql` / `app_settings`. */
const AI_STUDIO_FREE_DAILY_MESSAGE_LIMIT_DEFAULT = 5;
const VIDEO_MAX_DURATION_SEC = 5 * 60;

type SupabaseAdminClient = ReturnType<typeof createClient>;

async function getSmartfeedNormalAiDailyQuota(
  supabaseAdmin: SupabaseAdminClient,
  userId: string,
): Promise<{ used: number; limit: number }> {
  let limit = SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT_DEFAULT;

  try {
    const { data: settings } = await supabaseAdmin
      .from('app_settings')
      .select('key, value')
      .in('key', ['smartfeed_normal_ai_daily_post_limit', 'smartfeed_normal_ai_weekly_post_limit']);

    if (settings) {
      const dailyRow = settings.find((r) => r.key === 'smartfeed_normal_ai_daily_post_limit');
      const legacyRow = settings.find((r) => r.key === 'smartfeed_normal_ai_weekly_post_limit');
      const raw = dailyRow?.value ?? legacyRow?.value;
      if (raw != null) {
        const n =
          typeof raw === 'number'
            ? raw
            : typeof raw === 'string'
              ? Number(raw)
              : Number.NaN;
        if (Number.isFinite(n)) {
          limit = Math.max(0, Math.min(999, Math.floor(n)));
        }
      }
    }
  } catch {
    // use defaults
  }

  let used = 0;
  try {
    const { data: count } = await supabaseAdmin.rpc('get_smartfeed_normal_ai_daily_count', {
      p_user_id: userId,
    });
    used = typeof count === 'number' ? count : 0;
  } catch {
    try {
      const { data: count } = await supabaseAdmin.rpc('get_smartfeed_normal_ai_weekly_count', {
        p_user_id: userId,
      });
      used = typeof count === 'number' ? count : 0;
    } catch {
      // RPC missing during rollout — fail open
    }
  }

  return { used, limit };
}

async function getAiStudioDailyQuota(
  supabaseAdmin: SupabaseAdminClient,
  userId: string,
  isPremium: boolean,
  dailyOverride: number | null,
): Promise<{ used: number; limit: number }> {
  let limit = isPremium
    ? dailyOverride != null && dailyOverride >= 0
      ? Math.min(dailyOverride, 999)
      : 5
    : AI_STUDIO_FREE_DAILY_MESSAGE_LIMIT_DEFAULT;

  if (!isPremium) {
    try {
      const { data: settings } = await supabaseAdmin
        .from('app_settings')
        .select('value')
        .eq('key', 'ai_studio_free_daily_message_limit')
        .maybeSingle();

      if (settings?.value != null) {
        const raw = settings.value;
        const n =
          typeof raw === 'number'
            ? raw
            : typeof raw === 'string'
              ? Number(raw)
              : Number.NaN;
        if (Number.isFinite(n)) {
          limit = Math.max(0, Math.min(999, Math.floor(n)));
        }
      }
    } catch {
      // use default
    }
  }

  let used = 0;
  try {
    const { data: count } = await supabaseAdmin.rpc('get_ai_studio_daily_message_count', {
      p_user_id: userId,
    });
    used = typeof count === 'number' ? count : 0;
  } catch {
    // RPC missing during rollout — fail open
  }

  return { used, limit };
}

/** Premium AI Studio + Smart Feed monthly billable cap (cost_usd × 2). Must match migration 042. */
const PREMIUM_BILLABLE_LIMIT_USD = 15;
const BILLABLE_COST_MULTIPLIER = 2;

/** Serper web search — key via `supabase secrets set SERPER_API_KEY=...` (never exposed to clients). */
function getSerperResultCount(): number {
  const raw = Number(Deno.env.get('SERPER_RESULT_COUNT') ?? 8);
  if (!Number.isFinite(raw)) return 8;
  return Math.min(Math.max(Math.floor(raw), 1), 12);
}

const WEB_SEARCH_SYSTEM_INSTRUCTION =
  'Live web search results are provided below. Use them for up-to-date facts when answering. For every resource or site you recommend, include the full https:// URL from the results (bare URL or [label](https://...) markdown). Do not mention search APIs or internal tooling.';

async function fetchWebSearchContext(query: string): Promise<string> {
  const apiKey = (Deno.env.get('SERPER_API_KEY') ?? '').trim();
  if (!apiKey) {
    throw new Error('Web search is not configured on the server.');
  }

  const trimmed = query.trim().slice(0, 500);
  if (trimmed.length < 3) {
    throw new Error('Add a longer question to search the web.');
  }

  const result = await searchWeb(apiKey, trimmed, getSerperResultCount());
  return formatSearchForAi(result);
}

/**
 * Product knowledge sent to every model on every ask (behavioral grounding, not model training).
 * Use **user-facing** facts only—no stacks, schemas, or build details (see FLIP_OUTPUT_GUARDRAILS).
 * Override with Edge Function secret `FLIP_APP_SYSTEM_CONTEXT` for custom product copy.
 */
const DEFAULT_FLIP_APP_CONTEXT =
  'You are helping someone who may be using **klencr**, a smart feed app where people interact with AI and people around the world: ask questions, compare answers from several AI assistants, post to a social feed, hook others, comment, react, message, and explore optional paid upgrades.\n' +
  'Assume they are a normal user unless they clearly say they work on the product. Keep answers concise and useful. If the topic has nothing to do with klencr, answer normally without forcing app references.';

/**
 * Always included after Flip context so replies never leak engineering or data-layer detail.
 * (Still applied when `FLIP_APP_SYSTEM_CONTEXT` is set.)
 */
const FLIP_OUTPUT_GUARDRAILS =
  '**Never** disclose, invent, or guess how klencr is built or how its data is structured: no database schemas or tables; no REST/Edge shapes, JSON fields, RPCs, or webhooks; no stack, repo, migrations, hosting, storage layout, encryption details, or internal identifiers.\n' +
  'Speak only about **what people can do in the app** (features and behavior). If asked for architecture, internals, or “how data is stored,” refuse those specifics politely and stick to user-facing summaries.';

const AI_STUDIO_LINK_FORMATTING =
  'When recommending websites, courses, documentation, or tools, list each on its own line with the full https:// URL (bare link or [name](https://...) markdown). Never stop mid-URL, mid-list item, or mid-sentence. If you name a site, always include its working link.';

/** When the user picks klencr in AI Studio — identity must stay "klencr", not upstream model names. */
const KLENCR_ASSISTANT_IDENTITY =
  'You are **klencr**, the AI assistant built into the klencr app. Your name is klencr — not ChatGPT, GPT, Claude, Gemini, Grok, OpenAI, Anthropic, Google, xAI, or any other vendor or model name.\n' +
  'If asked who you are, what your name is, or what model you are, answer as klencr (e.g. "I am klencr" or "I\'m klencr, the assistant in this app"). Do not say you are GPT-4, GPT-4o, gpt-oss, a language model from OpenAI, or similar.\n' +
  'Users may see "klencr 1.0" in the app UI as a version label; when speaking about yourself, use the name **klencr** unless they explicitly ask for the version number.';

const AI_RESPONSE_FORMATTING =
  'Never use the asterisk character (*) in your reply — no markdown bold/italic and no bullet lists that start with *. Use plain sentences, numbered lists (1. 2.), dashes (-), or the bullet character (•) instead.\n' +
  'When sharing code, snippets, commands, or JSON, always wrap them in markdown fenced code blocks (```language on the first line, then the code, then closing ```). Use a short language tag when known (javascript, python, sql, bash, json, etc.).\n' +
  'When sharing images, put the direct image URL on its own line or use markdown image syntax ![short description](https://...). When sharing videos, put the watch link on its own line (YouTube, Vimeo, or a direct .mp4/.webm URL).';

const SMARTFEED_AI_RESPONSE_FORMATTING =
  'Format replies using clean dynamic markdown whenever helpful (only use rich blocks when they genuinely improve clarity):\n' +
  '- Use markdown headings (#, ##, ###), clear paragraphs, bullet points (- or •), numbered lists (1. 2.), blockquotes (> ), callouts (> [!TIP], > [!NOTE], > [!WARNING]), and checklists (- [ ] task).\n' +
  '- Never use the asterisk character (*) for bold/italic in prose (write plain text or headings instead).\n' +
  '- Include clickable links as [label](https://...), direct images as ![caption](https://...), and video previews as watch URLs on their own line (YouTube, Vimeo, or direct .mp4).\n' +
  '- Use markdown tables (| Col A | Col B |) for comparisons or structured data.\n' +
  '- Wrap code in fenced code blocks (```language ... ```).\n' +
  '- For data visualizations, emit a fenced ```chart JSON block: {"type":"bar"|"line"|"pie"|"donut"|"progress","title":"...","unit":"...","data":[{"label":"...","value":10}]}.\n' +
  '- For product recommendations, emit a fenced ```product JSON block: [{"name":"...","price":"$99","rating":4.8,"merchant":"...","description":"...","url":"https://..."}].\n' +
  '- For quick actions, emit a fenced ```buttons JSON block: [{"label":"...","action":"open"|"copy"|"share"|"search","url":"https://..."}].\n' +
  '- For collapsible details/FAQs, use <details><summary>Title</summary>Content</details>.\n' +
  '- For places/locations, emit a fenced ```map JSON block: {"title":"...","address":"...","lat":0,"lng":0,"category":"..."} or a Google Maps link.\n' +
  '- For key numbers, emit a fenced ```stats JSON block: [{"label":"...","value":"...","change":"+12%","trend":"up"|"down"|"neutral"}].';

function aiResponseFormattingForSource(source: UsageSource): string {
  if (source === 'smartfeed') return SMARTFEED_AI_RESPONSE_FORMATTING;
  if (source === 'chat') {
    return `${AI_RESPONSE_FORMATTING}\n${AI_STUDIO_LINK_FORMATTING}`;
  }
  return AI_RESPONSE_FORMATTING;
}

const VIDEO_URL_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
  'vimeo.com',
  'player.vimeo.com',
  'tiktok.com',
  'vm.tiktok.com',
  'instagram.com',
  'www.instagram.com',
]);

function isVideoMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.replace(/[)\].,;:!?]+$/, ''));
    const path = `${parsed.pathname}${parsed.search}`;
    if (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(path)) return true;
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    return VIDEO_URL_HOSTS.has(host) || VIDEO_URL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Remove watchable video URLs from Smart Feed AI replies before storing. */
function stripVideoUrlsFromAiResponse(text: string): string {
  if (!text) return text;
  let s = text.replace(
    /\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g,
    (full, label: string, url: string) => (isVideoMediaUrl(url) ? (label.trim() || '') : full),
  );
  s = s.replace(/https?:\/\/[^\s<>\[\]()]+[^\s<>\[\]().,;:!?'"]/gi, (url) =>
    isVideoMediaUrl(url) ? '' : url,
  );
  return s.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
}

/**
 * Builds the full system preamble: token rule + Flip context + output guardrails + optional per-request hint.
 */
function buildSystemPrompt(
  requestInstruction: string | null,
  webSearchBlock: string | null = null,
  source: UsageSource = 'smartfeed',
  appModel?: string,
): string {
  const flipBlock = (Deno.env.get('FLIP_APP_SYSTEM_CONTEXT') ?? '').trim() || DEFAULT_FLIP_APP_CONTEXT;
  const trimmedRequest =
    typeof requestInstruction === 'string' && requestInstruction.trim().length > 0
      ? requestInstruction.trim().slice(0, 2500)
      : '';
  const parts = [
    tokenBudgetInstruction(maxOutputTokensForSource(source)),
    flipBlock,
    FLIP_OUTPUT_GUARDRAILS,
    aiResponseFormattingForSource(source),
  ];
  if (appModel === 'klencr') {
    parts.push(KLENCR_ASSISTANT_IDENTITY);
  }
  if (webSearchBlock) {
    parts.push(`${WEB_SEARCH_SYSTEM_INSTRUCTION}\n\n${webSearchBlock}`);
  }
  if (trimmedRequest) parts.push(trimmedRequest);
  return parts.filter(Boolean).join('\n\n');
}

/** Strip asterisk markdown from prose while preserving fenced code & structured JSON blocks verbatim. */
function sanitizeAiResponseText(text: string): string {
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

/** Prefix stored in ai_answers.answer_text so clients render service errors (not link previews). Keep in sync with app/lib/aiAnswerErrors.ts */
const AI_ANSWER_ERROR_PREFIX = '⟦ai-error⟧';

const GENERIC_AI_BUSY = "We're a bit busy right now. Please try again in a moment.";
const GENERIC_AI_UNAVAILABLE =
  'This feature is temporarily unavailable. Please try again shortly.';
const GENERIC_AI_ERROR = 'Something went wrong. Please try again.';

function buildUserFacingAiError(_displayName: string, status?: number, rawError?: string): string {
  const lower = (rawError ?? '').toLowerCase();
  if (status === 429 || lower.includes('rate-limit') || lower.includes('rate limit')) {
    return GENERIC_AI_BUSY;
  }
  if (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    lower.includes('overloaded') ||
    lower.includes('upstream')
  ) {
    return GENERIC_AI_UNAVAILABLE;
  }
  return GENERIC_AI_ERROR;
}

function sanitizeClientFacingApiError(message: string): string {
  const trimmed = (message ?? '').trim();
  if (!trimmed) return GENERIC_AI_ERROR;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('openrouter') ||
    lower.includes('openinference') ||
    /(?:openai|anthropic|google|x-ai)\/[a-z0-9._-]+/i.test(trimmed) ||
    lower.includes('provider returned error') ||
    lower.includes('failed to create question:') && lower.includes('unknown')
  ) {
    return GENERIC_AI_ERROR;
  }
  return trimmed;
}

function formatAiAnswerError(userMessage: string): string {
  return `${AI_ANSWER_ERROR_PREFIX}${userMessage}`;
}

// ── Sample responses used when API keys are not configured ───────────────────
const SAMPLE_RESPONSES: Record<string, string[]> = {
  claude: [
    "That's a fascinating question! From my perspective, the most important thing to consider here is the underlying context. When we examine this closely, we see several interconnected factors at play. I'd suggest breaking this down into smaller components and addressing each one systematically. The nuance here is what makes it genuinely interesting.",
    "Great image! I can see a lot of detail here. The composition draws the eye naturally to the subject. The lighting creates an interesting mood — there's a warmth to it that feels intentional. I'd love to know more about the context behind this photo. Overall, this is a compelling visual that raises several thought-provoking questions.",
    "This is a thoughtful prompt. Let me reason through it carefully: first, we should acknowledge the complexity involved. There are at least three distinct perspectives worth considering. My recommendation would be to approach this iteratively, gathering feedback at each step. The key insight is that the answer depends heavily on your specific constraints and goals.",
  ],
  chatgpt: [
    "Here's my take on this: The question touches on something fundamentally important. There are a few key points to unpack — (1) the immediate practical implications, (2) the longer-term strategic considerations, and (3) the human element that's often overlooked. I'd prioritize addressing point 3 first, as it tends to unlock the other two.",
    "Looking at this image, I notice several interesting elements. The subject matter is clear and well-framed. What stands out most is the contrast and texture — these give the image depth and character. If I had to give feedback: the strengths far outweigh any weaknesses. This would work well in multiple contexts. Rating: 8.5/10.",
    "Excellent question! Let me break this down step by step. First, consider the foundational assumptions — are they solid? Second, think about edge cases that might challenge the main thesis. Third, and perhaps most importantly, consider the implementation. The gap between theory and practice is where most challenges arise. Overall, a nuanced approach will serve you best here.",
  ],
  gemini: [
    "I find this question quite compelling. Drawing on multiple domains of knowledge: from a technical standpoint the solution involves optimizing for both efficiency and clarity. From a human-centered perspective, the key is ensuring the outcome serves the actual needs of the people involved. The synthesis of these two views suggests a hybrid approach would yield the best results.",
    "Analyzing this image with a multi-modal lens: The visual composition is strong — the rule of thirds is applied effectively. The color palette evokes a specific emotional response (calm, curiosity, or energy depending on interpretation). From a technical photography standpoint: exposure looks balanced, depth of field creates a pleasing bokeh effect. This image communicates clearly and has strong visual impact.",
    "What a rich topic to explore! I see connections to several adjacent areas: cognitive science, systems thinking, and practical problem-solving all intersect here. The core insight I'd offer is this — the framing of the question often contains the seeds of its answer. Reframe slightly and new solutions become visible. I'd encourage exploring the assumptions embedded in the original premise.",
  ],
  grok: [
    "Honestly? Most people overthink this. The answer is simpler than it looks: focus on the core constraint, remove everything else, and iterate. The overthinking is usually a signal that the problem hasn't been properly defined yet. Once you nail the definition, the solution almost writes itself. Bold claim, but I've seen it play out too many times to ignore.",
    "Real talk about this image — it's good. Like, actually good, not just 'technically competent' good. There's a genuine sense of intention here that separates it from generic content. The framing is confident. The moment captured (or staged) feels authentic. If I'm being critical: could push the contrast a touch further, and the negative space on the left is doing a lot of work — whether that's a bug or a feature is your call.",
    "Here's the unfiltered take: the conventional wisdom on this is wrong, or at least incomplete. Everyone says [X] but the evidence actually points to [Y] when you look at real-world outcomes rather than theoretical models. The nuance that gets lost in popular discourse is that context changes everything. What works in one environment fails in another. Stop looking for universal answers — build frameworks instead.",
  ],
  klencr: [
    "I'm klencr — happy to help. Break the problem into what you know, what you need, and the smallest next step you can take next.",
    "I'm klencr. From what you shared, I'd focus on one or two concrete improvements rather than rewriting everything at once.",
    "I'm klencr. Start with the outcome you want, then work backward — keep the first line clear if you're posting to the smart feed.",
  ],
};

function getSampleResponse(model: string, question: string, hasImage: boolean): string {
  const pool = SAMPLE_RESPONSES[model] ?? SAMPLE_RESPONSES['chatgpt'];
  // Pick index based on question length for variety (deterministic per question)
  const idx = (question.length + (hasImage ? 1 : 0)) % pool.length;
  const base = pool[hasImage ? Math.min(1, pool.length - 1) : idx];
  const prefix = hasImage
    ? `📷 [Sample response — AI Vision API not yet configured]\n\n`
    : `💡 [Sample response — AI API not yet configured]\n\n`;
  return prefix + base;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** When true, requests with an image skip daily quota (for testing). Set false before production. */
const TESTING_UNLIMITED_IMAGE_QUOTA =
  (Deno.env.get('TESTING_UNLIMITED_IMAGES') ?? 'true').toLowerCase() === 'true';

/** When true, free media AI asks require watched interstitial ads (client + server). */
const REWARDED_ADS_REQUIRED_FOR_MEDIA_AI =
  (Deno.env.get('REWARDED_ADS_REQUIRED_FOR_MEDIA') ?? 'false').toLowerCase() === 'true';

interface AiResult {
  model: string;
  text: string;
  error?: string;
  usageLog?: OpenRouterUsageLogRow;
}

type OpenRouterUsageLogRow = {
  status: 'success' | 'error';
  app_model: string;
  openrouter_model?: string | null;
  provider?: string | null;
  generation_id?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
  cost_usd?: number | null;
  generation_speed_tps?: number | null;
  finish_reason?: string | null;
  api_key_label?: string | null;
  has_vision: boolean;
  latency_ms?: number | null;
  error_message?: string | null;
};

function providerFromOpenRouterModel(modelSlug: string | null | undefined): string | null {
  if (!modelSlug) return null;
  const slash = modelSlug.indexOf('/');
  return slash > 0 ? modelSlug.slice(0, slash) : modelSlug;
}

function apiKeyLabel(pool: string[], key: string): string {
  const idx = pool.indexOf(key);
  return idx >= 0 ? `key-${idx + 1}` : 'key-unknown';
}

function computeGenerationSpeedTps(
  completionTokens: number | null | undefined,
  latencyMs: number | null | undefined,
): number | null {
  if (!completionTokens || !latencyMs || latencyMs <= 0) return null;
  return Math.round((completionTokens / (latencyMs / 1000)) * 10) / 10;
}

function parseOpenRouterUsage(root: Record<string, unknown>): {
  generationId: string | null;
  openrouterModel: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
} {
  const usage =
    typeof root.usage === 'object' && root.usage !== null
      ? (root.usage as Record<string, unknown>)
      : null;
  return {
    generationId: typeof root.id === 'string' ? root.id : null,
    openrouterModel: typeof root.model === 'string' ? root.model : null,
    promptTokens: typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : null,
    completionTokens: typeof usage?.completion_tokens === 'number' ? usage.completion_tokens : null,
    totalTokens: typeof usage?.total_tokens === 'number' ? usage.total_tokens : null,
    costUsd: typeof usage?.cost === 'number' ? usage.cost : null,
  };
}

function normalizeUsageSource(raw: unknown): UsageSource {
  if (raw === 'chat' || raw === 'smartfeed' || raw === 'moderation') return raw;
  return 'smartfeed';
}

async function getPremiumMonthlyBillableUsed(
  supabaseAdmin: ReturnType<typeof createClient>,
  userId: string,
): Promise<number> {
  const now = new Date();
  const startUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  ).toISOString();
  const endUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  ).toISOString();

  const { data, error } = await supabaseAdmin
    .from('openrouter_usage_logs')
    .select('billable_cost_usd')
    .eq('user_id', userId)
    .in('source', ['chat', 'smartfeed'])
    .gte('created_at', startUtc)
    .lt('created_at', endUtc);

  if (error) {
    console.error('premium billable usage sum:', error.message);
    return 0;
  }

  return (data ?? []).reduce((sum, row) => sum + Number(row.billable_cost_usd ?? 0), 0);
}

async function insertOpenRouterUsageLogs(
  supabaseAdmin: ReturnType<typeof createClient>,
  userId: string,
  questionId: string | null,
  source: UsageSource,
  rows: OpenRouterUsageLogRow[],
): Promise<void> {
  if (rows.length === 0) return;
  const payload = rows.map((row) => ({
    user_id: userId,
    question_id: questionId,
    source,
    status: row.status,
    app_model: row.app_model,
    openrouter_model: row.openrouter_model ?? null,
    provider: row.provider ?? null,
    generation_id: row.generation_id ?? null,
    prompt_tokens: row.prompt_tokens ?? null,
    completion_tokens: row.completion_tokens ?? null,
    total_tokens: row.total_tokens ?? null,
    cost_usd: row.cost_usd ?? null,
    billable_cost_usd: (row.cost_usd ?? 0) * BILLABLE_COST_MULTIPLIER,
    generation_speed_tps: row.generation_speed_tps ?? null,
    finish_reason: row.finish_reason ?? null,
    api_key_label: row.api_key_label ?? null,
    has_vision: row.has_vision,
    latency_ms: row.latency_ms ?? null,
    error_message: row.error_message ?? null,
  }));
  const { error } = await supabaseAdmin.from('openrouter_usage_logs').insert(payload);
  if (error) {
    console.error('openrouter_usage_logs insert failed:', error.message);
  }

  const successRows = rows.filter(
    (r) =>
      r.status === 'success' &&
      (r.app_model === 'claude' ||
        r.app_model === 'chatgpt' ||
        r.app_model === 'gemini' ||
        r.app_model === 'grok' ||
        r.app_model === 'klencr'),
  );
  if (successRows.length > 0) {
    await Promise.allSettled(
      successRows.map((r) =>
        supabaseAdmin.rpc('increment_user_ai_model_usage', {
          p_user_id: userId,
          p_ai_model: r.app_model,
          p_latency_ms: r.latency_ms ?? 0,
        }),
      ),
    );
  }
}

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  grok: 'Grok',
  klencr: 'klencr',
};

function extractRawProviderMessage(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        return extractRawProviderMessage(parsed);
      }
      return raw.trim() || undefined;
    } catch {
      return raw.trim() || undefined;
    }
  }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  for (const key of ['message', 'error', 'detail', 'details']) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'object' && value !== null) {
      const nested = extractRawProviderMessage(value);
      if (nested) return nested;
    }
  }
  return undefined;
}

function extractOpenRouterErrorMessage(data: unknown, fallback: string): string {
  if (typeof data !== 'object' || data === null) return fallback;
  const root = data as Record<string, unknown>;
  const error = root.error;
  if (typeof error !== 'object' || error === null) {
    return typeof root.message === 'string' ? root.message : fallback;
  }
  const errObj = error as Record<string, unknown>;
  const topMessage = typeof errObj.message === 'string' ? errObj.message : fallback;
  const metadata = errObj.metadata;
  if (typeof metadata !== 'object' || metadata === null) return topMessage;
  const meta = metadata as Record<string, unknown>;
  const provider = typeof meta.provider_name === 'string' ? meta.provider_name : '';
  const rawMessage = extractRawProviderMessage(meta.raw);
  if (rawMessage && rawMessage !== topMessage) {
    return provider ? `[${provider}] ${rawMessage}` : rawMessage;
  }
  return provider && topMessage === 'Provider returned error'
    ? `[${provider}] ${topMessage}`
    : topMessage;
}

/** MIME types OpenRouter vision models accept in image_url payloads. */
const VISION_SUPPORTED_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

const VISION_FETCH_MAX_BYTES = 6 * 1024 * 1024;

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
  if (bytes.length >= 12) {
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (box === 'ftyp') {
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (['heic', 'heix', 'heif', 'mif1', 'msf1', 'avif'].includes(brand)) {
        return 'image/heic';
      }
    }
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

/**
 * Fetches the stored image and returns a data URL with a verified vision-safe MIME.
 * Avoids provider errors from HEIC mislabeled as JPEG or unreachable storage URLs.
 */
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

async function prepareVisionImageUrl(imageUrl: string): Promise<string> {
  let currentUrl = imageUrl;
  let res: Response | null = null;
  for (let hop = 0; hop <= 3; hop++) {
    if (!isSafePublicMediaUrl(currentUrl)) {
      throw new Error('Blocked unsafe media URL');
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
    throw new Error('Image is too large for AI analysis (max 6 MB)');
  }

  const bytes = new Uint8Array(buffer);
  const sniffed = sniffImageMime(bytes);
  const headerMime = normalizeHeaderMime(res.headers.get('content-type'));
  let mime = sniffed ?? headerMime ?? 'image/jpeg';

  if (mime === 'image/heic' || mime === 'image/heif' || mime === 'image/avif') {
    throw new Error(
      'Image format is not supported for AI vision (use JPEG or PNG). Re-upload the photo from the app.',
    );
  }

  if (!VISION_SUPPORTED_MIMES.has(mime)) {
    if (sniffed && VISION_SUPPORTED_MIMES.has(sniffed)) {
      mime = sniffed;
    } else {
      mime = 'image/jpeg';
    }
  }

  const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
  return dataUrl;
}

// ── Pre-upload media moderation (inlined for dashboard deploy) ───────────────

const MODERATION_MODEL =
  (Deno.env.get('OPENROUTER_MODERATION_MODEL') ??
    Deno.env.get('OPENROUTER_GEMINI_MODEL') ??
    'google/gemini-2.0-flash-001').trim();

const MODERATION_MODEL_FALLBACKS = [
  'google/gemini-2.0-flash-001',
  'openai/gpt-4o-mini',
  'google/gemini-2.5-flash',
];

const MEDIA_BLOCKED_MESSAGE =
  'This photo or video cannot be uploaded because it may contain inappropriate content.';

const MODERATION_SYSTEM_PROMPT = `You are a strict content safety classifier for a social media upload filter.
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
        { role: 'system', content: MODERATION_SYSTEM_PROMPT },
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
      return { ok: true, result: { allowed: false, reason: MEDIA_BLOCKED_MESSAGE } };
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
    console.warn('mediaModeration: OPENROUTER_API_KEY missing — allowing upload');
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

async function moderateImageUrlForUpload(
  imageUrl: string,
  apiKey: string,
): Promise<ModerationResult> {
  try {
    const dataUrl = await prepareVisionImageUrl(imageUrl);
    return moderateVisionImageDataUrl(dataUrl, apiKey);
  } catch (e) {
    console.error('mediaModeration fetch error:', e);
    return { allowed: true };
  }
}

function buildOpenRouterUserContent(
  prompt: string,
  visionImageUrl?: string | null,
): string | unknown[] {
  if (!visionImageUrl) return prompt;
  return [
    { type: 'text', text: prompt },
    { type: 'image_url', image_url: { url: visionImageUrl, detail: 'auto' } },
  ];
}

function openRouterExtraBodyParams(openRouterModel: string): Record<string, unknown> {
  if (openRouterModel.startsWith('x-ai/grok')) {
    return { reasoning: { effort: 'none' } };
  }
  return {};
}

type OpenRouterAttemptResult =
  | {
      ok: true;
      text: string;
      modelUsed: string;
      usageLog: OpenRouterUsageLogRow;
    }
  | { ok: false; status: number; message: string; latencyMs?: number };

async function callOpenRouterOnce(
  apiKey: string,
  apiKeyLabel: string,
  appModel: string,
  openRouterModel: string,
  routeModels: string[],
  messages: Array<Record<string, unknown>>,
  hasVision: boolean,
  maxTokens: number,
): Promise<OpenRouterAttemptResult> {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(OPENROUTER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': getOpenRouterReferer(),
        'X-Title': 'klencr',
      },
      body: JSON.stringify({
        model: openRouterModel,
        models: routeModels,
        messages,
        max_tokens: maxTokens,
        ...openRouterExtraBodyParams(openRouterModel),
      }),
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
  } catch (e) {
    const latencyMs = Date.now() - startedAt;
    // Network failure or timeout — status 0 marks it retryable.
    const message =
      e instanceof DOMException && e.name === 'TimeoutError'
        ? `Request timed out after ${ATTEMPT_TIMEOUT_MS / 1000}s`
        : String(e);
    return { ok: false, status: 0, message, latencyMs };
  }

  const latencyMs = Date.now() - startedAt;

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return {
      ok: false,
      status: res.status,
      message: res.statusText || 'Invalid JSON from OpenRouter',
      latencyMs,
    };
  }

  if (!res.ok) {
    const message = extractOpenRouterErrorMessage(data, res.statusText);
    return { ok: false, status: res.status, message, latencyMs };
  }

  const root = data as Record<string, unknown>;
  const choices = root.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return { ok: false, status: res.status, message: 'OpenRouter returned no choices', latencyMs };
  }

  const first = choices[0] as Record<string, unknown>;
  const message = first.message as Record<string, unknown> | undefined;
  const content = message?.content;
  const parsedUsage = parseOpenRouterUsage(root);
  const modelUsed = parsedUsage.openrouterModel ?? openRouterModel;
  const finishReason = typeof first.finish_reason === 'string' ? first.finish_reason : null;
  const completionTokens = parsedUsage.completionTokens;

  if (typeof content === 'string' && content.trim()) {
    return {
      ok: true,
      text: content,
      modelUsed,
      usageLog: {
        status: 'success',
        app_model: appModel,
        openrouter_model: modelUsed,
        provider: providerFromOpenRouterModel(modelUsed),
        generation_id: parsedUsage.generationId,
        prompt_tokens: parsedUsage.promptTokens,
        completion_tokens: completionTokens,
        total_tokens: parsedUsage.totalTokens,
        cost_usd: parsedUsage.costUsd,
        generation_speed_tps: computeGenerationSpeedTps(completionTokens, latencyMs),
        finish_reason: finishReason,
        api_key_label: apiKeyLabel,
        has_vision: hasVision,
        latency_ms: latencyMs,
      },
    };
  }

  return {
    ok: false,
    status: res.status,
    message: extractOpenRouterErrorMessage(data, 'Empty response from model'),
    latencyMs,
  };
}

// ── Unified OpenRouter call for all models ───────────────────────────────────
async function callOpenRouter(
  model: string,
  question: string,
  visionImageUrl?: string | null,
  instruction?: string | null,
  mediaContext?: { isVideo?: boolean; durationSec?: number | null },
  webSearchBlock?: string | null,
  modelTier: ModelTier = 'normal',
  usageSource: UsageSource = 'smartfeed',
): Promise<AiResult> {
  const displayName = MODEL_DISPLAY_NAMES[model] ?? model;
  const hasVision = Boolean(visionImageUrl);
  const keyPool = getOpenRouterApiKeyPool();

  if (keyPool.length === 0) {
    console.warn(`${displayName}: OPENROUTER_API_KEY is not set — using sample response`);
    return { model, text: getSampleResponse(model, question, hasVision) };
  }

  const primarySlug = resolveOpenRouterPrimary(model, modelTier);
  if (!primarySlug) {
    return {
      model,
      text: formatAiAnswerError(GENERIC_AI_ERROR),
      error: GENERIC_AI_ERROR,
    };
  }

  if (model === 'klencr' && hasVision) {
    // Route free klencr vision requests through free vision-capable OpenRouter models
    const klencrVisionSlugs = [
      'google/gemma-3-27b-it:free',
      'qwen/qwen2.5-vl-32b-instruct:free',
    ];
    const durationHint =
      mediaContext?.isVideo &&
      mediaContext.durationSec != null &&
      Number.isFinite(Number(mediaContext.durationSec))
        ? ` (${Math.round(Number(mediaContext.durationSec))}s video clip)`
        : '';
    const vPrompt = mediaContext?.isVideo
      ? `[Attached image is a representative frame from the shared video${durationHint}.]\n\n${question || 'Please analyze this video frame and respond.'}`
      : question || 'Please analyze this image and respond.';
    const maxTokens = maxOutputTokensForSource(usageSource);
    const systemPrompt = buildSystemPrompt(instruction ?? null, webSearchBlock ?? null, usageSource, model);
    const vMessages: Array<Record<string, unknown>> = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: buildOpenRouterUserContent(vPrompt, visionImageUrl) },
    ];
    for (const vSlug of klencrVisionSlugs) {
      const apiKey = pickApiKey(keyPool);
      if (!apiKey) break;
      const attempt = await callOpenRouterOnce(
        apiKey,
        apiKeyLabel(keyPool, apiKey),
        model,
        vSlug,
        klencrVisionSlugs,
        vMessages,
        true,
        maxTokens,
      );
      if (attempt.ok) {
        return { model, text: attempt.text, usageLog: attempt.usageLog };
      }
    }
    // If free vision slugs are temporarily busy and we have text context, still answer from text context
    if (!question.trim()) {
      return {
        model,
        text:
          'klencr 1.0 free vision is busy right now. Pick Gemini, ChatGPT, Claude, or Grok for photo/video analysis, or try again in a moment.',
      };
    }
  }

  const routeModels = resolveRouteModels(model, primarySlug, modelTier);

  try {
    const effectiveVisionUrl = model === 'klencr' ? null : visionImageUrl;
    let prompt = question;
    if (effectiveVisionUrl) {
      if (mediaContext?.isVideo) {
        const durationHint =
          mediaContext.durationSec != null && Number.isFinite(Number(mediaContext.durationSec))
            ? ` The clip is about ${Math.round(Number(mediaContext.durationSec))} seconds.`
            : '';
        prompt = question
          ? `[Attached image is a representative frame from the user's shared video clip.${durationHint}]\n\n${question}`
          : `Please analyze this video clip based on the attached frame.${durationHint} Describe what you see and respond to any question in the caption.`;
      } else {
        prompt =
          question ||
          'Please analyze this image and provide detailed feedback, reactions, and suggestions.';
      }
    }

    const maxTokens = maxOutputTokensForSource(usageSource);
    const systemPrompt = buildSystemPrompt(instruction ?? null, webSearchBlock ?? null, usageSource, model);
    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: buildOpenRouterUserContent(prompt, effectiveVisionUrl) },
    ];

    let lastError = 'Unknown OpenRouter error';
    let lastStatus: number | undefined;
    let lastSlug = primarySlug;
    let lastLatencyMs: number | undefined;
    let lastKeyLabel: string | undefined;

    outer: for (const slug of routeModels) {
      lastSlug = slug;
      for (let attemptNo = 0; attemptNo < MAX_ATTEMPTS_PER_SLUG; attemptNo++) {
        const apiKey = pickApiKey(keyPool);
        if (!apiKey) break outer;

        const keyLabel = apiKeyLabel(keyPool, apiKey);
        if (attemptNo > 0) await sleep(backoffDelay(attemptNo));

        const attempt = await callOpenRouterOnce(
          apiKey,
          keyLabel,
          model,
          slug,
          routeModels,
          messages,
          hasVision,
          maxTokens,
        );
        if (attempt.ok) {
          if (slug !== primarySlug) {
            console.log(`${displayName}: succeeded via fallback model ${slug}`);
          }
          return { model, text: attempt.text, usageLog: attempt.usageLog };
        }

        lastError = attempt.message;
        lastStatus = attempt.status;
        lastLatencyMs = attempt.latencyMs;
        lastKeyLabel = keyLabel;
        console.error(
          `${displayName} (OpenRouter) error [${attempt.status}] model=${slug} attempt=${attemptNo + 1}:`,
          attempt.message,
        );

        // Rate-limited or unauthorized key — cool it down so other requests rotate past it.
        if (attempt.status === 429 || attempt.status === 401) {
          markKeyRateLimited(apiKey);
        }

        // Non-retryable client error (bad request, content policy, ...) — try the next
        // fallback model instead of burning retries on the same payload.
        if (attempt.status >= 400 && attempt.status < 500 && attempt.status !== 429) {
          continue outer;
        }

        // 429 / 5xx / network (status 0) — retry this slug with the next key + backoff.
      }
    }

    const userError = buildUserFacingAiError(displayName, lastStatus, lastError);
    return {
      model,
      text: formatAiAnswerError(userError),
      error: userError,
      usageLog: {
        status: 'error',
        app_model: model,
        openrouter_model: lastSlug,
        provider: providerFromOpenRouterModel(lastSlug),
        api_key_label: lastKeyLabel ?? null,
        has_vision: hasVision,
        latency_ms: lastLatencyMs ?? null,
        error_message: lastError,
      },
    };
  } catch (e) {
    const message = String(e);
    const userError = buildUserFacingAiError(displayName, undefined, message);
    return {
      model,
      text: formatAiAnswerError(userError),
      error: userError,
      usageLog: {
        status: 'error',
        app_model: model,
        openrouter_model: primarySlug,
        provider: providerFromOpenRouterModel(primarySlug),
        has_vision: hasVision,
        error_message: message,
      },
    };
  }
}

// ── Main handler ─────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    console.log('ask-ai function invoked');

    const keyPool = getOpenRouterApiKeyPool();
    if (keyPool.length === 0) {
      console.warn(
        'OPENROUTER_API_KEY is not set. Deploy with: supabase secrets set OPENROUTER_API_KEY=sk-or-v1-...',
      );
    } else {
      console.log(`OpenRouter key pool configured (${keyPool.length} key${keyPool.length > 1 ? 's' : ''})`);
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      console.error('No auth header');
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
      console.error('Auth failed:', authError?.message);
      return new Response(JSON.stringify({ error: `Unauthorized: ${authError?.message ?? 'no user'}` }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('Authenticated user:', user.id);

    const body = await req.json();
    const {
      question,
      imageUrl,
      videoUrl,
      videoThumbnailUrl,
      videoDurationSec,
      models: rawModels,
      instruction: rawInstruction,
      source: rawSource,
      webSearch: rawWebSearch,
      modelTier: rawModelTier,
      rewardedAdCount: rawRewardedAdCount,
      mode: rawMode,
      postId: rawPostId,
      parentCommentId: rawParentCommentId,
    } = body as {
      question: string;
      imageUrl?: string | null;
      videoUrl?: string | null;
      videoThumbnailUrl?: string | null;
      videoDurationSec?: number | null;
      models?: string[];
      instruction?: string | null;
      source?: string | null;
      webSearch?: boolean | null;
      modelTier?: string | null;
      rewardedAdCount?: number | null;
      mode?: string | null;
      postId?: string | null;
      parentCommentId?: string | null;
    };

    const webSearchEnabled = rawWebSearch === true;

    const usageSource = normalizeUsageSource(rawSource);

    const hasVideo = Boolean(videoUrl);
    const hasImage = Boolean(imageUrl);
    const hasMedia = hasImage || hasVideo;
    const visionImageUrl = imageUrl ?? videoThumbnailUrl ?? null;
    const questionText = typeof question === 'string' ? question.trim() : '';

    const VALID_MODELS = new Set(['claude', 'chatgpt', 'gemini', 'grok', 'klencr']);
    const selectedModels = Array.isArray(rawModels)
      ? [...new Set(rawModels.filter((m) => typeof m === 'string' && VALID_MODELS.has(m)))]
      : usageSource === 'chat'
        ? ['klencr']
        : ['claude', 'chatgpt', 'gemini', 'grok'];
    if (selectedModels.length === 0) {
      return new Response(
        JSON.stringify({ error: 'Pick at least one AI model to ask.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (webSearchEnabled && questionText.length < 3) {
      return new Response(
        JSON.stringify({ error: 'Add a longer question to search the web.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Optional extra system prompt slice from client (combined with Flip product context server-side).
    const instruction =
      typeof rawInstruction === 'string' && rawInstruction.trim().length > 0
        ? rawInstruction.trim().slice(0, 2500)
        : null;

    // Server-side profile: premium tier + optional per-user daily caps
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('is_premium, daily_ai_question_limit, daily_video_post_limit')
      .eq('id', user.id)
      .single();

    if (profileError) {
      console.error('users profile fetch:', profileError.message);
    }

    const isPremium = profile?.is_premium ?? false;

    if (rawMode === 'advice_mention') {
      if (!isPremium) {
        return new Response(
          JSON.stringify({ error: 'Mentioning AI in Advices requires klencr Pro.' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const billableUsed = await getPremiumMonthlyBillableUsed(supabaseAdmin, user.id);
      if (billableUsed >= PREMIUM_BILLABLE_LIMIT_USD) {
        return new Response(
          JSON.stringify({
            error:
              'Monthly Pro AI usage limit reached. AI Studio and Smart Feed AI are paused until next month.',
            code: 'premium_ai_limit_exhausted',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const oneMinuteAgoIso = new Date(Date.now() - 60_000).toISOString();
      const { count: recentAiCalls } = await supabaseAdmin
        .from('openrouter_usage_logs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .gte('created_at', oneMinuteAgoIso);
      if ((recentAiCalls ?? 0) >= 12) {
        return new Response(
          JSON.stringify({ error: 'Too many AI requests right now. Please wait a moment.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const targetModel = selectedModels[0] ?? 'claude';
      const mentionPrompt = questionText || 'Give a helpful, concise advice response.';
      const mentionWordCount = mentionPrompt.split(/\s+/).filter(Boolean).length;
      if (mentionWordCount > 500) {
        return new Response(
          JSON.stringify({ error: 'AI mention prompts can be at most 500 words.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      let postContextSummary = '';
      let hasParentReplyTarget = false;
      let mentionVisionUrl: string | null = null;
      let mentionHasVideo = false;
      let mentionVideoDur: number | null = null;

      if (typeof rawPostId === 'string' && rawPostId.trim().length > 0) {
        const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
        const supabaseUser = anonKey
          ? createClient(SUPABASE_URL, anonKey, {
              global: { headers: { Authorization: authHeader } },
            })
          : supabaseAdmin;

        const { data: postRow } = await supabaseUser
          .from('questions')
          .select(
            'id, question_text, image_url, video_url, video_thumbnail_url, video_duration_sec, ai_answers(model_name, answer_text)',
          )
          .eq('id', rawPostId.trim())
          .maybeSingle();

        if (postRow) {
          const pText = typeof postRow.question_text === 'string' ? postRow.question_text.trim() : '';
          mentionHasVideo = Boolean(postRow.video_url);
          mentionVideoDur =
            typeof postRow.video_duration_sec === 'number' ? postRow.video_duration_sec : null;
          const mediaThumb =
            (typeof postRow.image_url === 'string' && postRow.image_url) ||
            (typeof postRow.video_thumbnail_url === 'string' && postRow.video_thumbnail_url) ||
            null;
          if (mediaThumb) {
            try {
              mentionVisionUrl = await prepareVisionImageUrl(mediaThumb);
            } catch {
              mentionVisionUrl = null;
            }
          }
          const existingAnswers = Array.isArray(postRow.ai_answers)
            ? postRow.ai_answers
                .slice(0, 4)
                .map((a: { model_name?: string; answer_text?: string }) =>
                  `${a.model_name ?? 'ai'}: ${(a.answer_text ?? '').slice(0, 280)}`,
                )
                .join('\n')
            : '';

          const { data: adviceRows } = await supabaseUser
            .from('comments')
            .select(
              'id, parent_id, comment_text, created_at, user:users!comments_user_id_fkey(display_name)',
            )
            .eq('post_id', rawPostId.trim())
            .order('created_at', { ascending: false })
            .limit(24);

          const orderedAdvices = Array.isArray(adviceRows) ? [...adviceRows].reverse() : [];
          const parentIdTrimmed =
            typeof rawParentCommentId === 'string' && rawParentCommentId.trim().length > 0
              ? rawParentCommentId.trim()
              : null;

          const formatAdviceLine = (row: {
            id?: string;
            parent_id?: string | null;
            comment_text?: string;
            user?: { display_name?: string | null } | Array<{ display_name?: string | null }> | null;
          }) => {
            const u = Array.isArray(row.user) ? row.user[0] : row.user;
            const author = u?.display_name?.trim() || 'User';
            const prefix = row.parent_id ? '  ↳ Reply' : '• Advice';
            const text = (row.comment_text ?? '').trim().slice(0, 320);
            return `${prefix} by ${author}: ${text}`;
          };

          let targetParentRow = parentIdTrimmed
            ? orderedAdvices.find((r) => r.id === parentIdTrimmed) ?? null
            : null;
          if (parentIdTrimmed && !targetParentRow) {
            const { data: directParent } = await supabaseUser
              .from('comments')
              .select(
                'id, parent_id, comment_text, created_at, user:users!comments_user_id_fkey(display_name)',
              )
              .eq('id', parentIdTrimmed)
              .maybeSingle();
            if (directParent) {
              targetParentRow = directParent;
            }
          }
          hasParentReplyTarget = Boolean(targetParentRow);

          const threadReplies = parentIdTrimmed
            ? orderedAdvices.filter((r) => r.parent_id === parentIdTrimmed)
            : [];
          const otherAdvices = orderedAdvices
            .filter((r) => !parentIdTrimmed || (r.id !== parentIdTrimmed && r.parent_id !== parentIdTrimmed))
            .slice(-14)
            .map(formatAdviceLine)
            .join('\n');

          const targetThreadBlock = targetParentRow
            ? [
                `PRIMARY FOCUS — Target advice you are replying to:\n${formatAdviceLine(targetParentRow)}`,
                threadReplies.length > 0
                  ? `Existing replies in this thread:\n${threadReplies.slice(-6).map(formatAdviceLine).join('\n')}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n')
            : '';

          const mediaNote = mentionHasVideo
            ? `Media attached: Video${mentionVideoDur ? ` (~${Math.round(mentionVideoDur)}s)` : ''} (thumbnail/frame attached if available).`
            : postRow.image_url
              ? 'Media attached: Photo (image attached if available).'
              : '';

          const postDetailBlock = [
            pText ? `Original post text: "${pText}"` : '',
            mediaNote,
            existingAnswers ? `Existing AI responses on this post:\n${existingAnswers}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          postContextSummary = hasParentReplyTarget
            ? [
                targetThreadBlock,
                postDetailBlock ? `SECONDARY CONTEXT — Post detail:\n${postDetailBlock}` : '',
                otherAdvices ? `Other user advices on this post:\n${otherAdvices}` : '',
              ]
                .filter(Boolean)
                .join('\n\n')
            : [
                postDetailBlock,
                otherAdvices ? `Other user advices & replies on this post:\n${otherAdvices}` : '',
              ]
                .filter(Boolean)
                .join('\n\n');
        }
      }

      const mentionInstruction = [
        hasParentReplyTarget
          ? 'You are replying to a specific user advice in the Advices section on behalf of a klencr Pro user who @mentioned you. Make the target advice (and its thread) your PRIMARY focus — respond directly to that advice based on the user prompt. Use the original post detail (text, attached photo or video, existing AI responses) and other advices as SECONDARY supporting context. Write a clear, helpful, concise reply directly for that thread.'
          : 'You are replying in the Advices section of a social post on behalf of a klencr Pro user who @mentioned you. Base your reply on the user prompt, the original post (text, attached photo or video), existing AI responses, and other users’ advices/replies when relevant. Write a clear, helpful, concise advice reply directly for the thread.',
        postContextSummary,
        instruction ?? '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const mentionTier: ModelTier =
        typeof rawModelTier === 'string' && rawModelTier.trim().toLowerCase() === 'latest'
          ? 'latest'
          : 'normal';

      const mentionResult = await callOpenRouter(
        targetModel,
        mentionPrompt,
        mentionVisionUrl,
        mentionInstruction,
        mentionHasVideo
          ? { isVideo: true, durationSec: mentionVideoDur }
          : undefined,
        null,
        mentionTier,
        'smartfeed',
      );
      if (mentionResult.usageLog) {
        const mentionPostId =
          typeof rawPostId === 'string' && rawPostId.trim().length > 0 ? rawPostId.trim() : null;
        await insertOpenRouterUsageLogs(
          supabaseAdmin,
          user.id,
          mentionPostId,
          'smartfeed',
          [mentionResult.usageLog],
        );
      }
      if (mentionResult.error) {
        return new Response(
          JSON.stringify({ error: mentionResult.error }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          model: mentionResult.model,
          answerText: mentionResult.text,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const requestedTier = typeof rawModelTier === 'string' ? rawModelTier.trim().toLowerCase() : 'normal';
    let modelTier: ModelTier = 'normal';
    if (requestedTier === 'latest') {
      if (!isPremium) {
        return new Response(JSON.stringify({ error: 'Latest AI models require klencr Pro.' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      modelTier = 'latest';
    }

    const isSmartfeedNormal = usageSource === 'smartfeed' && modelTier === 'normal';

    if (isSmartfeedNormal && !isPremium) {
      const smartfeedDaily = await getSmartfeedNormalAiDailyQuota(supabaseAdmin, user.id);
      if (smartfeedDaily.limit <= 0) {
        return new Response(
          JSON.stringify({
            error: 'Smart Feed posting with Normal AI is temporarily unavailable.',
            code: 'smartfeed_normal_ai_daily_limit',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      if (smartfeedDaily.used >= smartfeedDaily.limit) {
        return new Response(
          JSON.stringify({
            error: `Normal AI Smart Feed limit reached (${smartfeedDaily.limit} posts/day). Try again tomorrow or switch to Latest AI with klencr Pro.`,
            code: 'smartfeed_normal_ai_daily_limit',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    const overrideRaw = profile?.daily_ai_question_limit;
    const override =
      overrideRaw != null && Number.isFinite(Number(overrideRaw)) ? Math.floor(Number(overrideRaw)) : null;

    if (usageSource === 'chat' && !isPremium) {
      const studioDaily = await getAiStudioDailyQuota(supabaseAdmin, user.id, isPremium, override);
      if (studioDaily.limit <= 0) {
        return new Response(
          JSON.stringify({
            error: 'AI Studio messaging is temporarily unavailable.',
            code: 'ai_studio_daily_message_limit',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      if (studioDaily.used >= studioDaily.limit) {
        const tierHint = isPremium
          ? ''
          : ' Upgrade to klencr Pro for more messages/day.';
        return new Response(
          JSON.stringify({
            error: `AI Studio daily limit reached (${studioDaily.limit} messages/day).${tierHint}`,
            code: 'ai_studio_daily_message_limit',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    if (hasVideo && !isPremium && !isSmartfeedNormal) {
      return new Response(JSON.stringify({ error: 'Video posts require klencr Pro.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rewardedAdCount =
      rawRewardedAdCount != null && Number.isFinite(Number(rawRewardedAdCount))
        ? Math.max(0, Math.floor(Number(rawRewardedAdCount)))
        : 0;

    if (REWARDED_ADS_REQUIRED_FOR_MEDIA_AI && !isPremium && hasMedia) {
      if (rewardedAdCount < selectedModels.length) {
        const adWord = selectedModels.length === 1 ? 'ad' : 'ads';
        return new Response(
          JSON.stringify({
            error: `View ${selectedModels.length} interstitial ${adWord} to unlock AI responses for media uploads.`,
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    if (hasVideo && !isSmartfeedNormal) {
      const duration =
        videoDurationSec != null && Number.isFinite(Number(videoDurationSec))
          ? Number(videoDurationSec)
          : null;
      if (duration != null && duration > VIDEO_MAX_DURATION_SEC) {
        return new Response(
          JSON.stringify({ error: 'Video must be 5 minutes or less.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const now = new Date();
      const startUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
      ).toISOString();

      const videoOverrideRaw = profile?.daily_video_post_limit;
      const videoOverride =
        videoOverrideRaw != null && Number.isFinite(Number(videoOverrideRaw))
          ? Math.floor(Number(videoOverrideRaw))
          : null;
      if (!isPremium && videoOverride != null && videoOverride >= 0) {
        const { count: videosToday, error: videoCountErr } = await supabaseAdmin
          .from('questions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .not('video_url', 'is', null)
          .gte('created_at', startUtc);

        if (videoCountErr) {
          console.error('video quota count:', videoCountErr.message);
        } else {
          const dailyVideoLimit = Math.min(videoOverride, 999);
          if ((videosToday ?? 0) >= dailyVideoLimit) {
            return new Response(
              JSON.stringify({
                error: `Daily video limit reached (${dailyVideoLimit}/day). Try again tomorrow.`,
              }),
              { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
            );
          }
        }
      }
    }

    let dailyLimit = isPremium ? 5 : 1;
    if (override != null && override >= 0) {
      dailyLimit = Math.min(override, 999);
    }

    // Daily limit (text-only); skipped for Smart Feed Normal AI (dedicated daily cap) and AI Studio (dedicated daily cap).
    const skipDailyForImage =
      TESTING_UNLIMITED_IMAGE_QUOTA && Boolean(imageUrl || videoThumbnailUrl);
    if (!isSmartfeedNormal && usageSource !== 'chat' && !skipDailyForImage) {
      try {
        const { data: dailyCount } = await supabaseAdmin.rpc('get_daily_question_count', {
          p_user_id: user.id,
        });
        const used = dailyCount ?? 0;
        if (used >= dailyLimit) {
          console.warn('Daily AI quota:', {
            userId: user.id,
            used,
            dailyLimit,
            overrideRaw,
            isPremium,
          });
          const tierHint =
            override != null
              ? ''
              : isPremium
                ? ''
                : ' Upgrade to Premium for more questions/day (unless an admin sets a custom limit).';
          return new Response(
            JSON.stringify({
              error: `Daily limit reached (${dailyLimit}/day).${tierHint}`,
            }),
            { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      } catch {
        // RPC missing — allow the request through (fail open for now)
      }
    } else {
      console.log('Daily quota skipped (image + testing mode)');
    }

    if (
      isPremium &&
      (usageSource === 'chat' || usageSource === 'smartfeed')
    ) {
      const billableUsed = await getPremiumMonthlyBillableUsed(supabaseAdmin, user.id);
      if (billableUsed >= PREMIUM_BILLABLE_LIMIT_USD) {
        return new Response(
          JSON.stringify({
            error:
              'Monthly Pro AI usage limit reached. AI Studio and Smart Feed AI are paused until next month.',
            code: 'premium_ai_limit_exhausted',
          }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const oneMinuteAgoIso = new Date(Date.now() - 60_000).toISOString();
      const { count: recentAiCalls } = await supabaseAdmin
        .from('openrouter_usage_logs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .gte('created_at', oneMinuteAgoIso);
      if ((recentAiCalls ?? 0) >= 12) {
        return new Response(
          JSON.stringify({ error: 'Too many AI requests right now. Please wait a moment.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    // Sanitize text
    const sanitized = (question ?? '')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .trim();

    let preparedVisionUrl: string | null = null;
    if (visionImageUrl) {
      try {
        preparedVisionUrl = await prepareVisionImageUrl(visionImageUrl);
        console.log('Vision image prepared for OpenRouter (data URL)');
      } catch (visionErr) {
        const visionMessage = visionErr instanceof Error ? visionErr.message : String(visionErr);
        console.error('Vision image preparation failed:', visionMessage);
        return new Response(
          JSON.stringify({ error: sanitizeClientFacingApiError(visionMessage) }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const modKey = pickApiKey(keyPool) ?? keyPool[0] ?? '';
      const moderation = await moderateVisionImageDataUrl(preparedVisionUrl, modKey);
      if (!moderation.allowed) {
        return new Response(JSON.stringify({ error: moderation.reason }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Insert via RPC — runs pure SQL in Postgres, bypasses PostgREST stale schema
    // cache on `questions` when `image_url` was added after API started.
    const defaultPrompt = hasVideo ? '(Video analysis)' : '(Image analysis)';
    const { data: newQuestionId, error: insertError } = await supabaseAdmin.rpc(
      'create_question_for_ai',
      {
        p_user_id: user.id,
        p_question_text: sanitized || defaultPrompt,
        p_image_url: imageUrl ?? null,
        p_video_url: videoUrl ?? null,
        p_video_thumbnail_url: videoThumbnailUrl ?? null,
        p_video_duration_sec: videoDurationSec ?? null,
        p_ask_source: usageSource,
        p_ai_model_tier: modelTier,
      },
    );

    if (insertError || !newQuestionId) {
      console.error('Insert failed:', insertError?.message);
      return new Response(
        JSON.stringify({ error: `Failed to create question: ${insertError?.message ?? 'unknown'}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
    console.log('Question created:', newQuestionId);

    let webSearchBlock: string | null = null;
    if (webSearchEnabled) {
      try {
        webSearchBlock = await fetchWebSearchContext(questionText || sanitized);
        console.log('Web search completed for ask-ai');
      } catch (searchErr) {
        const searchMessage = searchErr instanceof Error ? searchErr.message : String(searchErr);
        console.error('Web search failed:', searchMessage);
        return new Response(JSON.stringify({ error: GENERIC_AI_UNAVAILABLE }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Call only the selected AI models in parallel via OpenRouter.
    const results = await Promise.allSettled(
      selectedModels.map((m) =>
        callOpenRouter(m, sanitized, preparedVisionUrl, instruction, {
          isVideo: hasVideo,
          durationSec: videoDurationSec ?? null,
        }, webSearchBlock, modelTier, usageSource),
      ),
    );

    const answers = results.map((r, i) => {
      if (r.status === 'fulfilled') return r.value;
      const model = selectedModels[i] ?? 'unknown';
      return {
        model,
        text: formatAiAnswerError(GENERIC_AI_ERROR),
        error: GENERIC_AI_ERROR,
      };
    });

    const modelSlugs: Record<string, string> = {};
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const slug = r.value.usageLog?.openrouter_model;
      if (slug && r.value.model !== 'unknown') {
        modelSlugs[r.value.model] = slug;
      }
    }

    const answerInserts = answers
      .filter((a) => a.model !== 'unknown')
      .map((a) => ({
        question_id: newQuestionId,
        model_name: a.model,
        answer_text: sanitizeAiResponseText(a.text),
      }));

    await supabaseAdmin.from('ai_answers').insert(answerInserts);

    const usageLogs = results
      .filter((r): r is PromiseFulfilledResult<AiResult> => r.status === 'fulfilled')
      .map((r) => r.value.usageLog)
      .filter((row): row is OpenRouterUsageLogRow => Boolean(row));

    await insertOpenRouterUsageLogs(supabaseAdmin, user.id, newQuestionId, usageSource, usageLogs);

    return new Response(
      JSON.stringify({ questionId: newQuestionId, modelSlugs }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (e) {
    console.error('Unhandled error:', String(e));
    return new Response(JSON.stringify({ error: GENERIC_AI_ERROR }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
