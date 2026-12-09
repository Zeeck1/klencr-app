import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { Video, ResizeMode, type AVPlaybackStatus } from '../lib/expoAvCompat';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { configureVideoAudioMode, getLocalUri, prefetchVideoForPlayback } from '../lib/videoPrefetch';
import { formatVideoDuration } from '../lib/videoUpload';
import { useVideoPoster } from '../hooks/useVideoPoster';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SMART_FEED_MEDIA_OVERLAY } from '../lib/smartFeedMediaOverlay';

const DEFAULT_ASPECT = 16 / 9;
const MIN_HEIGHT = 200;
const MAX_HEIGHT_RATIO = 0.72;

export interface PostVideoPlayerProps {
  videoUrl: string;
  /** Optional stored frame URL (`video_thumbnail_url`) — otherwise extracted from video. */
  videoThumbnailUrl?: string | null;
  durationSec?: number | null;
  /** When false, playback pauses (e.g. scrolled off screen). */
  isActive?: boolean;
  /** Rounded corners for the player chrome. */
  borderRadius?: number;
  /**
   * When true the video auto-plays as soon as it is active.
   * When false a play-button overlay is shown and tapping it calls `onVideoTap`.
   */
  autoPlayEnabled?: boolean;
  /**
   * Called when the user taps the video:
   * - autoPlay OFF  → tap play button   → positionMs = 0
   * - autoPlay ON   → tap playing video → positionMs = current position
   */
  onVideoTap?: (positionMs: number) => void;
  /** When set, player uses this fixed box (portrait/landscape letterboxed with contain). */
  fixedFrame?: { width: number; height: number };
  /** Inside Smart Feed decorative frame — drops outer margin/border. */
  embeddedInFrame?: boolean;
  /** Fill the fixed frame edge-to-edge (cover, no letterbox background). */
  fillFrame?: boolean;
  /** Hide built-in badges/buttons — used by Smart Feed video hero overlays. */
  hideChrome?: boolean;
  /** Seek here when becoming active again (e.g. return from Smart Feed video detail). */
  resumePositionMs?: number;
  /** Bumps when a new resume seek should run (paired with resumePositionMs). */
  resumeToken?: number;
  /** When false, becoming inactive only pauses (e.g. tab blur) instead of rewinding. */
  resetOnInactive?: boolean;
  /** Skip unloadAsync on unmount so remounted feed cards resume instantly. */
  retainSourceOnUnmount?: boolean;
}

function postVideoPlayerPropsEqual(
  prev: PostVideoPlayerProps,
  next: PostVideoPlayerProps,
): boolean {
  return (
    prev.videoUrl === next.videoUrl &&
    prev.videoThumbnailUrl === next.videoThumbnailUrl &&
    prev.durationSec === next.durationSec &&
    prev.isActive === next.isActive &&
    prev.autoPlayEnabled === next.autoPlayEnabled &&
    prev.resumePositionMs === next.resumePositionMs &&
    prev.resumeToken === next.resumeToken &&
    prev.resetOnInactive === next.resetOnInactive &&
    prev.retainSourceOnUnmount === next.retainSourceOnUnmount &&
    prev.fixedFrame?.width === next.fixedFrame?.width &&
    prev.fixedFrame?.height === next.fixedFrame?.height &&
    prev.fillFrame === next.fillFrame &&
    prev.embeddedInFrame === next.embeddedInFrame &&
    prev.hideChrome === next.hideChrome &&
    prev.borderRadius === next.borderRadius
  );
}

export const PostVideoPlayer = React.memo(PostVideoPlayerInner, postVideoPlayerPropsEqual);

function PostVideoPlayerInner({
  videoUrl,
  videoThumbnailUrl,
  durationSec,
  isActive = true,
  borderRadius = BorderRadius.lg,
  autoPlayEnabled = true,
  onVideoTap,
  fixedFrame,
  embeddedInFrame = false,
  fillFrame = false,
  hideChrome = false,
  resumePositionMs,
  resumeToken = 0,
  resetOnInactive = true,
  retainSourceOnUnmount = false,
}: PostVideoPlayerProps) {
  const { colors, isDark } = useTheme();
  const videoRef = useRef<Video>(null);
  const [layoutW, setLayoutW] = useState(0);
  const layoutWRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  /** Keep thumbnail visible until the video is actually rendering frames. */
  const [showThumbnail, setShowThumbnail] = useState(true);
  const currentPositionMsRef = useRef(0);
  const appliedResumeTokenRef = useRef(0);
  const wasActiveRef = useRef(false);
  const hasRenderedFrameRef = useRef(false);
  const playbackUri = useMemo(() => getLocalUri(videoUrl), [videoUrl]);

  useEffect(() => {
    if (!isActive || !autoPlayEnabled) return;
    prefetchVideoForPlayback(videoUrl);
  }, [videoUrl, isActive, autoPlayEnabled]);

  const { posterUri, loading: posterLoading } = useVideoPoster(videoUrl, videoThumbnailUrl);
  const poster = posterUri ?? undefined;
  const hasPoster = Boolean(poster);
  const dynamicHeight =
    layoutW > 0
      ? Math.min(Math.max(layoutW / DEFAULT_ASPECT, MIN_HEIGHT), layoutW * MAX_HEIGHT_RATIO)
      : MIN_HEIGHT;
  const height = fixedFrame?.height ?? dynamicHeight;
  const frameWidth = fixedFrame?.width;

  // Stable callback — uses a ref to compare, no dep on layoutW state
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - layoutWRef.current) > 0.5) {
      layoutWRef.current = w;
      setLayoutW(w);
    }
  }, []);

  const pause = useCallback(async () => {
    try {
      await videoRef.current?.pauseAsync();
    } catch {
      /* ignore */
    }
    setPlaying(false);
    setShowThumbnail(true);
  }, []);

  /** Pause without poster overlay — used when tab blur should not reset the frame. */
  const pauseInPlace = useCallback(async () => {
    try {
      await videoRef.current?.pauseAsync();
    } catch {
      /* ignore */
    }
    setPlaying(false);
  }, []);

  /** Rewind to the first frame when this card leaves the viewport, so re-entry restarts cleanly. */
  const resetPlayback = useCallback(() => {
    currentPositionMsRef.current = 0;
    setPlaying(false);
    setShowThumbnail(true);
    const ref = videoRef.current;
    if (!ref) return;
    void ref.setPositionAsync(0).catch(() => { });
  }, []);

  useEffect(() => {
    if (!isActive || muted) return;
    void configureVideoAudioMode().catch(() => { });
  }, [isActive, muted]);

  /**
   * Becoming active: the declarative `shouldPlay` prop starts playback instantly because
   * the source was already loaded while mounted off-screen. We only nudge the audio session
   * and ensure we begin from the first frame.
   */
  useEffect(() => {
    const becameActive = isActive && !wasActiveRef.current;
    const becameInactive = !isActive && wasActiveRef.current;
    wasActiveRef.current = isActive;

    if (becameInactive) {
      if (resetOnInactive) {
        resetPlayback();
      } else {
        void pauseInPlace();
      }
      return;
    }
    if (!becameActive) return;

    const usingResume =
      resumePositionMs != null && resumeToken > 0 && appliedResumeTokenRef.current !== resumeToken;
    if (usingResume) return;

    void configureVideoAudioMode().catch(() => { });
    if (autoPlayEnabled && !hasPoster) {
      setShowThumbnail(false);
    }
  }, [
    isActive,
    autoPlayEnabled,
    resetOnInactive,
    resetPlayback,
    pauseInPlace,
    resumePositionMs,
    resumeToken,
  ]);

  useEffect(() => {
    if (!isActive || resumePositionMs == null || resumePositionMs < 0 || resumeToken <= 0) return;
    if (appliedResumeTokenRef.current === resumeToken) return;
    appliedResumeTokenRef.current = resumeToken;

    const ref = videoRef.current;
    if (!ref) return;

    void (async () => {
      try {
        await configureVideoAudioMode().catch(() => { });
        await ref.unloadAsync().catch(() => { });
        await ref.loadAsync(
          { uri: playbackUri },
          {
            shouldPlay: autoPlayEnabled,
            positionMillis: resumePositionMs,
            isLooping: autoPlayEnabled,
          },
        );
        setShowThumbnail(false);
        if (autoPlayEnabled) {
          setPlaying(true);
        }
        hasRenderedFrameRef.current = true;
      } catch {
        /* ignore */
      }
    })();
  }, [isActive, resumePositionMs, resumeToken, autoPlayEnabled, playbackUri]);

  // React immediately when the auto-play preference changes
  useEffect(() => {
    if (!isActive) return;
    if (autoPlayEnabled) {
      // Preference turned ON while this video is in the viewport → start playing
      void videoRef.current?.playAsync().catch(() => { });
    } else {
      // Preference turned OFF → pause any currently-playing video
      void pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlayEnabled]);

  const shouldAutoPlay = autoPlayEnabled && isActive;
  const showPosterOverlay = hasPoster && showThumbnail;
  const videoResizeMode = fillFrame ? ResizeMode.COVER : ResizeMode.CONTAIN;
  const posterContentFit = fillFrame ? 'cover' : 'contain';
  const frameBg = embeddedInFrame || fillFrame ? 'transparent' : isDark ? '#0a0a0c' : '#111';

  useEffect(() => {
    setShowThumbnail(true);
    setLoading(true);
    setPlaying(false);
    setError(false);
    wasActiveRef.current = false;
    hasRenderedFrameRef.current = false;
  }, [videoUrl]);

  /** When there is no extracted poster, pause on the first frame as the preview. */
  useEffect(() => {
    if (shouldAutoPlay || !isActive || hasPoster) return;
    const ref = videoRef.current;
    if (!ref) return;
    void ref.setPositionAsync(0)
      .then(() => ref.pauseAsync())
      .catch(() => { });
  }, [shouldAutoPlay, isActive, hasPoster, videoUrl]);

  useEffect(() => {
    if (retainSourceOnUnmount) return;
    return () => {
      void videoRef.current?.unloadAsync();
    };
  }, [videoUrl, retainSourceOnUnmount]);

  const onStatus = useCallback((status: AVPlaybackStatus) => {
    if (!status.isLoaded) {
      if (status.error) setError(true);
      return;
    }
    const isPlaying = status.isPlaying;
    const isBuffering = status.isBuffering ?? false;
    const hasFrame =
      !isBuffering && (shouldAutoPlay || !isPlaying || (status.positionMillis ?? 0) > 0);

    setPlaying(isPlaying);
    currentPositionMsRef.current = status.positionMillis ?? 0;

    if (hasPoster) {
      const keepFrameVisible = !resetOnInactive && hasRenderedFrameRef.current;
      const showPoster =
        keepFrameVisible ? false : !isPlaying || isBuffering || !hasFrame;
      setShowThumbnail(showPoster);
      setLoading(isBuffering || (shouldAutoPlay && !hasFrame && !keepFrameVisible && showPoster));
    } else {
      setShowThumbnail(false);
      setLoading(isBuffering || (!hasFrame && shouldAutoPlay));
    }

    if (hasFrame) {
      hasRenderedFrameRef.current = true;
    }

    // Manual loop only needed when auto-play is OFF (isLooping handles it when ON)
    if (!autoPlayEnabled && status.didJustFinish) {
      void videoRef.current?.setPositionAsync(0);
      setPlaying(false);
      if (hasPoster) setShowThumbnail(true);
    }
  }, [autoPlayEnabled, hasPoster, resetOnInactive, shouldAutoPlay]);

  const togglePlay = useCallback(async () => {
    if (error) return;
    const ref = videoRef.current;
    if (!ref) return;
    if (playing) {
      await pause();
      return;
    }
    try {
      await ref.playAsync();
      setPlaying(true);
    } catch {
      setError(true);
    }
  }, [playing, pause, error]);

  const toggleMute = useCallback(async () => {
    const next = !muted;
    setMuted(next);
    if (!next) {
      await configureVideoAudioMode().catch(() => { });
    }
    try {
      await videoRef.current?.setIsMutedAsync(next);
    } catch {
      /* ignore */
    }
  }, [muted]);

  /** Handler for the main video tap area. */
  const handleVideoAreaTap = useCallback(() => {
    if (error) return;
    if (autoPlayEnabled) {
      // Auto-play mode: tapping while playing navigates to full-screen scroll
      if (playing) {
        onVideoTap?.(currentPositionMsRef.current);
      } else {
        void togglePlay();
      }
    } else {
      // Manual mode: play button always navigates to scroll
      onVideoTap?.(0);
    }
  }, [error, autoPlayEnabled, playing, onVideoTap, togglePlay]);

  return (
    <View
      style={[
        styles.wrap,
        {
          borderRadius,
          borderColor: fixedFrame ? 'transparent' : colors.primary + '44',
          borderWidth: fixedFrame ? 0 : 1,
          marginBottom: embeddedInFrame ? 0 : Spacing.md,
        },
        fixedFrame ? { width: fixedFrame.width, height: fixedFrame.height } : null,
      ]}
      onLayout={fixedFrame ? undefined : onLayout}
      onStartShouldSetResponder={() => true}
    >
      <View
        style={[
          styles.frame,
          {
            height: fixedFrame ? '100%' : height,
            width: frameWidth ?? '100%',
            borderRadius,
            backgroundColor: frameBg,
          },
        ]}
      >
        {poster ? (
          <Image
            source={{ uri: poster }}
            style={[
              StyleSheet.absoluteFill,
              { opacity: showPosterOverlay ? 1 : 0 },
            ]}
            contentFit={posterContentFit}
            cachePolicy="memory-disk"
            recyclingKey={poster}
            transition={0}
          />
        ) : showPosterOverlay || posterLoading ? (
          <View
            style={[
              StyleSheet.absoluteFill,
              styles.posterFallback,
              embeddedInFrame || fillFrame ? styles.posterFallbackEmbedded : null,
            ]}
          >
            {posterLoading ? (
              <ActivityIndicator
                size="large"
                color={embeddedInFrame || fillFrame ? colors.primary : 'rgba(255,255,255,0.55)'}
              />
            ) : (
              <Ionicons
                name="videocam-outline"
                size={40}
                color={embeddedInFrame || fillFrame ? colors.textTertiary : 'rgba(255,255,255,0.35)'}
              />
            )}
          </View>
        ) : null}

        <Video
          key={videoUrl}
          ref={videoRef}
          source={{ uri: playbackUri }}
          style={StyleSheet.absoluteFill}
          resizeMode={videoResizeMode}
          isLooping={autoPlayEnabled}
          isMuted={muted}
          shouldPlay={shouldAutoPlay}
          onPlaybackStatusUpdate={onStatus}
          onError={() => {
            setError(true);
            setLoading(false);
            setShowThumbnail(!!poster);
          }}
        />

        {embeddedInFrame ? null : (
          <View style={[styles.scrim, { borderRadius }]} pointerEvents="none" />
        )}

        {loading && !error && !hasPoster ? (
          <View style={styles.centerOverlay}>
            <ActivityIndicator size="large" color={embeddedInFrame ? colors.primary : colors.white} />
          </View>
        ) : null}

        {error ? (
          <View style={styles.centerOverlay}>
            <Ionicons name="alert-circle-outline" size={36} color={colors.white} />
            <Text style={styles.errorText}>Couldn't play video</Text>
            <TouchableOpacity
              style={[styles.retryBtn, { backgroundColor: colors.primary }]}
              onPress={() => {
                setError(false);
                setLoading(true);
                setShowThumbnail(true);
                void videoRef.current?.loadAsync({ uri: playbackUri }, {}, false);
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.centerOverlay}
            onPress={handleVideoAreaTap}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Open video' : 'Play video'}
          >
            {/* Play button: only shown when auto-play is OFF */}
            {!autoPlayEnabled ? (
              <View style={[styles.playBtn, { backgroundColor: colors.primary }]}>
                <Ionicons name="play" size={28} color={colors.white} style={{ marginLeft: 4 }} />
              </View>
            ) : null}
          </TouchableOpacity>
        )}

        {hideChrome ? (
          <TouchableOpacity
            style={styles.heroMuteBtn}
            onPress={toggleMute}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Unmute' : 'Mute'}
          >
            <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={SMART_FEED_MEDIA_OVERLAY.iconGlyphSize} color={SMART_FEED_MEDIA_OVERLAY.iconColor} />
          </TouchableOpacity>
        ) : (
          <>
            <View style={[styles.visionBadge, { backgroundColor: colors.warning }]}>
              <Ionicons name="eye-outline" size={12} color={colors.white} />
              <Text style={[styles.visionBadgeText, { color: colors.white }]}>AI Vision</Text>
            </View>

            {durationSec != null && durationSec > 0 ? (
              <View style={styles.durationBadge}>
                <Text style={styles.durationText}>{formatVideoDuration(durationSec)}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.muteBtn}
              onPress={toggleMute}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute' : 'Mute'}
            >
              <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={18} color={colors.white} />
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    marginBottom: Spacing.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  frame: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111',
  },
  posterFallbackEmbedded: {
    backgroundColor: 'transparent',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  visionBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  visionBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  durationBadge: {
    position: 'absolute',
    bottom: Spacing.sm,
    right: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  durationText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  muteBtn: {
    position: 'absolute',
    bottom: Spacing.sm,
    right: Spacing.sm,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMuteBtn: {
    position: 'absolute',
    bottom: Spacing.md,
    right: Spacing.md,
    width: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    height: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    borderRadius: SMART_FEED_MEDIA_OVERLAY.iconButtonSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  errorText: {
    color: '#fff',
    marginTop: Spacing.sm,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  retryBtn: {
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
  },
  retryBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: FontSize.sm,
  },
});
