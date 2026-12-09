import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AiModelName } from '../types/models';

export type AiModelTier = 'normal' | 'latest';

export const AI_MODEL_TIER_ORDER: AiModelTier[] = ['normal', 'latest'];

export const AI_MODEL_TIER_META: Record<
  AiModelTier,
  { title: string; subtitle: string; icon: 'flash-outline' | 'sparkles-outline' }
> = {
  normal: {
    title: 'Normal AI',
    subtitle: 'Fast, balanced models',
    icon: 'flash-outline',
  },
  latest: {
    title: 'Latest AI',
    subtitle: 'Newest flagship models',
    icon: 'sparkles-outline',
  },
};

/** User-facing version labels per tier (must stay in sync with edge `ask-ai` defaults). */
export const AI_MODEL_TIER_DISPLAY: Record<AiModelTier, Record<AiModelName, string>> = {
  normal: {
    claude: 'Sonnet 4.6',
    chatgpt: 'GPT-4o',
    gemini: 'Gemini 2.5 Flash',
    grok: 'Grok 4.3',
    klencr: 'klencr 1.0',
  },
  latest: {
    claude: 'Opus 4',
    chatgpt: 'GPT-4.1',
    gemini: 'Gemini 2.5 Pro',
    grok: 'Grok 4.3',
    klencr: 'klencr 1.0',
  },
};

const STORAGE_KEY = '@flip/ai-model-tier';

export function getModelTierDisplayName(model: AiModelName, tier: AiModelTier): string {
  return AI_MODEL_TIER_DISPLAY[tier][model];
}

export async function loadAiModelTierPreference(): Promise<AiModelTier> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw === 'latest' ? 'latest' : 'normal';
  } catch {
    return 'normal';
  }
}

export async function saveAiModelTierPreference(tier: AiModelTier): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, tier);
  } catch {
    // ignore persistence failures
  }
}
