import { useCallback, useState } from 'react';
import { getAnswerModelLabel, type AiModelName } from '../types/models';
import type { AiModelTier } from '../constants/aiModelTier';

/** Resolves display labels for AI models (OpenRouter slug when available). */
export function useAiModelLabels(_isPremium: boolean, tier: AiModelTier = 'normal') {
  const [slugs, setSlugs] = useState<Partial<Record<AiModelName, string>>>({});

  const mergeSlugs = useCallback((next: Partial<Record<AiModelName, string>>) => {
    setSlugs((prev) => ({ ...prev, ...next }));
  }, []);

  const labelFor = useCallback(
    (model: AiModelName, openrouterModelId?: string | null) =>
      getAnswerModelLabel(model, {
        openrouterModelId,
        modelSlug: slugs[model],
        tier,
      }),
    [slugs, tier],
  );

  return { labelFor, slugs, mergeSlugs };
}
