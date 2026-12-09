import type { AiModelName } from '../types/models';

/** Shared AI vendor marks — import via `AiModelLogo` for theme-safe rendering. */
export const AI_MODEL_LOGO_SOURCES: Record<AiModelName, number> = {
  claude: require('../../assets/images/Claude_logo.png'),
  chatgpt: require('../../assets/images/ChatGPT_logo.png'),
  gemini: require('../../assets/images/Gemini_logo.png'),
  grok: require('../../assets/images/Grok_logo.png'),
  klencr: require('../../assets/images/Flip-logo-nobg.png'),
};

/** Light pad keeps dark marks (e.g. Grok) readable in dark mode. */
export function getAiModelLogoBackdrop(isDark: boolean): string {
  return isDark ? '#FFFFFF' : '#FFFFFF';
}

export function getAiModelLogoBorderColor(isDark: boolean): string {
  return isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.1)';
}

export function getAiModelLogoShadow(isDark: boolean) {
  return isDark
    ? {
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
      }
    : {
        shadowColor: '#0F172A',
        shadowOpacity: 0.08,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
      };
}
