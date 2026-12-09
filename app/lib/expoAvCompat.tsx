/**
 * Drop-in replacement for the subset of `expo-av` this app uses.
 *
 * `expo-av` (native module `ExponentAV`) is no longer shipped in Expo Go, so importing it
 * crashes the JS runtime at startup. This module re-implements the `Video` component, its
 * imperative ref API, `ResizeMode`, `AVPlaybackStatus` and `Audio.setAudioModeAsync` on top
 * of `expo-video` and `expo-audio`, which are available in Expo Go and dev builds.
 */
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { Platform, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView, type VideoPlayer, type VideoSource } from 'expo-video';
import { setAudioModeAsync as setExpoAudioModeAsync } from 'expo-audio';

// ---------------------------------------------------------------------------
// Types (mirroring expo-av)
// ---------------------------------------------------------------------------

export enum ResizeMode {
  CONTAIN = 'contain',
  COVER = 'cover',
  STRETCH = 'stretch',
}

export type AVPlaybackSource = number | { uri: string; headers?: Record<string, string> };

export type AVPlaybackStatusToSet = {
  shouldPlay?: boolean;
  positionMillis?: number;
  isLooping?: boolean;
  isMuted?: boolean;
  rate?: number;
  shouldCorrectPitch?: boolean;
  volume?: number;
  progressUpdateIntervalMillis?: number;
};

export type NaturalSize = {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
};

export type AVPlaybackStatusError = {
  isLoaded: false;
  error?: string;
};

export type AVPlaybackStatusSuccess = {
  isLoaded: true;
  uri: string;
  positionMillis: number;
  durationMillis?: number;
  playableDurationMillis?: number;
  shouldPlay: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  rate: number;
  shouldCorrectPitch: boolean;
  volume: number;
  isMuted: boolean;
  isLooping: boolean;
  didJustFinish: boolean;
  /** Not part of expo-av's status type, but some callers read it opportunistically. */
  naturalSize?: NaturalSize;
};

export type AVPlaybackStatus = AVPlaybackStatusError | AVPlaybackStatusSuccess;

export type VideoReadyForDisplayEvent = {
  naturalSize: NaturalSize;
  status?: AVPlaybackStatus;
};

export type VideoProps = Omit<ViewProps, 'style'> & {
  source?: AVPlaybackSource | null;
  style?: StyleProp<ViewStyle>;
  resizeMode?: ResizeMode | `${ResizeMode}`;
  shouldPlay?: boolean;
  isLooping?: boolean;
  isMuted?: boolean;
  volume?: number;
  rate?: number;
  positionMillis?: number;
  useNativeControls?: boolean;
  progressUpdateIntervalMillis?: number;
  onPlaybackStatusUpdate?: (status: AVPlaybackStatus) => void;
  onReadyForDisplay?: (event: VideoReadyForDisplayEvent) => void;
  onLoad?: (status: AVPlaybackStatus) => void;
  onLoadStart?: () => void;
  onError?: (error: string) => void;
};

export interface VideoRef {
  playAsync(): Promise<AVPlaybackStatus>;
  pauseAsync(): Promise<AVPlaybackStatus>;
  stopAsync(): Promise<AVPlaybackStatus>;
  replayAsync(status?: AVPlaybackStatusToSet): Promise<AVPlaybackStatus>;
  setPositionAsync(positionMillis: number): Promise<AVPlaybackStatus>;
  setRateAsync(rate: number, shouldCorrectPitch?: boolean): Promise<AVPlaybackStatus>;
  setIsMutedAsync(isMuted: boolean): Promise<AVPlaybackStatus>;
  setVolumeAsync(volume: number): Promise<AVPlaybackStatus>;
  setIsLoopingAsync(isLooping: boolean): Promise<AVPlaybackStatus>;
  setStatusAsync(status: AVPlaybackStatusToSet): Promise<AVPlaybackStatus>;
  getStatusAsync(): Promise<AVPlaybackStatus>;
  loadAsync(
    source: AVPlaybackSource,
    initialStatus?: AVPlaybackStatusToSet,
    downloadFirst?: boolean,
  ): Promise<AVPlaybackStatus>;
  unloadAsync(): Promise<AVPlaybackStatus>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const LOAD_TIMEOUT_MS = 15000;

function sourceKey(source: AVPlaybackSource | null | undefined): string | null {
  if (source == null) return null;
  if (typeof source === 'number') return `asset:${source}`;
  return source.uri ? `uri:${source.uri}` : null;
}

function toVideoSource(source: AVPlaybackSource | null | undefined): VideoSource {
  if (source == null) return null;
  if (typeof source === 'number') return source;
  return source.headers ? { uri: source.uri, headers: source.headers } : { uri: source.uri };
}

function sourceUri(source: AVPlaybackSource | null | undefined): string {
  if (source == null) return '';
  if (typeof source === 'number') return String(source);
  return source.uri;
}

function toContentFit(mode: VideoProps['resizeMode']): 'contain' | 'cover' | 'fill' {
  if (mode === ResizeMode.COVER) return 'cover';
  if (mode === ResizeMode.STRETCH) return 'fill';
  return 'contain';
}

function readNaturalSize(player: VideoPlayer): NaturalSize | undefined {
  try {
    const size = player.videoTrack?.size ?? player.availableVideoTracks?.[0]?.size;
    if (!size || !size.width || !size.height) return undefined;
    return {
      width: size.width,
      height: size.height,
      orientation: size.height > size.width ? 'portrait' : 'landscape',
    };
  } catch {
    return undefined;
  }
}

/** Swallow errors from calling into a player whose native object was already released. */
function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    /* player released or not ready */
  }
}

// ---------------------------------------------------------------------------
// Video
// ---------------------------------------------------------------------------

type InternalState = {
  currentSource: AVPlaybackSource | null;
  loaded: boolean;
  shouldPlay: boolean;
  durationSec: number;
  error: string | undefined;
  loadWaiters: Array<(ok: boolean) => void>;
};

const VideoImpl = forwardRef<VideoRef, VideoProps>(function Video(props, ref) {
  const {
    source,
    style,
    resizeMode,
    shouldPlay = false,
    isLooping = false,
    isMuted = false,
    volume,
    rate,
    positionMillis,
    useNativeControls = false,
    progressUpdateIntervalMillis = 500,
    onPlaybackStatusUpdate,
    onReadyForDisplay,
    onLoad,
    onLoadStart,
    onError,
    ...viewProps
  } = props;

  const player = useVideoPlayer(null);

  const stateRef = useRef<InternalState>({
    currentSource: null,
    loaded: false,
    shouldPlay,
    durationSec: 0,
    error: undefined,
    loadWaiters: [],
  });
  stateRef.current.shouldPlay = shouldPlay;

  const callbacksRef = useRef({ onPlaybackStatusUpdate, onReadyForDisplay, onLoad, onLoadStart, onError });
  callbacksRef.current = { onPlaybackStatusUpdate, onReadyForDisplay, onLoad, onLoadStart, onError };

  const buildStatus = useCallback(
    (didJustFinish = false): AVPlaybackStatus => {
      const s = stateRef.current;
      try {
        if (player.status === 'error' || s.error) {
          return { isLoaded: false, error: s.error ?? 'Video playback error' };
        }
        if (!s.loaded || s.currentSource == null) {
          return { isLoaded: false };
        }
        const duration = player.duration || s.durationSec;
        return {
          isLoaded: true,
          uri: sourceUri(s.currentSource),
          positionMillis: Math.max(0, Math.round((player.currentTime ?? 0) * 1000)),
          durationMillis: duration > 0 ? Math.round(duration * 1000) : undefined,
          playableDurationMillis:
            player.bufferedPosition > 0 ? Math.round(player.bufferedPosition * 1000) : undefined,
          shouldPlay: s.shouldPlay,
          isPlaying: player.playing,
          isBuffering: player.status === 'loading',
          rate: player.playbackRate,
          shouldCorrectPitch: player.preservesPitch,
          volume: player.volume,
          isMuted: player.muted,
          isLooping: player.loop,
          didJustFinish,
          naturalSize: readNaturalSize(player),
        };
      } catch {
        return { isLoaded: false };
      }
    },
    [player],
  );

  const emit = useCallback(
    (didJustFinish = false) => {
      callbacksRef.current.onPlaybackStatusUpdate?.(buildStatus(didJustFinish));
    },
    [buildStatus],
  );

  const resolveLoadWaiters = useCallback((ok: boolean) => {
    const waiters = stateRef.current.loadWaiters;
    stateRef.current.loadWaiters = [];
    waiters.forEach((w) => w(ok));
  }, []);

  const waitForLoad = useCallback((): Promise<boolean> => {
    if (stateRef.current.loaded) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(stateRef.current.loaded), LOAD_TIMEOUT_MS);
      stateRef.current.loadWaiters.push((ok) => {
        clearTimeout(timer);
        resolve(ok);
      });
    });
  }, []);

  /** Swap the player's source. Resolves once the replace call returns (not when ready). */
  const replaceSource = useCallback(
    async (next: AVPlaybackSource | null) => {
      const s = stateRef.current;
      s.currentSource = next;
      s.loaded = false;
      s.durationSec = 0;
      s.error = undefined;
      resolveLoadWaiters(false);
      if (next != null) callbacksRef.current.onLoadStart?.();
      try {
        await player.replaceAsync(toVideoSource(next));
      } catch {
        safely(() => player.replace(toVideoSource(next)));
      }
    },
    [player, resolveLoadWaiters],
  );

  // Player event wiring
  useEffect(() => {
    const subs = [
      player.addListener('sourceLoad', (payload) => {
        const s = stateRef.current;
        if (s.currentSource == null) return;
        s.loaded = true;
        s.durationSec = payload.duration ?? 0;
        s.error = undefined;
        resolveLoadWaiters(true);
        if (s.shouldPlay && !player.playing) {
          safely(() => player.play());
        }
        callbacksRef.current.onLoad?.(buildStatus());
        emit();
      }),
      player.addListener('statusChange', ({ status, error }) => {
        const s = stateRef.current;
        if (status === 'readyToPlay' && s.currentSource != null) {
          if (!s.loaded) {
            s.loaded = true;
            resolveLoadWaiters(true);
          }
          if (s.shouldPlay && !player.playing) {
            safely(() => player.play());
          }
        }
        if (status === 'error') {
          s.error = error?.message ?? 'Video playback error';
          s.loaded = false;
          resolveLoadWaiters(false);
          callbacksRef.current.onError?.(s.error);
        }
        emit();
      }),
      player.addListener('playingChange', () => emit()),
      player.addListener('timeUpdate', () => emit()),
      player.addListener('mutedChange', () => emit()),
      player.addListener('playbackRateChange', () => emit()),
      player.addListener('playToEnd', () => emit(true)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, [player, buildStatus, emit, resolveLoadWaiters]);

  // Source prop
  const propSourceKey = sourceKey(source);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await replaceSource(source ?? null);
      if (!cancelled && source != null && stateRef.current.shouldPlay) safely(() => player.play());
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, propSourceKey]);

  // Simple prop → player property sync
  useEffect(() => safely(() => { player.loop = isLooping; }), [player, isLooping]);
  useEffect(() => safely(() => { player.muted = isMuted; }), [player, isMuted]);
  useEffect(() => {
    if (volume != null) safely(() => { player.volume = volume; });
  }, [player, volume]);
  useEffect(() => {
    if (rate != null) safely(() => { player.playbackRate = rate; });
  }, [player, rate]);
  useEffect(() => {
    safely(() => { player.timeUpdateEventInterval = Math.max(0.05, progressUpdateIntervalMillis / 1000); });
  }, [player, progressUpdateIntervalMillis]);
  useEffect(() => {
    if (positionMillis != null) safely(() => { player.currentTime = positionMillis / 1000; });
  }, [player, positionMillis]);
  useEffect(() => {
    if (stateRef.current.currentSource == null) return;
    safely(() => (shouldPlay ? player.play() : player.pause()));
  }, [player, shouldPlay]);

  const applyStatus = useCallback(
    async (status: AVPlaybackStatusToSet) => {
      safely(() => {
        if (status.isLooping != null) player.loop = status.isLooping;
        if (status.isMuted != null) player.muted = status.isMuted;
        if (status.volume != null) player.volume = status.volume;
        if (status.rate != null) player.playbackRate = status.rate;
        if (status.shouldCorrectPitch != null) player.preservesPitch = status.shouldCorrectPitch;
        if (status.progressUpdateIntervalMillis != null) {
          player.timeUpdateEventInterval = Math.max(0.05, status.progressUpdateIntervalMillis / 1000);
        }
      });
      if (status.positionMillis != null) {
        if (status.positionMillis > 0) await waitForLoad();
        safely(() => { player.currentTime = (status.positionMillis ?? 0) / 1000; });
      }
      if (status.shouldPlay != null) {
        stateRef.current.shouldPlay = status.shouldPlay;
        safely(() => (status.shouldPlay ? player.play() : player.pause()));
      }
    },
    [player, waitForLoad],
  );

  useImperativeHandle(
    ref,
    (): VideoRef => ({
      async playAsync() {
        safely(() => player.play());
        return buildStatus();
      },
      async pauseAsync() {
        safely(() => player.pause());
        return buildStatus();
      },
      async stopAsync() {
        safely(() => {
          player.pause();
          player.currentTime = 0;
        });
        return buildStatus();
      },
      async replayAsync(status = {}) {
        safely(() => { player.currentTime = 0; });
        await applyStatus(status);
        safely(() => player.play());
        return buildStatus();
      },
      async setPositionAsync(ms) {
        safely(() => { player.currentTime = Math.max(0, ms) / 1000; });
        return buildStatus();
      },
      async setRateAsync(nextRate, shouldCorrectPitch) {
        safely(() => {
          player.playbackRate = nextRate;
          if (shouldCorrectPitch != null) player.preservesPitch = shouldCorrectPitch;
        });
        return buildStatus();
      },
      async setIsMutedAsync(muted) {
        safely(() => { player.muted = muted; });
        return buildStatus();
      },
      async setVolumeAsync(v) {
        safely(() => { player.volume = v; });
        return buildStatus();
      },
      async setIsLoopingAsync(loop) {
        safely(() => { player.loop = loop; });
        return buildStatus();
      },
      async setStatusAsync(status) {
        await applyStatus(status);
        return buildStatus();
      },
      async getStatusAsync() {
        return buildStatus();
      },
      async loadAsync(nextSource, initialStatus = {}) {
        await replaceSource(nextSource);
        await applyStatus(initialStatus);
        return buildStatus();
      },
      async unloadAsync() {
        safely(() => player.pause());
        try {
          await replaceSource(null);
        } catch {
          /* ignore */
        }
        return buildStatus();
      },
    }),
    [player, applyStatus, buildStatus, replaceSource],
  );

  const handleFirstFrame = useCallback(() => {
    const cb = callbacksRef.current.onReadyForDisplay;
    if (!cb) return;
    const naturalSize = readNaturalSize(player);
    cb({
      naturalSize: naturalSize ?? { width: 0, height: 0, orientation: 'landscape' },
      status: buildStatus(),
    });
  }, [player, buildStatus]);

  return (
    <VideoView
      {...viewProps}
      player={player}
      style={style}
      contentFit={toContentFit(resizeMode)}
      nativeControls={useNativeControls}
      onFirstFrameRender={handleFirstFrame}
    />
  );
});

VideoImpl.displayName = 'Video';

/** expo-av compatible `Video` component (value) … */
export const Video = VideoImpl;
/** … and instance type, so existing `useRef<Video>(null)` call sites keep type-checking. */
export type Video = VideoRef;

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

export type ExpoAvAudioMode = {
  allowsRecordingIOS?: boolean;
  playsInSilentModeIOS?: boolean;
  staysActiveInBackground?: boolean;
  shouldDuckAndroid?: boolean;
  playThroughEarpieceAndroid?: boolean;
};

async function setAudioModeAsync(mode: ExpoAvAudioMode): Promise<void> {
  await setExpoAudioModeAsync({
    allowsRecording: mode.allowsRecordingIOS ?? false,
    playsInSilentMode: mode.playsInSilentModeIOS ?? false,
    shouldPlayInBackground: mode.staysActiveInBackground ?? false,
    shouldRouteThroughEarpiece: mode.playThroughEarpieceAndroid ?? false,
    interruptionMode:
      Platform.OS === 'android' && mode.shouldDuckAndroid ? 'duckOthers' : 'mixWithOthers',
  });
}

export const Audio = { setAudioModeAsync };
