import { Platform } from 'react-native';
import admobTestIds from './admobTestIds.js';

export const ADMOB_PRODUCTION_IOS_APP_ID = admobTestIds.PRODUCTION_IOS_APP_ID;
export const ADMOB_PRODUCTION_INTERSTITIAL_IOS = admobTestIds.PRODUCTION_INTERSTITIAL_IOS;

export const ADMOB_TEST_ANDROID_APP_ID = admobTestIds.GOOGLE_TEST_ANDROID_APP_ID;
export const ADMOB_TEST_IOS_APP_ID = admobTestIds.GOOGLE_TEST_IOS_APP_ID;
export const ADMOB_TEST_INTERSTITIAL_ANDROID = admobTestIds.GOOGLE_TEST_INTERSTITIAL_ANDROID;
export const ADMOB_TEST_INTERSTITIAL_IOS = admobTestIds.GOOGLE_TEST_INTERSTITIAL_IOS;

/** @deprecated Use ADMOB_TEST_* interstitial constants */
export const ADMOB_TEST_REWARDED_ANDROID = ADMOB_TEST_INTERSTITIAL_ANDROID;
/** @deprecated Use ADMOB_TEST_* interstitial constants */
export const ADMOB_TEST_REWARDED_IOS = ADMOB_TEST_INTERSTITIAL_IOS;

/**
 * Beta default: ON — uses Google test interstitial units (shows "Test Ad") while your
 * real AdMob App ID is registered natively. Set EXPO_PUBLIC_ADMOB_TEST_MODE=false for live ads.
 */
export function isAdMobTestMode(): boolean {
  const env = process.env.EXPO_PUBLIC_ADMOB_TEST_MODE?.trim().toLowerCase();
  if (env === 'false' || env === '0' || env === 'no') return false;
  return true;
}

export function getProductionInterstitialAdUnitId(platform: 'ios' | 'android'): string {
  const env =
    platform === 'ios'
      ? process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_IOS
      : process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ANDROID;
  const trimmed = env?.trim();
  if (trimmed) return trimmed;
  if (platform === 'ios') return ADMOB_PRODUCTION_INTERSTITIAL_IOS;
  return ADMOB_TEST_INTERSTITIAL_ANDROID;
}

/** Test mode → Google test units. Live mode → your production interstitial units. */
export function getInterstitialAdUnitId(platform: 'ios' | 'android'): string {
  if (isAdMobTestMode()) {
    return platform === 'ios' ? ADMOB_TEST_INTERSTITIAL_IOS : ADMOB_TEST_INTERSTITIAL_ANDROID;
  }
  return getProductionInterstitialAdUnitId(platform);
}

/**
 * When true, free users must watch interstitial ads before AI asks with photo/video.
 * Set to false to skip ads for now; flip back on when monetization is ready.
 */
export const REWARDED_ADS_REQUIRED_FOR_MEDIA_AI = false;

/** @deprecated Alias for getInterstitialAdUnitId */
export function getRewardedAdUnitId(platform: 'ios' | 'android'): string {
  return getInterstitialAdUnitId(platform);
}

export function getActiveInterstitialAdUnitId(): string {
  return getInterstitialAdUnitId(Platform.OS === 'ios' ? 'ios' : 'android');
}

/** @deprecated Use isAdMobTestMode */
export function isRewardedAdsBetaMode(): boolean {
  return isAdMobTestMode();
}

export function rewardedAdsRequiredCount(selectedModelCount: number): number {
  return Math.max(0, selectedModelCount);
}

export function rewardedAdsGateCopy(required: number): string {
  const testNote = isAdMobTestMode() ? ' Test ads are shown in beta.' : '';
  if (required <= 1) {
    return `View 1 ad to unlock your selected AI response.${testNote}`;
  }
  return `View ${required} ads — 1 ad per selected AI model.${testNote}`;
}
