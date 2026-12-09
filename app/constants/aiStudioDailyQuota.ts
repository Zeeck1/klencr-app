/** Default must match `055_ai_studio_free_daily_message_limit.sql` / `app_settings`. */
export const AI_STUDIO_FREE_DAILY_MESSAGE_LIMIT = 5;

export type AiStudioDailyQuota = {
  used: number;
  limit: number;
  remaining: number;
  is_premium: boolean;
};

export function defaultAiStudioDailyQuota(isPremium = false): AiStudioDailyQuota {
  const limit = isPremium ? 5 : AI_STUDIO_FREE_DAILY_MESSAGE_LIMIT;
  return {
    used: 0,
    limit,
    remaining: limit,
    is_premium: isPremium,
  };
}

export function formatAiStudioDailyQuotaLabel(quota: AiStudioDailyQuota): string {
  const { used, limit, remaining } = quota;
  if (limit <= 0) {
    return 'AI Studio · messaging paused today';
  }
  if (remaining <= 0) {
    return `AI Studio · ${used} of ${limit} messages today · none left`;
  }
  return `AI Studio · ${used} of ${limit} messages today · ${remaining} left`;
}
