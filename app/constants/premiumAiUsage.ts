/** Premium AI Studio + Smart Feed monthly billable cap (cost_usd × 2). Must match ask-ai + migration 042. */
export const PREMIUM_AI_BILLABLE_LIMIT_USD = 15;
export const PREMIUM_AI_BILLABLE_MULTIPLIER = 2;

export function computeBillableCostUsd(costUsd: number | null | undefined): number {
  return (costUsd ?? 0) * PREMIUM_AI_BILLABLE_MULTIPLIER;
}

export function percentOfMonthlyLimit(billableUsd: number): number {
  if (PREMIUM_AI_BILLABLE_LIMIT_USD <= 0) return 0;
  return Math.min(100, Math.max(0, (billableUsd / PREMIUM_AI_BILLABLE_LIMIT_USD) * 100));
}

export function formatUsagePercent(value: number): string {
  if (value <= 0) return '0%';
  if (value >= 10) return `${Math.round(value)}%`;
  if (value >= 1) return `${value.toFixed(1)}%`;
  return `${value.toFixed(2)}%`;
}

/** Display small USD amounts from OpenRouter / billable usage. */
export function formatBillableUsd(value: number): string {
  if (value <= 0) return '$0.00';
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(4)}`;
}

export type PremiumAiUsageStatus = 'available' | 'warning' | 'exhausted';

export function getPremiumAiUsageStatus(percentUsed: number, isExhausted: boolean): PremiumAiUsageStatus {
  if (isExhausted || percentUsed >= 100) return 'exhausted';
  if (percentUsed >= 80) return 'warning';
  return 'available';
}

export function premiumAiUsageStatusLabel(status: PremiumAiUsageStatus): string {
  if (status === 'exhausted') return 'Paused';
  if (status === 'warning') return 'Nearly full';
  return 'Available';
}
