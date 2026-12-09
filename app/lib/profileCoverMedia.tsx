import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View, type StyleProp, type ImageStyle } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer, type VideoSource } from 'expo-video';
import { getLocalUri, prefetchVideo } from './videoPrefetch';

const VIDEO_COVER_EXT_RE = /\.(mp4|mov|m4v|webm|mkv)$/i;

export type ProfileCoverFit = 'cover' | 'contain';

export type ProfileCoverLayout = {
  /** Horizontal focal point `0` (left) .. `1` (right); default `0.5`. */
  x: number;
  /** Vertical focal point `0` (top) .. `1` (bottom); default `0.5`. */
  y: number;
  /** `'cover'` fills and pans within the banner; `'contain'` fits the full asset inside. */
  fit: ProfileCoverFit;
};

export const DEFAULT_PROFILE_COVER_LAYOUT: ProfileCoverLayout = {
  x: 0.5,
  y: 0.5,
  fit: 'cover',
};

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/** Removes any `#fx=...&fy=...&fit=...` cover layout fragment before fetching/caching media. */
export function stripProfileCoverLayout(uri: string): string {
  const hashIndex = uri.indexOf('#');
  return hashIndex === -1 ? uri : uri.slice(0, hashIndex);
}

/** Parses saved cover framing metadata from the URL `#` fragment. */
export function parseProfileCoverLayout(uri: string | null | undefined): ProfileCoverLayout {
  if (!uri) return DEFAULT_PROFILE_COVER_LAYOUT;
  const hashIndex = uri.indexOf('#');
  if (hashIndex === -1) return DEFAULT_PROFILE_COVER_LAYOUT;
  const fragment = uri.slice(hashIndex + 1);
  let x = DEFAULT_PROFILE_COVER_LAYOUT.x;
  let y = DEFAULT_PROFILE_COVER_LAYOUT.y;
  let fit: ProfileCoverFit = DEFAULT_PROFILE_COVER_LAYOUT.fit;
  for (const part of fragment.split('&')) {
    const [k, v] = part.split('=');
    if (!k || v == null) continue;
    if (k === 'fx') x = clampUnit(parseFloat(v));
    else if (k === 'fy') y = clampUnit(parseFloat(v));
    else if (k === 'fit' && (v === 'contain' || v === 'cover')) fit = v;
  }
  return { x, y, fit };
}

/** Encodes the chosen cover layout into the URL `#` fragment (no DB schema migration required). */
export function withProfileCoverLayout(uri: string, layout: ProfileCoverLayout): string {
  const base = stripProfileCoverLayout(uri);
  const fx = Number(clampUnit(layout.x).toFixed(2));
  const fy = Number(clampUnit(layout.y).toFixed(2));
  const fit: ProfileCoverFit = layout.fit === 'contain' ? 'contain' : 'cover';
  if (fx === 0.5 && fy === 0.5 && fit === 'cover') {
    return base;
  }
  return `${base}#fx=${fx.toFixed(2)}&fy=${fy.toFixed(2)}&fit=${fit}`;
}

/** Returns true when a URL directly points to a Live Photo paired clip or looping video asset. */
export function isVideoCoverUrl(uri: string | null | undefined): boolean {
  if (!uri) return false;
  const clean = uri.split('#')[0]?.split('?')[0]?.trim() ?? '';
  return VIDEO_COVER_EXT_RE.test(clean);
}

/** Extracts the paired live video extension when stored as `?live=<ext>` on an avatar JPEG URL. */
function extractLiveQueryExt(uri: string): string | null {
  const queryStart = uri.indexOf('?');
  if (queryStart === -1) return null;
  const queryAndHash = uri.slice(queryStart + 1).split('#')[0] ?? '';
  for (const part of queryAndHash.split('&')) {
    const [k, v] = part.split('=');
    if (k === 'live' && v && /^[a-z0-9]+$/i.test(v)) {
      return v.toLowerCase();
    }
  }
  return null;
}

export type ResolvedProfileMedia = {
  isVideo: boolean;
  videoUri: string | null;
  posterUri: string | null;
};

/**
 * Resolves a profile cover or avatar URL into its playable live video clip (if any)
 * and optional still-image poster URI.
 */
export function resolvePlayableProfileMedia(uri: string | null | undefined): ResolvedProfileMedia {
  if (!uri) {
    return { isVideo: false, videoUri: null, posterUri: null };
  }
  if (isVideoCoverUrl(uri)) {
    return { isVideo: true, videoUri: uri, posterUri: null };
  }
  const liveExt = extractLiveQueryExt(uri);
  if (liveExt && /\/avatars\/([^?#]+)\.jpe?g/i.test(uri)) {
    const videoUri = uri.replace(/\/avatars\/([^?#]+)\.jpe?g([?#].*)?$/i, `/question-videos/$1.${liveExt}`);
    return { isVideo: true, videoUri, posterUri: uri };
  }
  return { isVideo: false, videoUri: null, posterUri: uri };
}

/** Returns true for either a direct video URL or a live-avatar URL with `?live=<ext>`. */
export function isLiveProfileMediaUrl(uri: string | null | undefined): boolean {
  return resolvePlayableProfileMedia(uri).isVideo;
}

type MediaDimensions = { width: number; height: number };

type ProfileCoverVideoLayerProps = {
  uri: string;
  posterUri?: string | null;
  style?: StyleProp<ImageStyle>;
  paused?: boolean;
  loop?: boolean;
  layout?: ProfileCoverLayout;
  onMediaDimensions?: (dims: MediaDimensions) => void;
  accessibilityLabel?: string;
};

function ProfileCoverVideoLayer({
  uri,
  posterUri,
  style,
  paused = false,
  loop = false,
  layout = DEFAULT_PROFILE_COVER_LAYOUT,
  onMediaDimensions,
  accessibilityLabel,
}: ProfileCoverVideoLayerProps) {
  // Play directly from local cache if available or HTTP stream directly (avoids expo-video proxy
  // cache conflicts on QuickTime `.mov` Live Photos and duplicate downloads alongside `prefetchVideo`).
  const source: VideoSource = useMemo(() => ({ uri: getLocalUri(uri) }), [uri]);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const onDimsRef = useRef(onMediaDimensions);
  onDimsRef.current = onMediaDimensions;
  // Tracks one-shot completion so the clip plays at most once per mount and stays static afterwards.
  const hasEndedRef = useRef(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [containerSize, setContainerSize] = useState<MediaDimensions>({ width: 0, height: 0 });
  const [videoSize, setVideoSize] = useState<MediaDimensions | null>(null);

  const player = useVideoPlayer(source, (p) => {
    p.loop = loopRef.current;
    p.muted = true;
    p.audioMixingMode = 'mixWithOthers';
    p.staysActiveInBackground = false;
    p.timeUpdateEventInterval = 0;
    p.bufferOptions = {
      preferredForwardBufferDuration: 4,
      minBufferForPlayback: 0.5,
      waitsToMinimizeStalling: false,
    };
    if (!pausedRef.current && !hasEndedRef.current) {
      p.play();
    }
  });

  useEffect(() => {
    void prefetchVideo(uri);
  }, [uri]);

  useEffect(() => {
    const applyTrackSize = (size: { width?: number; height?: number } | null | undefined) => {
      if (size && size.width && size.height && size.width > 0 && size.height > 0) {
        const next = { width: size.width, height: size.height };
        setVideoSize(next);
        onDimsRef.current?.(next);
      }
    };

    try {
      applyTrackSize(player.videoTrack?.size ?? player.availableVideoTracks?.[0]?.size);
    } catch {
      /* ignore */
    }

    const syncPlayback = () => {
      try {
        player.loop = loopRef.current;
        player.muted = true;
        player.audioMixingMode = 'mixWithOthers';
        if (pausedRef.current || hasEndedRef.current) {
          if (player.playing) player.pause();
        } else if (!player.playing) {
          player.play();
        }
      } catch {
        /* player released */
      }
    };

    syncPlayback();

    const statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        try {
          applyTrackSize(player.videoTrack?.size ?? player.availableVideoTracks?.[0]?.size);
        } catch {
          /* ignore */
        }
        if (!pausedRef.current && !hasEndedRef.current) {
          try {
            if (!player.playing) player.play();
          } catch {
            /* player released */
          }
        }
      }
    });

    const sourceLoadSub = player.addListener('sourceLoad', ({ availableVideoTracks }) => {
      applyTrackSize(availableVideoTracks?.[0]?.size);
    });

    const trackSub = player.addListener('videoTrackChange', ({ videoTrack }) => {
      applyTrackSize(videoTrack?.size);
    });

    const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        setHasFirstFrame(true);
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      if (loopRef.current) {
        if (!pausedRef.current) {
          try {
            player.currentTime = 0;
            player.play();
          } catch {
            /* player released */
          }
        }
        return;
      }
      hasEndedRef.current = true;
      try {
        player.pause();
      } catch {
        /* player released */
      }
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && !pausedRef.current && !hasEndedRef.current) {
        syncPlayback();
      }
    });

    return () => {
      statusSub.remove();
      sourceLoadSub.remove();
      trackSub.remove();
      playingSub.remove();
      endSub.remove();
      appStateSub.remove();
    };
  }, [paused, loop, player]);

  const videoFrameStyle = useMemo(() => {
    if (
      layout.fit === 'contain' ||
      containerSize.width <= 0 ||
      containerSize.height <= 0 ||
      !videoSize ||
      videoSize.width <= 0 ||
      videoSize.height <= 0
    ) {
      return styles.fill;
    }
    const scale = Math.max(
      containerSize.width / videoSize.width,
      containerSize.height / videoSize.height,
    );
    const drawW = videoSize.width * scale;
    const drawH = videoSize.height * scale;
    const offsetX = Math.max(0, drawW - containerSize.width) * layout.x;
    const offsetY = Math.max(0, drawH - containerSize.height) * layout.y;
    return {
      position: 'absolute' as const,
      width: drawW,
      height: drawH,
      left: -offsetX,
      top: -offsetY,
    };
  }, [containerSize.height, containerSize.width, layout.fit, layout.x, layout.y, videoSize]);

  return (
    <View
      style={[styles.fill, style, styles.clipOverflow]}
      pointerEvents="none"
      collapsable={false}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        const h = e.nativeEvent.layout.height;
        if (w > 0 && h > 0 && (w !== containerSize.width || h !== containerSize.height)) {
          setContainerSize({ width: w, height: h });
        }
      }}
    >
      {posterUri && !hasFirstFrame ? (
        <Image
          source={{ uri: posterUri }}
          style={styles.fill}
          contentFit={layout.fit}
          contentPosition={
            layout.fit === 'cover'
              ? { top: `${Math.round(layout.y * 100)}%`, left: `${Math.round(layout.x * 100)}%` }
              : 'center'
          }
          cachePolicy="memory-disk"
          transition={0}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <VideoView
        player={player}
        style={videoFrameStyle}
        contentFit={layout.fit}
        nativeControls={false}
        allowsPictureInPicture={false}
        surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
        onFirstFrameRender={() => setHasFirstFrame(true)}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

type ProfileCoverMediaProps = {
  uri: string;
  style?: StyleProp<ImageStyle>;
  paused?: boolean;
  loop?: boolean;
  overrideLayout?: ProfileCoverLayout;
  onMediaDimensions?: (dims: MediaDimensions) => void;
  accessibilityLabel?: string;
};

/** Renders a profile cover/avatar image (including animated WebP) or one-shot Live Photo / video clip. */
export function ProfileCoverMedia({
  uri,
  style,
  paused = false,
  loop = false,
  overrideLayout,
  onMediaDimensions,
  accessibilityLabel,
}: ProfileCoverMediaProps) {
  const cleanUri = stripProfileCoverLayout(uri);
  const layout = overrideLayout ?? parseProfileCoverLayout(uri);
  const resolved = resolvePlayableProfileMedia(cleanUri);
  if (resolved.isVideo && resolved.videoUri) {
    return (
      <ProfileCoverVideoLayer
        key={resolved.videoUri}
        uri={resolved.videoUri}
        posterUri={resolved.posterUri}
        style={style}
        paused={paused}
        loop={loop}
        layout={layout}
        onMediaDimensions={onMediaDimensions}
        accessibilityLabel={accessibilityLabel}
      />
    );
  }

  return (
    <Image
      source={{ uri: cleanUri }}
      style={[styles.fill, style]}
      contentFit={layout.fit}
      contentPosition={
        layout.fit === 'cover'
          ? { top: `${Math.round(layout.y * 100)}%`, left: `${Math.round(layout.x * 100)}%` }
          : 'center'
      }
      autoplay={!paused}
      cachePolicy="memory-disk"
      transition={0}
      recyclingKey={cleanUri}
      onLoad={(e) => {
        const w = e.source?.width;
        const h = e.source?.height;
        if (w && h && w > 0 && h > 0) {
          onMediaDimensions?.({ width: w, height: h });
        }
      }}
      accessibilityIgnoresInvertColors
      accessibilityLabel={accessibilityLabel}
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  clipOverflow: {
    overflow: 'hidden',
  },
});
