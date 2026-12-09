import { NativeModules, Platform } from 'react-native';
import { supabase } from './supabase';

export type SuggestedGoogleAccount = {
  email: string;
  name: string | null;
};

type GoogleSignInModule = typeof import('@react-native-google-signin/google-signin');

let configured = false;
let moduleLoadAttempted = false;
let googleSignInModule: GoogleSignInModule | null = null;

function getWebClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';
}

function getIosClientId(): string | undefined {
  const value = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  return value || undefined;
}

/** True when the native Google Sign-In module is compiled into this app binary. */
export function isGoogleSignInNativeAvailable(): boolean {
  return !!NativeModules.RNGoogleSignin;
}

function loadGoogleSignInModule(): GoogleSignInModule | null {
  if (moduleLoadAttempted) return googleSignInModule;
  moduleLoadAttempted = true;

  if (!isGoogleSignInNativeAvailable()) {
    googleSignInModule = null;
    return null;
  }

  try {
    googleSignInModule = require('@react-native-google-signin/google-signin') as GoogleSignInModule;
  } catch {
    googleSignInModule = null;
  }

  return googleSignInModule;
}

export function isNativeGoogleSignInConfigured(): boolean {
  return getWebClientId().length > 0 && isGoogleSignInNativeAvailable();
}

function ensureConfigured(): boolean {
  const mod = loadGoogleSignInModule();
  if (!mod || configured) return !!mod && isNativeGoogleSignInConfigured();

  const webClientId = getWebClientId();
  if (!webClientId) return false;

  mod.GoogleSignin.configure({
    webClientId,
    iosClientId: getIosClientId(),
    offlineAccess: false,
  });
  configured = true;
  return true;
}

export async function loadSuggestedGoogleAccount(): Promise<SuggestedGoogleAccount | null> {
  if (!ensureConfigured()) return null;

  const mod = loadGoogleSignInModule();
  if (!mod) return null;

  try {
    if (Platform.OS === 'android') {
      await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false });
    }

    const current = mod.GoogleSignin.getCurrentUser();
    if (current?.user?.email) {
      return { email: current.user.email, name: current.user.name };
    }

    if (mod.GoogleSignin.hasPreviousSignIn()) {
      const silent = await mod.GoogleSignin.signInSilently();
      if (mod.isSuccessResponse(silent) && silent.data.user.email) {
        return { email: silent.data.user.email, name: silent.data.user.name };
      }
    }
  } catch {
    // No saved Google account on this device yet.
  }

  return null;
}

export async function signInWithGoogleNative(opts?: {
  preferDirect?: boolean;
  loginHintEmail?: string | null;
}): Promise<'cancelled' | 'success'> {
  if (!ensureConfigured()) {
    throw new Error(
      'Native Google Sign-In is unavailable in this build. Rebuild the app with expo run:android / expo run:ios, or use Continue with Google (browser).',
    );
  }

  const mod = loadGoogleSignInModule();
  if (!mod) {
    throw new Error('Native Google Sign-In module is not installed in this build.');
  }

  if (Platform.OS === 'android') {
    await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }

  let idToken: string | null = null;

  // When signing back into the last used account, try silent sign-in first to skip the picker UI.
  if (opts?.preferDirect && (mod.GoogleSignin.hasPreviousSignIn() || mod.GoogleSignin.getCurrentUser())) {
    try {
      const silent = await mod.GoogleSignin.signInSilently();
      if (silent.type === 'success' && silent.data) {
        const hint = opts.loginHintEmail?.trim().toLowerCase();
        const picked = silent.data.user.email?.trim().toLowerCase();
        if (!hint || !picked || hint === picked) {
          idToken = silent.data.idToken;
          if (!idToken) {
            const tokens = await mod.GoogleSignin.getTokens();
            idToken = tokens.idToken;
          }
        }
      }
    } catch {
      // Fall back to interactive picker if silent token refresh fails.
      idToken = null;
    }
  }

  if (!idToken) {
    const response = await mod.GoogleSignin.signIn();
    if (!mod.isSuccessResponse(response)) {
      return 'cancelled';
    }

    idToken = response.data.idToken;
    if (!idToken) {
      const tokens = await mod.GoogleSignin.getTokens();
      idToken = tokens.idToken;
    }
  }

  if (!idToken) {
    throw new Error('Google did not return a sign-in token. Try again or use email sign-in.');
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;

  return 'success';
}

export function getGoogleSignInErrorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    if (code === '12501' || code === '-5') {
      return 'Sign in cancelled';
    }
    if (code === '12502') {
      return 'Google sign-in is already in progress';
    }
    if (code === '12503' || code === '2') {
      return 'Google Play Services is not available on this device';
    }
  }

  return err instanceof Error ? err.message : 'Google sign-in failed';
}
