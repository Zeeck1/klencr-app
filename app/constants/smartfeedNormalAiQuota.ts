/** Defaults must match `056_smartfeed_normal_ai_daily_limit.sql` / `app_settings`. */
export const SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT = 3;

export type SmartfeedNormalAiQuota = {
  used: number;
  limit: number;
  /** Always 1 (UTC calendar day). Kept for API compatibility. */
  window_days: number;
  remaining: number;
};

export function defaultSmartfeedNormalAiQuota(): SmartfeedNormalAiQuota {
  return {
    used: 0,
    limit: SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT,
    window_days: 1,
    remaining: SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT,
  };
}

export function formatSmartfeedNormalAiQuotaLabel(quota: SmartfeedNormalAiQuota): string {
  const { used, limit, remaining } = quota;
  if (limit <= 0) {
    return 'Normal AI · posting paused today';
  }
  if (remaining <= 0) {
    return `Normal AI · ${used} of ${limit} posts today · none left`;
  }
  return `Normal AI · ${used} of ${limit} posts today · ${remaining} left`;
}

/** @deprecated Use SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT */
export const SMARTFEED_NORMAL_AI_WEEKLY_POST_LIMIT = SMARTFEED_NORMAL_AI_DAILY_POST_LIMIT;
