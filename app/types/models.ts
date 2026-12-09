import type { User } from './database';
import type { ThemeColors } from '../constants/theme';
import type { AiModelTier } from '../constants/aiModelTier';
import { getModelTierDisplayName } from '../constants/aiModelTier';
import { PREMIUM_DAILY_VIDEO_LIMIT, VIDEO_MAX_DURATION_LABEL } from '../constants/video';
import { APP_NAME } from '../constants/appBranding';

export type AiModelName = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'klencr';

export const AI_MODEL_ORDER: AiModelName[] = ['claude', 'chatgpt', 'gemini', 'grok'];

/** AI Studio model picker order (includes klencr 1.0 alongside third-party models). */
export const AI_STUDIO_MODEL: AiModelName = 'klencr';
export const AI_STUDIO_MODEL_LABEL = 'klencr 1.0';
export const AI_STUDIO_DEFAULT_MODEL: AiModelName = 'gemini';
export const AI_STUDIO_MODEL_ORDER: AiModelName[] = [
  'chatgpt',
  'claude',
  'gemini',
  'grok',
  'klencr',
];

/** Short brand label shown on model pickers and Smart Feed chips (e.g. Claude, ChatGPT). */
export const MODEL_BRAND: Record<AiModelName, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  grok: 'Grok',
  klencr: 'klencr',
};

export interface AiModelConfig {
  name: AiModelName;
  displayName: string;
  color: string;
  backgroundColor: string;
  icon: string;
}

/** User-facing model ids (routing keys remain `AiModelName` in API / DB). Match edge `ask-ai` defaults where applicable. */
export const AI_MODELS: Record<AiModelName, AiModelConfig> = {
  claude: {
    name: 'claude',
    displayName: 'Sonnet 4.6',
    color: '#D97706',
    backgroundColor: '#FEF3C7',
    icon: 'claude',
  },
  chatgpt: {
    name: 'chatgpt',
    displayName: 'GPT-4o',
    color: '#10A37F',
    backgroundColor: '#D1FAE5',
    icon: 'chatgpt',
  },
  gemini: {
    name: 'gemini',
    displayName: 'Gemini 2.5 Flash',
    color: '#4285F4',
    backgroundColor: '#DBEAFE',
    icon: 'gemini',
  },
  grok: {
    name: 'grok',
    displayName: 'Grok 4.3',
    color: '#1D1D1F',
    backgroundColor: '#F3F4F6',
    icon: 'grok',
  },
  klencr: {
    name: 'klencr',
    displayName: AI_STUDIO_MODEL_LABEL,
    color: '#6C5CE7',
    backgroundColor: '#EDE9FE',
    icon: 'klencr',
  },
};

/** Theme-aware accent color (fixes Grok `#1D1D1F` on dark backgrounds). */
export function getModelAccent(model: AiModelName, colors: ThemeColors): string {
  switch (model) {
    case 'claude':
      return colors.claude;
    case 'chatgpt':
      return colors.chatgpt;
    case 'gemini':
      return colors.gemini;
    case 'grok':
      return colors.grok;
    case 'klencr':
      return colors.primary;
  }
}

/** Theme-aware badge / chip background for a model. */
export function getModelAccentBg(model: AiModelName, colors: ThemeColors): string {
  switch (model) {
    case 'claude':
      return colors.claudeBg;
    case 'chatgpt':
      return colors.chatgptBg;
    case 'gemini':
      return colors.geminiBg;
    case 'grok':
      return colors.grokBg;
    case 'klencr':
      return colors.primary + '22';
  }
}

/** Human label from a concrete OpenRouter slug (e.g. `openai/gpt-4o` → `GPT-4o`). */
export function formatOpenRouterModelLabel(model: AiModelName, slug: string): string {
  const tail = slug.replace(/^~/, '').split('/').pop() ?? slug;
  switch (model) {
    case 'chatgpt': {
      const m = tail.match(/gpt[-.]?([\d.]+(?:-[\w]+)?)/i);
      if (m) return `GPT-${m[1]}`;
      if (/^gpt/i.test(tail)) return tail.replace(/^gpt/i, 'GPT');
      return tail.replace(/-/g, ' ');
    }
    case 'claude': {
      const cleaned = tail.replace(/^claude-?/i, '').replace(/-/g, ' ');
      if (!cleaned) return 'Claude Sonnet';
      const titled = cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
      return titled.toLowerCase().includes('sonnet') ? `Claude ${titled}` : `Claude Sonnet ${titled}`;
    }
    case 'gemini': {
      const cleaned = tail.replace(/^gemini-?/i, '').replace(/-/g, ' ');
      return cleaned ? `Gemini ${cleaned}` : 'Gemini Flash';
    }
    case 'grok': {
      const cleaned = tail.replace(/^grok-?/i, '').replace(/-/g, ' ');
      return cleaned ? `Grok ${cleaned}` : 'Grok';
    }
    case 'klencr':
      return AI_STUDIO_MODEL_LABEL;
  }
}

/** Label shown on model badges in the UI. */
export function getAnswerModelLabel(
  model: AiModelName,
  opts?: {
    openrouterModelId?: string | null;
    modelSlug?: string | null;
    tier?: AiModelTier;
  },
): string {
  const slug = opts?.openrouterModelId ?? opts?.modelSlug;
  if (slug) {
    return formatOpenRouterModelLabel(model, slug);
  }
  if (opts?.tier) {
    return getModelTierDisplayName(model, opts.tier);
  }
  if (model === AI_STUDIO_MODEL) {
    return AI_STUDIO_MODEL_LABEL;
  }
  return AI_MODELS[model].displayName;
}

export type ReactionType = 'funny' | 'smart' | 'god';

export interface ReactionConfig {
  type: ReactionType;
  emoji: string;
  label: string;
}

export const REACTIONS: ReactionConfig[] = [
  { type: 'funny', emoji: '😄', label: 'Funny' },
  { type: 'smart', emoji: '🧠', label: 'Smart' },
  { type: 'god', emoji: '🔥', label: 'God' },
];

export function reactionEmoji(type: ReactionType | string | null | undefined): string {
  return REACTIONS.find((r) => r.type === type)?.emoji ?? '';
}

export const FREE_TIER_LIMIT = 1;
export const PREMIUM_TIER_LIMIT = 5;
/** Must match `users_daily_ai_question_limit_range` in Postgres. */
export const MAX_DAILY_AI_QUESTION_LIMIT = 999;
/** Must match `users_daily_video_post_limit_range` in Postgres. */
export const MAX_DAILY_VIDEO_POST_LIMIT = 999;
export const PREMIUM_PRICE_MONTHLY = 10;

/** Effective daily AI question quota (tier default unless `daily_ai_question_limit` is set). */
export function getEffectiveDailyAiQuestionLimit(
  user: Pick<User, 'is_premium' | 'daily_ai_question_limit'> | null | undefined,
): number {
  if (!user) return FREE_TIER_LIMIT;
  const o = user.daily_ai_question_limit;
  if (o != null && Number.isFinite(o)) {
    const n = Math.floor(Number(o));
    if (n >= 0) return Math.min(n, MAX_DAILY_AI_QUESTION_LIMIT);
  }
  return user.is_premium ? PREMIUM_TIER_LIMIT : FREE_TIER_LIMIT;
}

/** Effective daily video post quota (Pro default unless `daily_video_post_limit` is set). */
export function getEffectiveDailyVideoPostLimit(
  user: Pick<User, 'is_premium' | 'daily_video_post_limit'> | null | undefined,
): number {
  if (!user?.is_premium) return 0;
  const o = user.daily_video_post_limit;
  if (o != null && Number.isFinite(o)) {
    const n = Math.floor(Number(o));
    if (n >= 0) return Math.min(n, MAX_DAILY_VIDEO_POST_LIMIT);
  }
  return PREMIUM_DAILY_VIDEO_LIMIT;
}

export interface PremiumFeatureLine {
  title: string;
  description: string;
  /** Ionicons glyph name */
  icon: string;
}

/** Copy for premium upsell modal and marketing surfaces */
export const PREMIUM_FEATURES: PremiumFeatureLine[] = [
  {
    title: `${PREMIUM_TIER_LIMIT} questions per day`,
    description: `Free plan includes ${FREE_TIER_LIMIT} per day — Pro unlocks more.`,
    icon: 'chatbubbles-outline',
  },
  {
    title: 'Video posts in your feed',
    description: `Up to ${PREMIUM_DAILY_VIDEO_LIMIT} clips per day, ${VIDEO_MAX_DURATION_LABEL} each — with playback in the feed.`,
    icon: 'videocam-outline',
  },
  {
    title: 'Latest AI models',
    description: 'Choose flagship models (GPT-4.1, Opus 4, Gemini Pro) in AI Studio and posts.',
    icon: 'sparkles-outline',
  },
  {
    title: 'Priority AI responses',
    description: 'Your questions are handled with higher priority in the queue.',
    icon: 'flash-outline',
  },
  {
    title: `Support ${APP_NAME}`,
    description: 'Helps us improve models, reliability, and new features.',
    icon: 'heart-outline',
  },
  {
    title: 'Pro blue mark',
    description: 'A verified-style badge next to your name across posts, chat, and profiles.',
    icon: 'checkmark-circle-outline',
  },
];
