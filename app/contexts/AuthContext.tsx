import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Platform } from 'react-native';
import * as ExpoLinking from 'expo-linking';
import { supabase } from '../lib/supabase';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import type { User } from '../types/database';
import type { Session } from '@supabase/supabase-js';
import {
  getOAuthRedirectUrl,
  completeOAuthFromUrl,
  waitForOAuthSession,
} from '../lib/oauthSession';
import {
  getGoogleSignInErrorMessage,
  isNativeGoogleSignInConfigured,
  signInWithGoogleNative,
} from '../lib/googleSignIn';
import { unregisterAllPushTokensForUser } from '../lib/pushNotifications';
import { saveLastUsedAccountFromSession } from '../lib/lastUsedAccount';

WebBrowser.maybeCompleteAuthSession();

/** Safely dismiss an auth browser session only on platforms that support it (iOS/web). */
function safeDismissAuthSession() {
  if (Platform.OS === 'android') return;
  try {
    WebBrowser.dismissAuthSession();
  } catch {
    // Ignore when no browser session is active.
  }
}

/** Open OAuth in a browser tab without breaking Android deep-link return into Expo Go / dev builds. */
async function openOAuthSession(authUrl: string, redirectUrl: string) {
  if (Platform.OS === 'android') {
    await WebBrowser.warmUpAsync().catch(() => { });
  }
  try {
    return await WebBrowser.openAuthSessionAsync(
      authUrl,
      redirectUrl,
      Platform.OS === 'ios' ? { preferEphemeralSession: false } : undefined,
    );
  } finally {
    if (Platform.OS === 'android') {
      await WebBrowser.coolDownAsync().catch(() => { });
    }
  }
}

/** Finish OAuth after the browser closes — handles Android `dismiss` cleanly without false errors. */
async function finishOAuthBrowserFlow(
  result: WebBrowser.WebBrowserAuthSessionResult,
  redirectUrl: string,
): Promise<void> {
  if (result.type === 'success' && result.url) {
    await completeOAuthFromUrl(result.url);
  }

  // On Android, Chrome Custom Tab may return `dismiss` slightly before the deep-link
  // listener finishes setting the Supabase session.
  const hasSession = await waitForOAuthSession(Platform.OS === 'android' ? 4000 : 2500);
  if (hasSession) return;

  // On Android, closing the browser tab manually resolves as `dismiss` (never `cancel`).
  if (result.type === 'cancel' || result.type === 'dismiss') {
    return;
  }

  throw new Error(
    `Sign-in did not return a session for ${redirectUrl}. Please try again.`,
  );
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  /** True only during the very first session check at app startup */
  initializing: boolean;
  /** True while a sign-in/sign-out request is in-flight */
  authLoading: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: (opts?: { preferDirect?: boolean; loginHintEmail?: string | null }) => Promise<void>;
  signInWithApple: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  initializing: true,
  authLoading: false,
  signInWithEmail: async () => { },
  signUpWithEmail: async () => { },
  signInWithGoogle: async () => { },
  signInWithApple: async () => { },
  signOut: async () => { },
  refreshUser: async () => { },
});

function buildFallbackUser(s: Session): User {
  const meta = s.user.user_metadata ?? {};
  return {
    id: s.user.id,
    email: s.user.email ?? '',
    display_name:
      meta.full_name ?? meta.name ?? meta.preferred_username ?? s.user.email?.split('@')[0] ?? 'User',
    avatar_url: meta.avatar_url ?? meta.picture ?? null,
    background_avatar_url: null,
    is_premium: false,
    daily_ai_question_limit: null,
    daily_video_post_limit: null,
    incoming_messages_disabled: false,
    follow_lists_hidden: false,
    saved_posts_hidden: false,
    created_at: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const isMounted = useRef(true);
  const authLoadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (authLoadingTimeoutRef.current) {
        clearTimeout(authLoadingTimeoutRef.current);
      }
    };
  }, []);

  const clearAuthLoadingSafetyTimeout = useCallback(() => {
    if (authLoadingTimeoutRef.current) {
      clearTimeout(authLoadingTimeoutRef.current);
      authLoadingTimeoutRef.current = null;
    }
  }, []);

  const stopAuthLoading = useCallback(() => {
    clearAuthLoadingSafetyTimeout();
    if (isMounted.current) setAuthLoading(false);
  }, [clearAuthLoadingSafetyTimeout]);

  const safeSetUser = useCallback((u: User | null) => {
    if (isMounted.current) setUser(u);
  }, []);

  // Upsert the public.users row from session metadata if missing, then return it
  const resolveProfile = useCallback(async (s: Session): Promise<User> => {
    const fallback = buildFallbackUser(s);

    try {
      // Try reading first (cheaper than upsert)
      const { data: existing } = await supabase
        .from('users')
        .select('*')
        .eq('id', s.user.id)
        .single();

      if (existing) return existing as User;
    } catch { /* row not found — create below */ }

    try {
      const { data: created } = await supabase
        .from('users')
        .upsert(
          { id: fallback.id, email: fallback.email, display_name: fallback.display_name, avatar_url: fallback.avatar_url },
          { onConflict: 'id', ignoreDuplicates: false },
        )
        .select('*')
        .single();

      if (created) return created as User;
    } catch { /* fall through to fallback */ }

    return fallback;
  }, []);

  useEffect(() => {
    // One-time startup: check existing session
    supabase.auth.getSession().then(async ({ data: { session: s } }) => {
      if (!isMounted.current) return;
      setSession(s);
      if (s) {
        const profile = await resolveProfile(s);
        safeSetUser(profile);
        void saveLastUsedAccountFromSession(s, profile);
      }
      setInitializing(false);
    });

    // Listen for all subsequent auth events
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, s) => {
        if (!isMounted.current) return;

        // INITIAL_SESSION is handled by getSession() above
        if (event === 'INITIAL_SESSION') return;

        setSession(s);

        if (s) {
          // As soon as a session arrives (e.g. from OAuth), make sure we aren't
          // still showing a spinner, and dismiss any lingering browser session on iOS/web.
          safeDismissAuthSession();
          stopAuthLoading();
          // If we already have a profile for this exact user, skip re-fetching
          // to avoid triggering unnecessary re-renders in consumers.
          setUser((currentUser) => {
            if (currentUser?.id === s.user.id) return currentUser;
            // Use session metadata immediately so navigation never sits on a null
            // user (spinner) while postgres profile loads — important for Android OAuth.
            resolveProfile(s).then((profile) => {
              if (isMounted.current) setUser(profile);
              void saveLastUsedAccountFromSession(s, profile);
            });
            return buildFallbackUser(s);
          });
        } else {
          safeSetUser(null);
        }
      },
    );

    // If an OAuth provider redirected back via deep link (common on Android
    // where Chrome Custom Tab hands the URL straight to the app), pick it up
    // and finish the sign-in here rather than waiting on `openAuthSessionAsync`.
    const handleIncomingUrl = async (url: string | null) => {
      if (!url) return;
      try {
        const handled = await completeOAuthFromUrl(url);
        if (handled) {
          safeDismissAuthSession();
        }
      } catch (err) {
        if (__DEV__) {
          console.warn('[OAuth] deep link handling failed:', err);
        }
      }
    };

    ExpoLinking.getInitialURL().then(handleIncomingUrl);
    const linkingSub = ExpoLinking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url);
    });

    return () => {
      subscription.unsubscribe();
      linkingSub.remove();
    };
  }, [resolveProfile, safeSetUser, stopAuthLoading]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) Alert.alert('Sign In Error', error.message);
      // onAuthStateChange(SIGNED_IN) fires and resolves the profile
    } finally {
      stopAuthLoading();
    }
  }, [stopAuthLoading]);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) Alert.alert('Sign Up Error', error.message);
      else Alert.alert('Check your email', 'We sent you a confirmation link.');
    } finally {
      stopAuthLoading();
    }
  }, [stopAuthLoading]);

  const signInWithGoogle = useCallback(async (opts?: { preferDirect?: boolean; loginHintEmail?: string | null }) => {
    setAuthLoading(true);
    clearAuthLoadingSafetyTimeout();
    authLoadingTimeoutRef.current = setTimeout(() => {
      if (!isMounted.current) return;
      setAuthLoading(false);
    }, 60_000);

    try {
      if (isNativeGoogleSignInConfigured()) {
        const result = await signInWithGoogleNative(opts);
        if (result === 'cancelled') return;
        return;
      }

      const redirectUrl = getOAuthRedirectUrl();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true,
          queryParams: opts?.loginHintEmail ? { login_hint: opts.loginHintEmail } : undefined,
        },
      });
      if (error) throw error;

      if (data.url) {
        const result = await openOAuthSession(data.url, redirectUrl);
        await finishOAuthBrowserFlow(result, redirectUrl);
      }
    } catch (err: unknown) {
      const message = getGoogleSignInErrorMessage(err);
      if (message === 'Sign in cancelled') return;
      Alert.alert('Google Sign In Error', message);
    } finally {
      stopAuthLoading();
    }
  }, [clearAuthLoadingSafetyTimeout, stopAuthLoading]);

  const signInWithApple = useCallback(async () => {
    setAuthLoading(true);
    clearAuthLoadingSafetyTimeout();
    authLoadingTimeoutRef.current = setTimeout(() => {
      if (!isMounted.current) return;
      setAuthLoading(false);
    }, 60_000);

    try {
      if (Platform.OS === 'ios') {
        const available = await AppleAuthentication.isAvailableAsync();
        if (!available) {
          throw new Error('Sign in with Apple is not available on this device.');
        }

        const nonce = Math.random().toString(36).substring(2, 18);
        const hashedNonce = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          nonce,
        );
        const credential = await AppleAuthentication.signInAsync({
          requestedScopes: [
            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
            AppleAuthentication.AppleAuthenticationScope.EMAIL,
          ],
          nonce: hashedNonce,
        });

        if (!credential.identityToken) {
          throw new Error('No identity token received from Apple.');
        }

        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
          nonce,
        });
        if (error) throw error;

        // Apple only provides the user's name on the first authorization.
        if (credential.fullName && data.user) {
          const given = credential.fullName.givenName?.trim() ?? '';
          const family = credential.fullName.familyName?.trim() ?? '';
          const fullName = [given, family].filter(Boolean).join(' ').trim();
          if (fullName) {
            await supabase.auth.updateUser({
              data: {
                full_name: fullName,
                given_name: given || undefined,
                family_name: family || undefined,
              },
            });
            await supabase
              .from('users')
              .update({ display_name: fullName })
              .eq('id', data.user.id);
          }
        }
        return;
      }

      // Android / other platforms: Supabase Apple OAuth in browser
      const redirectUrl = getOAuthRedirectUrl();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'apple',
        options: { redirectTo: redirectUrl, skipBrowserRedirect: true },
      });
      if (error) throw error;

      if (data.url) {
        const result = await openOAuthSession(data.url, redirectUrl);
        await finishOAuthBrowserFlow(result, redirectUrl);
      }
    } catch (err: unknown) {
      const e = err as { code?: string; message?: string };
      if (e.code !== 'ERR_REQUEST_CANCELED') {
        Alert.alert('Apple Sign In Error', e.message ?? 'Sign in failed');
      }
    } finally {
      stopAuthLoading();
    }
  }, [clearAuthLoadingSafetyTimeout, stopAuthLoading]);

  const signOut = useCallback(async () => {
    setAuthLoading(true);
    try {
      const userId = user?.id;
      if (userId) {
        await unregisterAllPushTokensForUser(userId);
      }
      await supabase.auth.signOut();
    } finally {
      // onAuthStateChange(SIGNED_OUT) clears session/user, but also do it here as safety net
      if (isMounted.current) {
        setSession(null);
        setUser(null);
      }
      stopAuthLoading();
    }
  }, [stopAuthLoading, user?.id]);

  const refreshUser = useCallback(async () => {
    if (session) {
      const profile = await resolveProfile(session);
      safeSetUser(profile);
    }
  }, [session, resolveProfile, safeSetUser]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        initializing,
        authLoading,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signInWithApple,
        signOut,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
