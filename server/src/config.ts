import 'dotenv/config';

function required(name: string): string {
  const value = (process.env[name] ?? '').trim();
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  serperApiKey: required('SERPER_API_KEY'),
  webSearchApiSecret: required('WEB_SEARCH_API_SECRET'),
  corsOrigins: (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  defaultResultCount: Math.min(Math.max(Number(process.env.SERPER_DEFAULT_NUM ?? 8), 1), 20),
};
