/** Keep in sync with supabase/functions/ask-ai/index.ts */
export const AI_ANSWER_ERROR_PREFIX = '⟦ai-error⟧';

export const GENERIC_AI_BUSY = "We're a bit busy right now. Please try again in a moment.";
export const GENERIC_AI_UNAVAILABLE =
  'This feature is temporarily unavailable. Please try again shortly.';
export const GENERIC_AI_ERROR = 'Something went wrong. Please try again.';

const PROVIDER_LEAK_RE =
  /openrouter|openinference|gpt-oss-\d+b(?::free)?|rate-limited upstream|add your own key|provider returned error|invalid json from openrouter|unknown model:/i;

const MODEL_SLUG_RE =
  /\b(?:openai|anthropic|google|meta-llama|x-ai|mistralai|deepseek|qwen)\/[a-z0-9._-]+(?::free)?\b/i;

const SERVICE_ERROR_RE =
  /failed to get response|could(?:n't| not) respond right now|is temporarily unavailable|is busy right now/i;

/** User-facing copy we intentionally return from ask-ai (quotas, auth, validation). */
const KNOWN_APP_ERROR_RES: RegExp[] = [
  /^not authenticated$/i,
  /^pick at least one ai model/i,
  /^add a (?:longer question|caption)/i,
  /^latest ai models require klencr pro/i,
  /^video posts require klencr pro/i,
  /^video must be \d+ minutes or less/i,
  /^daily (?:video )?limit reached/i,
  /^view \d+ interstitial/i,
  /^this photo or video cannot be uploaded/i,
  /^we could not verify this media/i,
  /^image format is not supported/i,
  /^klencr 1\.0 does not support photo or video analysis/i,
  /^missing auth token$/i,
  /^unauthorized:/i,
  /^could not prepare this video/i,
  /^something went wrong\. please try again\.$/i,
  /^we're a bit busy right now/i,
  /^this feature is temporarily unavailable/i,
  /^timed out waiting for response/i,
  /^could not share to smart feed/i,
];

export function classifyAiServiceError(text: string): string {
  const lower = text.toLowerCase();
  if (/rate-limit|rate limit|\b429\b|busy right now/i.test(lower)) return GENERIC_AI_BUSY;
  if (/temporarily unavailable|upstream|\b502\b|\b503\b|\b504\b|overloaded/i.test(lower)) {
    return GENERIC_AI_UNAVAILABLE;
  }
  return GENERIC_AI_ERROR;
}

export function isKnownAppErrorMessage(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  return KNOWN_APP_ERROR_RES.some((re) => re.test(trimmed));
}

export function containsProviderOrModelLeak(text: string): boolean {
  if (!text?.trim()) return false;
  return PROVIDER_LEAK_RE.test(text) || MODEL_SLUG_RE.test(text);
}

export function isLeakedProviderError(text: string): boolean {
  if (!text?.trim()) return false;
  if (containsProviderOrModelLeak(text)) return true;
  const lower = text.toLowerCase();
  return lower.includes('temporarily unavailable') && (lower.includes('upstream') || text.includes('['));
}

export function isAiServiceErrorContent(text: string): boolean {
  if (!text?.trim()) return false;
  if (text.startsWith(AI_ANSWER_ERROR_PREFIX)) return true;
  if (isLeakedProviderError(text)) return true;
  if (SERVICE_ERROR_RE.test(text)) return true;
  if (/^failed to get response\.?$/i.test(text.trim())) return true;
  return false;
}

export function sanitizeClientErrorMessage(message: string): string {
  if (!message?.trim()) return GENERIC_AI_ERROR;
  const trimmed = message.trim();
  if (isKnownAppErrorMessage(trimmed)) return trimmed;
  if (trimmed.startsWith(AI_ANSWER_ERROR_PREFIX)) {
    return trimmed.slice(AI_ANSWER_ERROR_PREFIX.length);
  }
  if (isAiServiceErrorContent(trimmed) || containsProviderOrModelLeak(trimmed)) {
    return classifyAiServiceError(trimmed);
  }
  return trimmed;
}

/** @deprecated Use sanitizeClientErrorMessage */
export const sanitizeClientAiErrorMessage = sanitizeClientErrorMessage;

export type AiAnswerDisplay = {
  content: string;
  isServiceError: boolean;
  serviceErrorMessage: string;
};

/** Parses stored ai_answers.answer_text for rendering anywhere in the app. */
export function parseStoredAiAnswer(text: string): { kind: 'ok' | 'error'; text: string } {
  const trimmed = text ?? '';
  if (trimmed.startsWith(AI_ANSWER_ERROR_PREFIX)) {
    return {
      kind: 'error',
      text: classifyAiServiceError(trimmed.slice(AI_ANSWER_ERROR_PREFIX.length)),
    };
  }
  if (isAiServiceErrorContent(trimmed)) {
    return { kind: 'error', text: classifyAiServiceError(trimmed) };
  }
  return { kind: 'ok', text: trimmed };
}

export function resolveAiAnswerDisplay(text: string): AiAnswerDisplay {
  const parsed = parseStoredAiAnswer(text ?? '');
  if (parsed.kind === 'error') {
    return { content: '', isServiceError: true, serviceErrorMessage: parsed.text };
  }
  return { content: parsed.text, isServiceError: false, serviceErrorMessage: '' };
}
