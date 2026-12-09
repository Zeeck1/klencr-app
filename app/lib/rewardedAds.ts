import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { getInterstitialAdUnitId, isAdMobTestMode } from '../constants/rewardedAds';

/** `earned` = one interstitial was viewed through to close (counts toward upload). */
export type WatchRewardedAdResult = 'earned' | 'dismissed' | 'failed' | 'unavailable';

type MobileAdsInstance = {
  initialize: () => Promise<unknown>;
  setRequestConfiguration: (config: { testDeviceIdentifiers?: string[] }) => Promise<void>;
};

type AdsModule = {
  default: () => MobileAdsInstance;
  InterstitialAd: {
    createForAdRequest: (
      unitId: string,
      options?: Record<string, unknown>,
    ) => {
      load: () => void;
      show: () => Promise<void>;
      loaded: boolean;
      addAdEventListener: (type: string, listener: (...args: unknown[]) => void) => () => void;
    };
  };
  AdEventType: { LOADED: string; CLOSED: string; ERROR: string; OPENED?: string };
};

let initPromise: Promise<void> | null = null;

function loadAdsModule(): AdsModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-google-mobile-ads') as AdsModule;
  } catch {
    return null;
  }
}

/** Native interstitial ads require a dev/production build — not Expo Go. */
export function isRewardedAdsAvailable(): boolean {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  return loadAdsModule() != null;
}

function parseTestDeviceIds(): string[] {
  const raw = process.env.EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS?.trim();
  const fromEnv = raw
    ? raw.split(',').map((id) => id.trim()).filter(Boolean)
    : [];
  return ['EMULATOR', 'SIMULATOR', ...fromEnv];
}

async function ensureAdsInitialized(): Promise<boolean> {
  const mod = loadAdsModule();
  if (!mod) return false;
  if (!initPromise) {
    initPromise = (async () => {
      const mobileAds = mod.default();
      if (isAdMobTestMode()) {
        try {
          await mobileAds.setRequestConfiguration({
            testDeviceIdentifiers: parseTestDeviceIds(),
          });
        } catch {
          // Non-fatal — test interstitial units still show "Test Ad" in beta.
        }
      }
      await mobileAds.initialize();
    })()
      .then(() => undefined)
      .catch(() => undefined);
  }
  await initPromise;
  return true;
}

function interstitialUnitId(): string {
  return getInterstitialAdUnitId(Platform.OS === 'ios' ? 'ios' : 'android');
}

/**
 * Show one interstitial ad. Returns `earned` when the user closes the ad after it was displayed.
 */
export async function watchRewardedAd(): Promise<WatchRewardedAdResult> {
  const mod = loadAdsModule();
  if (!mod) return 'unavailable';

  const ready = await ensureAdsInitialized();
  if (!ready) return 'unavailable';

  const { InterstitialAd, AdEventType } = mod;
  const ad = InterstitialAd.createForAdRequest(interstitialUnitId());

  return new Promise((resolve) => {
    let settled = false;
    let adDisplayed = false;
    const unsubscribers: Array<() => void> = [];

    const finish = (result: WatchRewardedAdResult) => {
      if (settled) return;
      settled = true;
      for (const unsub of unsubscribers) unsub();
      resolve(result);
    };

    unsubscribers.push(
      ad.addAdEventListener(AdEventType.LOADED, () => {
        void ad
          .show()
          .then(() => {
            adDisplayed = true;
          })
          .catch(() => finish('failed'));
      }),
    );

    if (AdEventType.OPENED) {
      unsubscribers.push(
        ad.addAdEventListener(AdEventType.OPENED, () => {
          adDisplayed = true;
        }),
      );
    }

    unsubscribers.push(
      ad.addAdEventListener(AdEventType.CLOSED, () => {
        finish(adDisplayed ? 'earned' : 'dismissed');
      }),
    );

    unsubscribers.push(
      ad.addAdEventListener(AdEventType.ERROR, () => {
        finish('failed');
      }),
    );

    ad.load();

    setTimeout(() => finish('failed'), 120_000);
  });
}

export async function watchRewardedAds(
  count: number,
  onProgress?: (watched: number, total: number) => void,
): Promise<number> {
  const total = Math.max(0, count);
  if (total === 0) return 0;

  let watched = 0;
  onProgress?.(0, total);

  for (let i = 0; i < total; i += 1) {
    const result = await watchRewardedAd();
    if (result !== 'earned') break;
    watched += 1;
    onProgress?.(watched, total);
  }

  return watched;
}

export { isAdMobTestMode };
