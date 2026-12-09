/** Southeast Asia monthly boundaries (Asia/Bangkok, UTC+7, no DST). */
const LEADERBOARD_OFFSET_MS = 7 * 60 * 60 * 1000;

/** First instant of the next calendar month in Southeast Asia time. */
export function getLeaderboardPeriodEnd(from = new Date()): Date {
  const zoned = new Date(from.getTime() + LEADERBOARD_OFFSET_MS);
  const year = zoned.getUTCFullYear();
  const month = zoned.getUTCMonth();
  return new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - LEADERBOARD_OFFSET_MS);
}

export type LeaderboardCountdown = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

export function getLeaderboardCountdown(nowMs = Date.now()): LeaderboardCountdown {
  const totalSeconds = Math.max(
    0,
    Math.floor((getLeaderboardPeriodEnd(new Date(nowMs)).getTime() - nowMs) / 1000),
  );
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds };
}

export function formatCountdownSegment(value: number): string {
  return String(value).padStart(2, '0');
}
