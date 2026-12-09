import * as Linking from 'expo-linking';
import { supabase } from './supabase';

/** Redirect URL registered with Supabase for Google / Apple OAuth. */
export function getOAuthRedirectUrl(): string {
  return Linking.createURL('auth/callback');
}

function looksLikeOAuthCallback(url: string): boolean {
  return (
    url.includes('auth/callback') ||
    url.includes('access_token=') ||
    url.includes('code=') ||
    url.includes('error=') ||
    url.includes('error_description=')
  );
}

/**
 * Extract both `?query` and `#hash` params reliably across `exp://`, `flip://`, and `https://` URLs.
 */
function parseOAuthParams(url: string): { params: Record<string, string>; errorCode: string | null } {
  const params: Record<string, string> = {};

  const hashIdx = url.indexOf('#');
  const beforeHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const hashPart = hashIdx >= 0 ? url.slice(hashIdx + 1) : '';
  const queryIdx = beforeHash.indexOf('?');
  const queryPart = queryIdx >= 0 ? beforeHash.slice(queryIdx + 1) : '';

  for (const segment of [queryPart, hashPart]) {
    if (!segment) continue;
    for (const pair of segment.split('&')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      try {
        const key = decodeURIComponent(pair.slice(0, eqIdx));
        const val = decodeURIComponent(pair.slice(eqIdx + 1).replace(/\+/g, ' '));
        params[key] = val;
      } catch {
        const key = pair.slice(0, eqIdx);
        const val = pair.slice(eqIdx + 1);
        params[key] = val;
      }
    }
  }

  const errorCode = typeof params.errorCode === 'string' ? params.errorCode : null;
  return { params, errorCode };
}

let inFlightOAuth: { url: string; promise: Promise<boolean> } | null = null;

async function completeOAuthFromUrlInternal(url: string): Promise<boolean> {
  if (!looksLikeOAuthCallback(url)) return false;

  const { data: { session: existing } } = await supabase.auth.getSession();
  if (existing) return true;

  const { params, errorCode } = parseOAuthParams(url);
  if (errorCode) {
    throw new Error(errorCode);
  }

  const oauthError =
    (typeof params.error_description === 'string' ? params.error_description : null) ??
    (typeof params.error === 'string' ? params.error : null);
  if (oauthError) {
    throw new Error(oauthError);
  }

  const accessToken =
    typeof params.access_token === 'string' ? params.access_token : undefined;
  const refreshToken =
    typeof params.refresh_token === 'string' ? params.refresh_token : undefined;
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return true;
  }

  const code = typeof params.code === 'string' ? params.code : undefined;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return true;
  }

  return false;
}

/**
 * Parse Supabase OAuth callback URL and establish a session.
 * Deduplicates concurrent calls from both `Linking` and `WebBrowser.openAuthSessionAsync`.
 * Handles PKCE (`?code=`) and implicit (`#access_token=`) flows.
 */
export async function completeOAuthFromUrl(url: string): Promise<boolean> {
  if (inFlightOAuth && inFlightOAuth.url === url) {
    return inFlightOAuth.promise;
  }

  const promise = completeOAuthFromUrlInternal(url).finally(() => {
    if (inFlightOAuth?.promise === promise) {
      inFlightOAuth = null;
    }
  });
  inFlightOAuth = { url, promise };
  return promise;
}

/** Wait until Supabase session exists (resolves immediately on auth state change or polling). */
export async function waitForOAuthSession(timeoutMs = 5000): Promise<boolean> {
  const { data: { session: initial } } = await supabase.auth.getSession();
  if (initial) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      if (pollTimer) clearInterval(pollTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      subscription.unsubscribe();
      resolve(value);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish(true);
    });

    pollTimer = setInterval(() => {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) finish(true);
      }).catch(() => { });
    }, 150);

    timeoutTimer = setTimeout(() => finish(false), timeoutMs);
  });
}
