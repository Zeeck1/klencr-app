import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import type { User } from '../types/database';

const LAST_USED_ACCOUNT_KEY = '@flip_last_used_account_v1';

export type LastUsedAuthProvider = 'google' | 'apple' | 'email';

export type LastUsedAccount = {
  provider: LastUsedAuthProvider;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

/** Normalizes Supabase `app_metadata.provider` to one of the supported sign-in providers. */
export function normalizeAuthProvider(rawProvider: unknown): LastUsedAuthProvider {
  const value = typeof rawProvider === 'string' ? rawProvider.trim().toLowerCase() : '';
  if (value === 'google') return 'google';
  if (value === 'apple') return 'apple';
  return 'email';
}

export async function saveLastUsedAccountFromSession(
  session: Session,
  profile?: User | null,
): Promise<void> {
  try {
    const provider = normalizeAuthProvider(session.user.app_metadata?.provider);
    const email = profile?.email ?? session.user.email ?? null;
    const metaName =
      (session.user.user_metadata?.full_name as string | undefined) ??
      (session.user.user_metadata?.name as string | undefined) ??
      null;
    const displayName = profile?.display_name ?? metaName;
    const avatarUrl = profile?.avatar_url ?? (session.user.user_metadata?.avatar_url as string | undefined) ?? null;

    const payload: LastUsedAccount = {
      provider,
      email,
      displayName,
      avatarUrl,
    };
    await AsyncStorage.setItem(LAST_USED_ACCOUNT_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage write failures */
  }
}

export async function loadLastUsedAccount(): Promise<LastUsedAccount | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_USED_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastUsedAccount> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const provider = normalizeAuthProvider(parsed.provider);
    return {
      provider,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : null,
    };
  } catch {
    return null;
  }
}
