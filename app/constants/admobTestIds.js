/** klencr production AdMob IDs (iOS). */
const PRODUCTION_IOS_APP_ID = 'ca-app-pub-6801968430862626~4113608583';
const PRODUCTION_INTERSTITIAL_IOS = 'ca-app-pub-6801968430862626/6049094094';

/** Google sample IDs — used for beta test-mode ad requests (shows "Test Ad"). */
const GOOGLE_TEST_ANDROID_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
const GOOGLE_TEST_IOS_APP_ID = 'ca-app-pub-3940256099942544~1458002511';
const GOOGLE_TEST_INTERSTITIAL_ANDROID = 'ca-app-pub-3940256099942544/1033173712';
const GOOGLE_TEST_INTERSTITIAL_IOS = 'ca-app-pub-3940256099942544/4411468910';

function envOrFallback(name, fallback) {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

module.exports = {
  PRODUCTION_IOS_APP_ID,
  PRODUCTION_INTERSTITIAL_IOS,
  GOOGLE_TEST_ANDROID_APP_ID,
  GOOGLE_TEST_IOS_APP_ID,
  GOOGLE_TEST_INTERSTITIAL_ANDROID,
  GOOGLE_TEST_INTERSTITIAL_IOS,
  /** Native plugin: your real iOS AdMob app id. */
  get IOS_APP_ID() {
    return envOrFallback('EXPO_PUBLIC_ADMOB_IOS_APP_ID', PRODUCTION_IOS_APP_ID);
  },
  /** Native plugin: Android stays on Google test app id until you add a production one. */
  get ANDROID_APP_ID() {
    return envOrFallback('EXPO_PUBLIC_ADMOB_ANDROID_APP_ID', GOOGLE_TEST_ANDROID_APP_ID);
  },
};
