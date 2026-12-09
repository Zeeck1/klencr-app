import { Platform } from 'react-native';
import { Audio } from './expoAvCompat';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { resetVideoAudioModeCache } from './videoPrefetch';

/** iOS AVAudioSession values — inlined so Expo Go never loads expo-speech-recognition at import time. */
const IOS_SPEECH_AUDIO_CATEGORY = {
  category: 'playAndRecord',
  categoryOptions: ['defaultToSpeaker', 'allowBluetooth'],
  mode: 'measurement',
} as const;

export type SpeechInputListeners = {
  onInterim: (transcript: string) => void;
  onFinal: (transcript: string) => void;
  onEnd: () => void;
  onError: (message: string) => void;
};

type PermissionResult = {
  granted: boolean;
  restricted?: boolean;
  status?: string;
};

type SpeechModule = {
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: () => Promise<PermissionResult>;
    start: (options: Record<string, unknown>) => void;
    stop: () => void;
    abort: () => void;
    addListener: (event: string, cb: (payload: any) => void) => () => void;
    isRecognitionAvailable?: () => boolean;
    getStateAsync?: () => Promise<'inactive' | 'starting' | 'recognizing' | 'stopping'>;
  };
};

let activeUnsubs: Array<() => void> = [];
let speechSessionActive = false;
let pendingEndRestore: Promise<void> | null = null;
let nativeSpeechChecked = false;
let nativeSpeechAvailable = false;

function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

/** Native speech recognition requires a dev/production build — not Expo Go. */
export function isAiStudioSpeechInputAvailable(): boolean {
  if (isExpoGo()) return false;
  const mod = loadSpeechModule();
  if (!mod) return false;
  try {
    return mod.ExpoSpeechRecognitionModule.isRecognitionAvailable?.() === true;
  } catch {
    return false;
  }
}

function loadSpeechModule(): SpeechModule | null {
  if (isExpoGo()) return null;
  if (nativeSpeechChecked && !nativeSpeechAvailable) return null;

  try {
    // Lazy require — must not import expo-speech-recognition at file top (breaks Expo Go).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-speech-recognition') as SpeechModule;
    nativeSpeechAvailable = true;
    nativeSpeechChecked = true;
    return mod;
  } catch {
    nativeSpeechChecked = true;
    nativeSpeechAvailable = false;
    return null;
  }
}

async function prepareAudioSessionForSpeech(): Promise<void> {
  resetVideoAudioModeCache();
  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    shouldDuckAndroid: true,
    playThroughEarpieceAndroid: false,
  });
}

async function restoreAudioSessionAfterSpeech(): Promise<void> {
  if (pendingEndRestore) return pendingEndRestore;

  pendingEndRestore = (async () => {
    speechSessionActive = false;
    resetVideoAudioModeCache();
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });
    } catch {
      // Non-fatal — Smart Feed will reconfigure on next video play.
    }
  })().finally(() => {
    pendingEndRestore = null;
  });

  return pendingEndRestore;
}

function cleanupSpeechListeners() {
  for (const unsub of activeUnsubs) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  activeUnsubs = [];
}

function finishSpeechSession(listeners: SpeechInputListeners, errorMessage?: string) {
  cleanupSpeechListeners();
  void restoreAudioSessionAfterSpeech();
  if (errorMessage) listeners.onError(errorMessage);
  listeners.onEnd();
}

export function mergeVoiceTranscript(base: string, spoken: string): string {
  const trimmedBase = base.trimEnd();
  const trimmedSpoken = spoken.trim();
  if (!trimmedSpoken) return trimmedBase;
  if (!trimmedBase) return trimmedSpoken;
  return `${trimmedBase} ${trimmedSpoken}`;
}

async function ensureSpeechRecognizerIdle(mod: SpeechModule): Promise<void> {
  const state = await mod.ExpoSpeechRecognitionModule.getStateAsync?.().catch(() => 'inactive' as const);
  if (state && state !== 'inactive') {
    try {
      mod.ExpoSpeechRecognitionModule.abort();
    } catch {
      // ignore
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

export async function startAiStudioSpeechInput(
  listeners: SpeechInputListeners,
): Promise<'started' | 'denied' | 'unavailable'> {
  const mod = loadSpeechModule();
  if (!mod) return 'unavailable';

  if (!isAiStudioSpeechInputAvailable()) return 'unavailable';

  cleanupSpeechListeners();
  await restoreAudioSessionAfterSpeech();

  try {
    const perm = await mod.ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (perm.restricted) return 'unavailable';
    if (!perm.granted) return 'denied';

    await ensureSpeechRecognizerIdle(mod);
    await prepareAudioSessionForSpeech();

    const { ExpoSpeechRecognitionModule } = mod;

    activeUnsubs.push(
      ExpoSpeechRecognitionModule.addListener('result', (event) => {
        try {
          const transcript = String(event?.results?.[0]?.transcript ?? '').trim();
          if (!transcript) return;
          if (event?.isFinal) listeners.onFinal(transcript);
          else listeners.onInterim(transcript);
        } catch {
          // ignore malformed native payloads
        }
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        cleanupSpeechListeners();
        void restoreAudioSessionAfterSpeech();
        listeners.onEnd();
      }),
      ExpoSpeechRecognitionModule.addListener('error', (event) => {
        if (event?.error === 'aborted') {
          cleanupSpeechListeners();
          void restoreAudioSessionAfterSpeech();
          listeners.onEnd();
          return;
        }
        finishSpeechSession(
          listeners,
          'Could not capture speech. Please try again.',
        );
      }),
    );

    ExpoSpeechRecognitionModule.start({
      lang: Platform.OS === 'ios' ? 'en-US' : 'en-US',
      interimResults: true,
      continuous: false,
      addsPunctuation: true,
      iosCategory: { ...IOS_SPEECH_AUDIO_CATEGORY },
      iosVoiceProcessingEnabled: true,
    });

    speechSessionActive = true;
    return 'started';
  } catch (err) {
    console.warn('[speech] start failed:', err);
    cleanupSpeechListeners();
    await restoreAudioSessionAfterSpeech();
    return 'unavailable';
  }
}

export function stopAiStudioSpeechInput(): void {
  const mod = loadSpeechModule();
  if (!mod || !speechSessionActive) return;
  try {
    mod.ExpoSpeechRecognitionModule.stop();
  } catch (err) {
    console.warn('[speech] stop failed:', err);
    cleanupSpeechListeners();
    void restoreAudioSessionAfterSpeech();
  }
}

export function abortAiStudioSpeechInput(): void {
  cleanupSpeechListeners();
  const mod = loadSpeechModule();
  if (!mod) {
    void restoreAudioSessionAfterSpeech();
    return;
  }
  try {
    if (speechSessionActive) {
      mod.ExpoSpeechRecognitionModule.abort();
    }
  } catch (err) {
    console.warn('[speech] abort failed:', err);
  } finally {
    void restoreAudioSessionAfterSpeech();
  }
}
