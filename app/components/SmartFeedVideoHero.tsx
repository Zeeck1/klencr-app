import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { VideoView } from 'expo-video';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { VideoPosterImage } from './VideoPosterImage';
import { SmartFeedMediaHeroControls } from './SmartFeedMediaHeroControls';
import {
  clearSmartFeedCardFirstFrame,
  emitSmartFeedCardFirstFrame,
  isSmartFeedStreamSuspended,
  setSmartFeedHeroRect,
  toggleSmartFeedVideoMuted,
  useSmartFeedVideoInFullView,
  useSmartFeedVideoIsActive,
  useSmartFeedVideoMuted,
  useSmartFeedVideoResume,
  useSmartFeedVideoShouldMount,
  type SmartFeedVideoResume,
} from '../contexts/SmartFeedVideoActiveContext';
import { useTheme } from '../contexts/ThemeContext';
import { configureVideoAudioMode } from '../lib/videoPrefetch';
import {
  buildCachedSmartFeedVideoSource,
  pauseOtherSharedVideoPlayers,
  useSharedVideoPlayer,
} from '../lib/sharedVideoPlayerPool';
import type { QuestionWithAnswers } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import {
  SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  type SmartFeedPostMediaMetrics,
} from '../lib/smartFeedMediaFrame';
import { SMART_FEED_MEDIA_OVERLAY } from '../lib/smartFeedMediaOverlay';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const SPINNER_GRACE_MS = 380;

function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    /* player already released */
  }
}

type SmartFeedCardNativePlayerProps = {
  videoUrl: string;
  videoThumbnailUrl?: string | null;
  postId: string;
  isActive: boolean;
  muted: boolean;
  videoResume: SmartFeedVideoResume | null;
  onVideoTap?: (positionMs: number) => void;
};

/**
 * Direct native `expo-video` player backed by the shared player pool:
 * - Same `VideoPlayer` instance is handed off directly to `SmartFeedVideoDetailScreen`
 *   (full view) and back on Back navigation — zero reload, zero seek delay, zero audio gap.
 * - Native disk caching (`useCaching: true`) & TikTok buffer tuning.
 * - `timeUpdateEventInterval = 0` — zero JS bridge traffic during card playback.
 * - Poster stays visible until native `onFirstFrameRender` fires — zero black flashes.
 */
const SmartFeedCardNativePlayer = memo(function SmartFeedCardNativePlayer({
  videoUrl,
  videoThumbnailUrl,
  postId,
  isActive,
  muted,
  videoResume,
  onVideoTap,
}: SmartFeedCardNativePlayerProps) {
  const { colors } = useTheme();
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Acquire the shared VideoPlayer synchronously on first render!
  // Evaluate handoff state dynamically at unmount time so entering Full View never pauses the player.
  const player = useSharedVideoPlayer(videoUrl, {
    muted,
    keepPlayingOnUnmount: isActive && isSmartFeedStreamSuspended(),
    shouldKeepPlayingOnUnmount: () => isActiveRef.current && isSmartFeedStreamSuspended(),
  });

  // Always keep cover visible until `<VideoView>.onFirstFrameRender` actually draws a frame on
  // the new native surface — hiding it on `readyToPlay` alone exposes a dark blink for 1-3 frames.
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [rawBuffering, setRawBuffering] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);
  const [hasError, setHasError] = useState(false);

  const firstFrameFiredRef = useRef(false);
  const appliedResumeTokenRef = useRef(0);
  const pendingResumeMsRef = useRef<number | null>(null);
  const autoRecoveryAttemptedRef = useRef(false);
  const lastKnownPositionSecRef = useRef(0);

  const markFirstFrame = useCallback(() => {
    if (firstFrameFiredRef.current) return;
    firstFrameFiredRef.current = true;
    setFirstFrameReady(true);
    setRawBuffering(false);
    emitSmartFeedCardFirstFrame(postId);
  }, [postId]);

  useEffect(() => {
    return () => {
      clearSmartFeedCardFirstFrame(postId);
    };
  }, [postId]);

  // Configure card-mode player settings immediately upon attach
  useEffect(() => {
    if (!player) return;
    autoRecoveryAttemptedRef.current = false;
    safely(() => {
      if (!player.loop) player.loop = true;
      if (player.playbackRate !== 1) player.playbackRate = 1;
      if (player.timeUpdateEventInterval !== 0) player.timeUpdateEventInterval = 0;
      if (player.muted !== mutedRef.current) player.muted = mutedRef.current;
      const cur = player.currentTime ?? 0;
      if (Number.isFinite(cur) && cur > 0) {
        lastKnownPositionSecRef.current = cur;
      }
      if (isActiveRef.current) {
        pauseOtherSharedVideoPlayers(videoUrl, { rewind: !isSmartFeedStreamSuspended() });
        if (!mutedRef.current) void configureVideoAudioMode().catch(() => { });
        if (!player.playing) player.play();
      } else if (!isSmartFeedStreamSuspended()) {
        if (player.playing) player.pause();
        if (!pendingResumeMsRef.current) {
          lastKnownPositionSecRef.current = 0;
          if (player.status === 'readyToPlay' && (player.currentTime ?? 0) > 0.1) {
            player.currentTime = 0;
          }
        }
      }
    });
  }, [player, videoUrl]);

  // Safety fallback if `onFirstFrameRender` doesn't fire after reattaching an already-playing surface
  useEffect(() => {
    if (firstFrameReady || !player) return;
    let readyAndPlaying = false;
    safely(() => {
      readyAndPlaying = player.status === 'readyToPlay' && player.playing;
    });
    if (!readyAndPlaying) return;
    const timer = setTimeout(() => {
      markFirstFrame();
    }, 80);
    return () => clearTimeout(timer);
  }, [firstFrameReady, markFirstFrame, player, isActive]);

  // Native status / playback listeners (minimal — zero periodic timeUpdate callbacks)
  useEffect(() => {
    if (!player) return;
    const subs = [
      player.addListener('sourceLoad', () => {
        setHasError(false);
        if (pendingResumeMsRef.current != null) {
          const targetSec = Math.max(0, pendingResumeMsRef.current / 1000);
          pendingResumeMsRef.current = null;
          safely(() => {
            if (Math.abs((player.currentTime ?? 0) - targetSec) > 0.5) {
              player.currentTime = targetSec;
            }
          });
        } else if (!isActiveRef.current && !isSmartFeedStreamSuspended()) {
          safely(() => {
            if (player.playing) player.pause();
            if ((player.currentTime ?? 0) > 0.1) player.currentTime = 0;
          });
        }
        if (isActiveRef.current && !player.playing) {
          pauseOtherSharedVideoPlayers(videoUrl, { rewind: !isSmartFeedStreamSuspended() });
          safely(() => player.play());
        }
      }),
      player.addListener('statusChange', ({ status }) => {
        if (status === 'readyToPlay') {
          setRawBuffering(false);
          setHasError(false);
          if (pendingResumeMsRef.current != null) {
            const targetSec = Math.max(0, pendingResumeMsRef.current / 1000);
            pendingResumeMsRef.current = null;
            safely(() => {
              if (Math.abs((player.currentTime ?? 0) - targetSec) > 0.5) {
                player.currentTime = targetSec;
              }
            });
          } else if (!isActiveRef.current && !isSmartFeedStreamSuspended()) {
            safely(() => {
              if (player.playing) player.pause();
              if ((player.currentTime ?? 0) > 0.1) player.currentTime = 0;
            });
          }
          if (isActiveRef.current && !player.playing) {
            pauseOtherSharedVideoPlayers(videoUrl, { rewind: !isSmartFeedStreamSuspended() });
            safely(() => player.play());
          }
        } else if (status === 'loading') {
          if (isActiveRef.current) setRawBuffering(true);
        } else if (status === 'error') {
          // One-shot silent recovery if a recycled player hits a transient surface error during handoff.
          if (!autoRecoveryAttemptedRef.current && isActiveRef.current) {
            autoRecoveryAttemptedRef.current = true;
            const resumeSec =
              pendingResumeMsRef.current != null
                ? Math.max(0, pendingResumeMsRef.current / 1000)
                : lastKnownPositionSecRef.current;
            if (resumeSec > 0) {
              pendingResumeMsRef.current = Math.round(resumeSec * 1000);
            }
            const source = buildCachedSmartFeedVideoSource(videoUrl);
            void player
              .replaceAsync(source)
              .then(() => {
                if (isActiveRef.current) safely(() => player.play());
              })
              .catch(() => {
                setRawBuffering(false);
                setHasError(true);
              });
            return;
          }
          setRawBuffering(false);
          setHasError(true);
        }
      }),
      player.addListener('playingChange', ({ isPlaying }) => {
        if (isPlaying) {
          setRawBuffering(false);
          setHasError(false);
        }
      }),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, [player, videoUrl]);

  // Instant play/pause + reset to 0:00 when swiping to another card
  useEffect(() => {
    if (!player) return;
    safely(() => {
      if (isActive) {
        if (player.muted !== mutedRef.current) player.muted = mutedRef.current;
        pauseOtherSharedVideoPlayers(videoUrl, { rewind: !isSmartFeedStreamSuspended() });
        if (!mutedRef.current) void configureVideoAudioMode().catch(() => { });
        if (!player.playing) player.play();
      } else if (!isSmartFeedStreamSuspended()) {
        player.pause();
        setRawBuffering(false);
        // Card swipe / tab leave: reset playback back to 0:00 so revisiting starts fresh.
        pendingResumeMsRef.current = null;
        lastKnownPositionSecRef.current = 0;
        appliedResumeTokenRef.current = 0;
        if (player.status === 'readyToPlay' && (player.currentTime ?? 0) > 0.05) {
          player.currentTime = 0;
        }
      }
    });
  }, [player, isActive, videoUrl]);

  // Sync mute state immediately
  useEffect(() => {
    if (!player) return;
    safely(() => {
      player.muted = muted;
      if (!muted && isActiveRef.current) {
        void configureVideoAudioMode().catch(() => { });
      }
    });
  }, [player, muted]);

  // Handoff seek when returning from full view (no-op if shared player is already at target time!)
  useEffect(() => {
    if (!player || !isActive || !videoResume || videoResume.token <= 0) return;
    if (appliedResumeTokenRef.current === videoResume.token) return;
    appliedResumeTokenRef.current = videoResume.token;

    const targetSec = Math.max(0, videoResume.positionMs / 1000);
    lastKnownPositionSecRef.current = targetSec;
    if (player.status === 'readyToPlay') {
      safely(() => {
        if (Math.abs((player.currentTime ?? 0) - targetSec) > 0.45) {
          player.currentTime = targetSec;
        }
        if (!mutedRef.current) void configureVideoAudioMode().catch(() => { });
        if (!player.playing) player.play();
      });
    } else {
      pendingResumeMsRef.current = videoResume.positionMs;
      safely(() => {
        if (!mutedRef.current) void configureVideoAudioMode().catch(() => { });
        player.play();
      });
    }
  }, [player, isActive, videoResume]);

  // Grace delay before showing spinner so fast cached/preloaded swipes never flash a loader
  useEffect(() => {
    const needsSpinner = isActive && !hasError && (rawBuffering || !firstFrameReady);
    if (!needsSpinner) {
      setShowSpinner(false);
      return;
    }
    const timer = setTimeout(() => setShowSpinner(true), SPINNER_GRACE_MS);
    return () => clearTimeout(timer);
  }, [isActive, hasError, rawBuffering, firstFrameReady]);

  const handleVideoTap = useCallback(() => {
    if (hasError) return;
    let positionMs = 0;
    try {
      positionMs = Math.max(0, Math.round((player?.currentTime ?? 0) * 1000));
    } catch {
      positionMs = 0;
    }
    onVideoTap?.(positionMs);
  }, [hasError, player, onVideoTap]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = toggleSmartFeedVideoMuted();
    if (!nextMuted) {
      void configureVideoAudioMode().catch(() => { });
    }
  }, []);

  const handleRetry = useCallback(() => {
    if (!player) return;
    setHasError(false);
    setRawBuffering(true);
    const source = buildCachedSmartFeedVideoSource(videoUrl);
    void player
      .replaceAsync(source)
      .then(() => {
        if (isActiveRef.current) safely(() => player.play());
      })
      .catch(() => {
        setHasError(true);
        setRawBuffering(false);
      });
  }, [player, videoUrl]);

  return (
    <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true}>
      {player ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          allowsPictureInPicture={false}
          surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
          onFirstFrameRender={markFirstFrame}
        />
      ) : null}

      {/* Cover stays visible until native first frame renders (zero black flash) */}
      {!firstFrameReady ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <VideoPosterImage
            videoUrl={videoUrl}
            videoThumbnailUrl={videoThumbnailUrl}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            recyclingKey={postId}
          />
        </View>
      ) : null}

      {showSpinner ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color="rgba(255,255,255,0.85)" />
        </View>
      ) : null}

      {hasError ? (
        <View style={styles.errorOverlay}>
          <Ionicons name="alert-circle-outline" size={34} color="#fff" />
          <Text style={styles.errorText}>Couldn't play video</Text>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            onPress={handleRetry}
            activeOpacity={0.85}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.centerOverlay}
          onPress={handleVideoTap}
          activeOpacity={0.92}
          accessibilityRole="button"
          accessibilityLabel="Open video"
        />
      )}

      <TouchableOpacity
        style={styles.heroMuteBtn}
        onPress={handleToggleMute}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute' : 'Mute'}
      >
        <Ionicons
          name={muted ? 'volume-mute' : 'volume-high'}
          size={SMART_FEED_MEDIA_OVERLAY.iconGlyphSize}
          color={SMART_FEED_MEDIA_OVERLAY.iconColor}
        />
      </TouchableOpacity>
    </View>
  );
});

type SmartFeedVideoHeroProps = {
  post: QuestionWithAnswers;
  width: number;
  metrics: SmartFeedPostMediaMetrics;
  scrollY: Animated.Value | Animated.AnimatedInterpolation<number>;
  onVideoTap?: (positionMs: number) => void;
  onOpenPostMenu?: () => void;
  onToggleGrid?: () => void;
  gridActive?: boolean;
  leaderboardRank?: LeaderboardRank;
};

function SmartFeedVideoHeroComponent({
  post,
  width,
  metrics,
  scrollY,
  onVideoTap,
  onOpenPostMenu,
  onToggleGrid,
  gridActive = false,
  leaderboardRank,
}: SmartFeedVideoHeroProps) {
  const isActive = useSmartFeedVideoIsActive(post.id);
  const inFullView = useSmartFeedVideoInFullView(post.id);
  const videoResume = useSmartFeedVideoResume(post.id);
  const muted = useSmartFeedVideoMuted();
  const heroBoxRef = useRef<React.ComponentRef<typeof View>>(null);
  // Only the active card ± 1 keeps a native player mounted; other cards show the
  // poster frame. Prevents iOS AVPlayer / Android MediaCodec exhaustion while pre-buffering neighbors.
  const shouldMountPlayer = useSmartFeedVideoShouldMount(post.id);
  const scrimGradientId = `smart-feed-video-scrim-${post.id}`;

  const minScale = metrics.minOuterHeight / metrics.maxOuterHeight;

  const mediaScale = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, metrics.collapseDistance],
        outputRange: [1, minScale],
        extrapolate: 'clamp',
      }),
    [metrics.collapseDistance, minScale, scrollY],
  );

  const mediaTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, metrics.collapseDistance],
        outputRange: [0, -(metrics.maxOuterHeight * (1 - minScale)) / 2],
        extrapolate: 'clamp',
      }),
    [metrics.collapseDistance, metrics.maxOuterHeight, minScale, scrollY],
  );

  const overlayOpacity = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, metrics.collapseDistance * 0.55, metrics.collapseDistance],
        outputRange: [1, 0.35, 0],
        extrapolate: 'clamp',
      }),
    [metrics.collapseDistance, scrollY],
  );

  const handleCardVideoTap = useCallback(
    (positionMs: number) => {
      if (heroBoxRef.current?.measureInWindow) {
        heroBoxRef.current.measureInWindow((x, y, w, h) => {
          if (w > 20 && h > 20) {
            setSmartFeedHeroRect(post.id, {
              x,
              y,
              width: w,
              height: h,
              borderRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
            });
          }
          onVideoTap?.(positionMs);
        });
        return;
      }
      onVideoTap?.(positionMs);
    },
    [onVideoTap, post.id],
  );

  if (!post.video_url) return null;

  return (
    <View style={styles.fill}>
      <Animated.View
        style={[
          styles.anchor,
          {
            width: metrics.maxOuterWidth,
            height: metrics.maxOuterHeight,
            transform: [{ translateY: mediaTranslateY }, { scale: mediaScale }],
          },
        ]}
      >
        <View
          ref={heroBoxRef}
          collapsable={false}
          style={[
            styles.hero,
            {
              width,
              height: metrics.maxInnerHeight,
              borderRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
              backgroundColor: inFullView ? 'transparent' : '#14141c',
            },
          ]}
        >
          {shouldMountPlayer ? (
            <View
              style={[StyleSheet.absoluteFill, inFullView ? styles.hiddenWhileFullView : null]}
              pointerEvents={inFullView ? 'none' : 'auto'}
            >
              <SmartFeedCardNativePlayer
                key={post.video_url}
                videoUrl={post.video_url}
                videoThumbnailUrl={post.video_thumbnail_url}
                postId={post.id}
                isActive={isActive}
                muted={muted}
                videoResume={videoResume}
                onVideoTap={handleCardVideoTap}
              />
            </View>
          ) : inFullView ? null : (
            <VideoPosterImage
              videoUrl={post.video_url}
              videoThumbnailUrl={post.video_thumbnail_url}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              recyclingKey={post.id}
            />
          )}

          {!inFullView ? (
            <>
              <SmartFeedMediaHeroControls
                gridActive={gridActive}
                onToggleGrid={onToggleGrid}
                onOpenPostMenu={onOpenPostMenu}
                leaderboardRank={leaderboardRank}
              />

              <Animated.View style={[styles.bottomOverlay, { opacity: overlayOpacity }]} pointerEvents="none">
                <Svg width="100%" height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
                  <Defs>
                    <LinearGradient id={scrimGradientId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#1A1A2E" stopOpacity="0" />
                      <Stop offset="0.45" stopColor="#1A1A2E" stopOpacity="0.06" />
                      <Stop offset="1" stopColor="#1A1A2E" stopOpacity="0.52" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${scrimGradientId})`} />
                </Svg>
              </Animated.View>
            </>
          ) : null}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    borderBottomLeftRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
    borderBottomRightRadius: SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS,
  },
  anchor: {
    alignSelf: 'center',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  hero: {
    overflow: 'hidden',
    backgroundColor: '#14141c',
    borderCurve: 'continuous',
  },
  hiddenWhileFullView: {
    opacity: 0,
  },
  bottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '32%',
    zIndex: 2,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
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
});

export const SmartFeedVideoHero = memo(SmartFeedVideoHeroComponent, (prev, next) => {
  return (
    prev.post.id === next.post.id &&
    prev.post.video_url === next.post.video_url &&
    prev.post.video_thumbnail_url === next.post.video_thumbnail_url &&
    prev.width === next.width &&
    prev.metrics === next.metrics &&
    prev.gridActive === next.gridActive &&
    prev.leaderboardRank === next.leaderboardRank &&
    prev.scrollY === next.scrollY
  );
});
