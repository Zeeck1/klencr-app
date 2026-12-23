import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { VideoView } from 'expo-video';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { VideoPosterImage } from './VideoPosterImage';
import { SMART_FEED_GRID_TOGGLE_INSET } from './SmartFeedGridToggleButton';
import { LeaderboardRankPill } from './LeaderboardRankPill';
import { PremiumBlueMark } from './PremiumBlueMark';
import { YouMark } from './YouMark';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import { SurprisedPostTab } from './SurprisedPostTab';
import { SmartFeedFollowLabel } from './SmartFeedFollowLabel';
import { ExpandableTextSection } from './ExpandableTextSection';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { ReactionBar } from './ReactionBar';
import { AiModelLogo } from './AiModelLogo';
import { SmartFeedAdvicesSheet } from './SmartFeedAdvicesSheet';
import {
  clearSmartFeedCardFirstFrame,
  emitSmartFeedCardFirstFrame,
  isSmartFeedStreamSuspended,
  setSmartFeedHeroRect,
  toggleSmartFeedPhotoCleanMode,
  toggleSmartFeedVideoMuted,
  useSmartFeedPhotoCleanMode,
  useSmartFeedVideoInFullView,
  useSmartFeedVideoIsActive,
  useSmartFeedVideoMuted,
  useSmartFeedVideoResume,
  useSmartFeedVideoShouldMount,
  type SmartFeedVideoResume,
} from '../contexts/SmartFeedVideoActiveContext';
import { useTheme } from '../contexts/ThemeContext';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import { useSavePost } from '../hooks/useSavePost';
import { useSmartFeedAuthorFollow } from '../hooks/useSmartFeedAuthorFollow';
import { usePostModerationActions } from '../hooks/usePostModerationActions';
import { configureVideoAudioMode } from '../lib/videoPrefetch';
import {
  buildCachedSmartFeedVideoSource,
  pauseOtherSharedVideoPlayers,
  useSharedVideoPlayer,
} from '../lib/sharedVideoPlayerPool';
import {
  fetchAiAnswerReactions,
  getReactionCounts,
  setPostReactionsHidden,
} from '../lib/api';
import {
  confirmDeleteOwnPost,
  getPostShareUrl,
  subscribePostReactionChanged,
} from '../lib/postActions';
import { showAddedToCollectionsToast } from '../lib/collectionToast';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit } from '../lib/textOverflow';
import { triggerLightHaptic, triggerSelectionHaptic } from '../lib/haptics';
import { SocialLabels } from '../constants/socialLabels';
import { AI_MODEL_ORDER, MODEL_BRAND, type AiModelName } from '../types/models';
import type { AiAnswer, QuestionWithAnswers, ReactionCounts } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import type { MainTabParamList } from '../navigation/types';
import { SMART_FEED_MEDIA_OVERLAY } from '../lib/smartFeedMediaOverlay';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const VIDEO_CARD_RADIUS = 28;
const CAPTION_COLLAPSED_LINES = 2;
const RAIL_BTN_SIZE = 40;
const BELOW_ACTION_BTN_SIZE = 40;
const BELOW_ACTION_ICON_SIZE = 20;
const AI_LOGO_SIZE = 23;
const AUTHOR_AVATAR_SIZE = 36;

function sortAiAnswers(answers?: AiAnswer[]): AiAnswer[] {
  if (!answers || answers.length === 0) return [];
  return [...answers].sort(
    (a, b) => AI_MODEL_ORDER.indexOf(a.model_name) - AI_MODEL_ORDER.indexOf(b.model_name),
  );
}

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
  hideMuteButton?: boolean;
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
  hideMuteButton = false,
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

      {!hideMuteButton ? (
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
      ) : null}
    </View>
  );
});

type SmartFeedVideoHeroProps = {
  post: QuestionWithAnswers;
  width: number;
  viewerUserId?: string;
  onUserPress?: (userId: string) => void;
  onDeleted?: (postId: string) => void;
  onAuthorBlocked?: (authorId: string) => void;
  onOpenInsights?: (postId: string) => void;
  onVideoTap?: (positionMs: number) => void;
  leaderboardRank?: LeaderboardRank;
  onCaptionScrollLockChange?: (locked: boolean) => void;
  openAdvicesRef?: React.MutableRefObject<(() => void) | null>;
};

function SmartFeedVideoHeroComponent({
  post,
  width: _width,
  viewerUserId,
  onUserPress,
  onDeleted,
  onAuthorBlocked,
  onOpenInsights,
  onVideoTap,
  leaderboardRank,
  onCaptionScrollLockChange,
  openAdvicesRef,
}: SmartFeedVideoHeroProps) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const { colors, isDark } = useTheme();
  const isActive = useSmartFeedVideoIsActive(post.id);
  const inFullView = useSmartFeedVideoInFullView(post.id);
  const videoResume = useSmartFeedVideoResume(post.id);
  const muted = useSmartFeedVideoMuted();
  const shouldMountPlayer = useSmartFeedVideoShouldMount(post.id);
  const cleanMode = useSmartFeedPhotoCleanMode();

  const [localReactionCounts, setLocalReactionCounts] = useState<ReactionCounts>(
    post.reaction_counts,
  );
  const [localUserReaction, setLocalUserReaction] = useState(post.user_reaction ?? null);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [captionHasOverflow, setCaptionHasOverflow] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetTab, setSheetTab] = useState<'advice' | 'ai_responses'>('advice');
  const [sheetModel, setSheetModel] = useState<AiModelName | null>(null);
  const [aiReactionTotals, setAiReactionTotals] = useState<Record<string, number>>({});
  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [reactionsHidden, setReactionsHidden] = useState(Boolean(post.reactions_hidden));
  const [menuBusy, setMenuBusy] = useState(false);

  const heroBoxRef = useRef<React.ComponentRef<typeof View>>(null);
  const captionLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lockCaptionScroll = useCallback(() => {
    if (captionLockTimerRef.current) {
      clearTimeout(captionLockTimerRef.current);
      captionLockTimerRef.current = null;
    }
    onCaptionScrollLockChange?.(true);
  }, [onCaptionScrollLockChange]);

  const unlockCaptionScrollSoon = useCallback(() => {
    if (captionLockTimerRef.current) {
      clearTimeout(captionLockTimerRef.current);
    }
    captionLockTimerRef.current = setTimeout(() => {
      captionLockTimerRef.current = null;
      onCaptionScrollLockChange?.(false);
    }, 280);
  }, [onCaptionScrollLockChange]);

  useEffect(() => {
    return () => {
      if (captionLockTimerRef.current) {
        clearTimeout(captionLockTimerRef.current);
        captionLockTimerRef.current = null;
      }
      if (shareDelayTimerRef.current) {
        clearTimeout(shareDelayTimerRef.current);
        shareDelayTimerRef.current = null;
      }
      onCaptionScrollLockChange?.(false);
    };
  }, [onCaptionScrollLockChange]);

  useEffect(() => {
    if (captionExpanded) {
      lockCaptionScroll();
    } else {
      unlockCaptionScrollSoon();
    }
  }, [captionExpanded, lockCaptionScroll, unlockCaptionScrollSoon]);

  useEffect(() => {
    setCaptionExpanded(false);
    setCaptionHasOverflow(false);
    setReactionsHidden(Boolean(post.reactions_hidden));
  }, [post.id, post.reactions_hidden]);

  useEffect(() => {
    setLocalReactionCounts(post.reaction_counts);
    setLocalUserReaction(post.user_reaction ?? null);
  }, [post.reaction_counts, post.user_reaction]);

  useEffect(() => {
    return subscribePostReactionChanged((patch) => {
      if (patch.postId !== post.id) return;
      setLocalReactionCounts(patch.reaction_counts);
      setLocalUserReaction(patch.user_reaction);
    });
  }, [post.id]);

  const sortedAnswers = useMemo(() => sortAiAnswers(post.ai_answers), [post.ai_answers]);

  useEffect(() => {
    const ids = sortedAnswers.map((a) => a.id).filter(Boolean);
    if (ids.length === 0) {
      setAiReactionTotals({});
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      fetchAiAnswerReactions(ids)
        .then((map) => {
          if (cancelled) return;
          const next: Record<string, number> = {};
          for (const id of ids) {
            const c = map[id]?.counts;
            next[id] = (c?.funny ?? 0) + (c?.smart ?? 0) + (c?.god ?? 0);
          }
          setAiReactionTotals(next);
        })
        .catch(() => {
          /* ignore */
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [post.id, sortedAnswers]);

  const handleReactionChanged = useCallback(async () => {
    try {
      const next = await getReactionCounts(post.id);
      setLocalReactionCounts(next);
    } catch {
      /* ReactionBar already updates optimistically */
    }
  }, [post.id]);

  const liveCommentCount = useLiveCommentCount(post.id, post.comment_count);
  const { saved: userSaved, busy: saveBusy, toggle: toggleSave } = useSavePost(
    post.id,
    Boolean(post.user_saved),
  );

  const handleSavePress = useCallback(async () => {
    if (saveBusy) return;
    triggerLightHaptic();
    const wasSaved = userSaved;
    if (!wasSaved) showAddedToCollectionsToast();
    try {
      await toggleSave();
    } catch {
      /* hook reverts optimistic state */
    }
  }, [saveBusy, toggleSave, userSaved]);

  const openAdviceSheet = useCallback(() => {
    setSheetTab('advice');
    setSheetModel(null);
    setSheetVisible(true);
  }, []);

  const openAiResponseSheet = useCallback((model: AiModelName) => {
    triggerSelectionHaptic();
    setSheetTab('ai_responses');
    setSheetModel(model);
    setSheetVisible(true);
  }, []);

  useEffect(() => {
    if (!openAdvicesRef) return;
    openAdvicesRef.current = openAdviceSheet;
    return () => {
      openAdvicesRef.current = null;
    };
  }, [openAdviceSheet, openAdvicesRef]);

  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const { following, followBusy, canToggleFollow, onToggleFollow } = useSmartFeedAuthorFollow(
    post,
    viewerUserId,
  );
  const closePostMenu = useCallback(() => setPostMenuVisible(false), []);
  const { handleCopyLink, handleReport, handleBlock, canBlock } = usePostModerationActions({
    postId: post.id,
    authorId: post.user_id,
    authorDisplayName: post.user?.display_name,
    onMenuClose: closePostMenu,
    onAuthorBlocked,
  });

  const handleDeletePost = useCallback(() => {
    confirmDeleteOwnPost(post.id, {
      onCloseMenu: closePostMenu,
      onDeleted: onDeleted ?? (() => { }),
    });
  }, [closePostMenu, onDeleted, post.id]);

  const handleToggleReactorsHidden = useCallback(async () => {
    const next = !reactionsHidden;
    closePostMenu();
    setReactionsHidden(next);
    setMenuBusy(true);
    try {
      await setPostReactionsHidden(post.id, next);
    } catch {
      setReactionsHidden(!next);
      Alert.alert('Could not update', 'Please try again.');
    } finally {
      setMenuBusy(false);
    }
  }, [closePostMenu, post.id, reactionsHidden]);

  const caption = useMemo(
    () => decodeHtmlEntities(normalizeTextContent(post.question_text ?? '')).trim(),
    [post.question_text],
  );

  const handleSharePost = useCallback(async () => {
    const url = getPostShareUrl(post.id);
    const message = caption ? `${caption}\n\n${url}` : url;
    try {
      await Share.share(Platform.OS === 'ios' ? { message, url } : { message });
    } catch {
      /* user cancelled or share unavailable */
    }
  }, [caption, post.id]);

  const handleMenuSharePress = useCallback(() => {
    triggerLightHaptic();
    closePostMenu();
    if (shareDelayTimerRef.current) {
      clearTimeout(shareDelayTimerRef.current);
    }
    shareDelayTimerRef.current = setTimeout(() => {
      shareDelayTimerRef.current = null;
      void handleSharePost();
    }, Platform.OS === 'ios' ? 320 : 50);
  }, [closePostMenu, handleSharePost]);

  const handleSendToAiStudio = useCallback(() => {
    triggerLightHaptic();
    navigation.navigate('AIStudio', {
      prefillVideoUrl: post.video_url ?? undefined,
      prefillVideoThumbnailUrl: post.video_thumbnail_url ?? null,
      prefillVideoDurationSec: post.video_duration_sec ?? null,
      prefillText: caption || undefined,
      sourceAuthorName: post.user?.display_name ?? 'User',
      sourceAuthorAvatarUrl: post.user?.avatar_url ?? null,
      sourcePost: post,
      prefillNonce: Date.now(),
    });
  }, [caption, navigation, post]);

  const measureHeroRect = useCallback(() => {
    if (!heroBoxRef.current?.measureInWindow) return;
    heroBoxRef.current.measureInWindow((x, y, w, h) => {
      if (w > 20 && h > 20) {
        setSmartFeedHeroRect(post.id, {
          x,
          y,
          width: w,
          height: h,
          borderRadius: VIDEO_CARD_RADIUS,
        });
      }
    });
  }, [post.id]);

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
              borderRadius: VIDEO_CARD_RADIUS,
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

  const handleToggleTopMute = useCallback(() => {
    triggerLightHaptic();
    const nextMuted = toggleSmartFeedVideoMuted();
    if (!nextMuted) {
      void configureVideoAudioMode().catch(() => { });
    }
  }, []);

  if (!post.video_url) return null;

  const topGradId = `video-card-top-scrim-${post.id}`;
  const bottomGradId = `video-card-bottom-scrim-${post.id}`;
  const displayName = post.user?.display_name ?? 'User';
  const collapsedCaption = caption.replace(/\n{2,}/g, '\n');

  return (
    <View style={styles.outerWrap}>
      <View
        ref={heroBoxRef}
        onLayout={measureHeroRect}
        onTouchStart={measureHeroRect}
        collapsable={false}
        style={[
          styles.cardShadowWrap,
          {
            shadowOpacity: inFullView ? 0 : isDark ? 0.45 : 0.24,
            backgroundColor: inFullView ? 'transparent' : '#12121A',
          },
        ]}
      >
        <View
          style={[
            styles.cardRoot,
            {
              borderColor: inFullView
                ? 'transparent'
                : isDark
                  ? 'rgba(255,255,255,0.12)'
                  : 'rgba(255,255,255,0.92)',
              backgroundColor: inFullView ? 'transparent' : '#12121A',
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
                hideMuteButton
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

          {!cleanMode ? (
            <>
              <View style={styles.topScrim} pointerEvents="none">
                <Svg width="100%" height="100%" preserveAspectRatio="none">
                  <Defs>
                    <LinearGradient id={topGradId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#000000" stopOpacity="0.22" />
                      <Stop offset="1" stopColor="#000000" stopOpacity="0" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${topGradId})`} />
                </Svg>
              </View>

              <View style={styles.bottomScrim} pointerEvents="none">
                <Svg width="100%" height="100%" preserveAspectRatio="none">
                  <Defs>
                    <LinearGradient id={bottomGradId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                      <Stop offset="0.38" stopColor="#000000" stopOpacity="0.1" />
                      <Stop offset="0.72" stopColor="#000000" stopOpacity="0.34" />
                      <Stop offset="1" stopColor="#000000" stopOpacity="0.54" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${bottomGradId})`} />
                </Svg>
              </View>
            </>
          ) : null}

          <View style={styles.topBar} pointerEvents="box-none">
            <View style={styles.topBarLeft} pointerEvents="box-none">
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => {
                  triggerLightHaptic();
                  toggleSmartFeedPhotoCleanMode();
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={cleanMode ? 'Show card details' : 'Hide card details'}
                accessibilityState={{ selected: cleanMode }}
              >
                <Ionicons
                  name={cleanMode ? 'contract-outline' : 'expand-outline'}
                  size={20}
                  color="#FFFFFF"
                  style={styles.topIconGlyph}
                />
              </TouchableOpacity>
              {!cleanMode && leaderboardRank ? (
                <LeaderboardRankPill rank={leaderboardRank} variant="badge" />
              ) : null}
            </View>

            {!cleanMode ? (
              <View style={styles.topBarRight} pointerEvents="box-none">
                <TouchableOpacity
                  style={styles.topIconBtn}
                  onPress={handleToggleTopMute}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={muted ? 'Unmute' : 'Mute'}
                >
                  <Ionicons
                    name={muted ? 'volume-mute' : 'volume-high'}
                    size={20}
                    color="#FFFFFF"
                    style={styles.topIconGlyph}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.topMenuBtn}
                  onPress={() => setPostMenuVisible(true)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Post options"
                >
                  <Ionicons
                    name="ellipsis-horizontal"
                    size={20}
                    color="#FFFFFF"
                    style={styles.topIconGlyph}
                  />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {!cleanMode && sortedAnswers.length > 0 ? (
            <View style={styles.rightRail} pointerEvents="box-none">
              {sortedAnswers.map((ans) => {
                const totalReacts = aiReactionTotals[ans.id] ?? 0;
                const isAiActive =
                  sheetVisible && sheetTab === 'ai_responses' && sheetModel === ans.model_name;
                return (
                  <TouchableOpacity
                    key={ans.id || ans.model_name}
                    style={styles.railHit}
                    onPress={() => openAiResponseSheet(ans.model_name)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${MODEL_BRAND[ans.model_name]} AI response, ${totalReacts} reactions`}
                  >
                    <View style={[styles.aiRailBtn, isAiActive ? styles.railGlassBtnActive : null]}>
                      <AiModelLogo model={ans.model_name} size={AI_LOGO_SIZE} isDark />
                      <View style={styles.aiPlainCountBadge}>
                        <Text style={styles.aiPlainCountBadgeText}>
                          {totalReacts > 99 ? '99+' : totalReacts}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {!cleanMode ? (
            <View style={styles.bottomLeftStack} pointerEvents="box-none">
              <View style={styles.authorRow}>
                <TouchableOpacity
                  onPress={() => {
                    const targetId = post.user?.id ?? post.user_id;
                    if (targetId && onUserPress) onUserPress(targetId);
                  }}
                  activeOpacity={0.85}
                  disabled={!onUserPress}
                >
                  <View style={styles.authorAvatar}>
                    {post.user?.avatar_url ? (
                      <Image
                        source={{ uri: post.user.avatar_url }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={styles.authorAvatarInitial}>
                        {displayName[0]?.toUpperCase() ?? 'U'}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>

                <View style={styles.authorMeta}>
                  <View style={styles.authorNameRow}>
                    <TouchableOpacity
                      style={styles.authorNameTap}
                      onPress={() => {
                        const targetId = post.user?.id ?? post.user_id;
                        if (targetId && onUserPress) onUserPress(targetId);
                      }}
                      activeOpacity={0.85}
                      disabled={!onUserPress}
                    >
                      <Text style={styles.authorName} numberOfLines={1}>
                        {displayName}
                      </Text>
                      {post.user?.is_premium ? <PremiumBlueMark size={13} /> : null}
                      {isOwnPost ? <YouMark /> : null}
                    </TouchableOpacity>
                    {canToggleFollow && !isOwnPost ? (
                      <SmartFeedFollowLabel
                        following={following}
                        busy={followBusy}
                        onPress={() => void onToggleFollow()}
                        compact
                        borderless
                      />
                    ) : null}
                  </View>
                  <View style={styles.timeRow}>
                    <PostVisibilityIcon
                      visibility={post.visibility}
                      color="rgba(255,255,255,0.52)"
                      size={11}
                    />
                    <Text style={styles.timeText} numberOfLines={1}>
                      {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
                    </Text>
                  </View>
                </View>
              </View>

              {post.is_surprised ? (
                <View style={styles.surprisedWrap}>
                  <SurprisedPostTab noOuterMargin />
                </View>
              ) : null}

              {caption.length > 0 ? (
                captionExpanded ? (
                  <ScrollView
                    style={styles.captionExpandedScroll}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    bounces={false}
                    onTouchStart={lockCaptionScroll}
                    onScrollBeginDrag={lockCaptionScroll}
                    onStartShouldSetResponder={() => true}
                    onMoveShouldSetResponder={() => true}
                    onStartShouldSetResponderCapture={() => {
                      lockCaptionScroll();
                      return false;
                    }}
                    onMoveShouldSetResponderCapture={() => {
                      lockCaptionScroll();
                      return false;
                    }}
                    onResponderTerminationRequest={() => false}
                  >
                    <View style={styles.captionExpandedBackdrop}>
                      <ExpandableTextSection
                        expandable={captionHasOverflow || captionExpanded}
                        expanded={captionExpanded}
                        onToggle={() => setCaptionExpanded((v) => !v)}
                        captureTouches
                        pressTarget="all"
                        linkStyle={styles.captionMoreLink}
                        linkContainerStyle={styles.captionMoreHit}
                      >
                        <QuestionBodyWithHashtags
                          text={caption}
                          style={styles.captionText}
                          disableCollapsedMinHeight
                        />
                      </ExpandableTextSection>
                    </View>
                  </ScrollView>
                ) : (
                  <View style={styles.captionCollapsedWrap}>
                    <ExpandableTextSection
                      expandable={captionHasOverflow || captionExpanded}
                      expanded={captionExpanded}
                      onToggle={() => setCaptionExpanded((v) => !v)}
                      captureTouches
                      pressTarget="text"
                      linkStyle={styles.captionMoreLink}
                      linkContainerStyle={styles.captionMoreHit}
                    >
                      <QuestionBodyWithHashtags
                        text={collapsedCaption}
                        style={styles.captionText}
                        numberOfLines={CAPTION_COLLAPSED_LINES}
                        disableCollapsedMinHeight
                        onTextLayout={(e) => {
                          if (textExceedsLineLimit(e, collapsedCaption, CAPTION_COLLAPSED_LINES)) {
                            setCaptionHasOverflow(true);
                          }
                        }}
                      />
                    </ExpandableTextSection>
                  </View>
                )
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.belowCardRow,
          cleanMode ? styles.belowCardRowHidden : null,
        ]}
        pointerEvents={cleanMode ? 'none' : 'auto'}
      >
        <View style={styles.belowReactionWrap}>
          <ReactionBar
            postId={post.id}
            counts={localReactionCounts}
            userReaction={localUserReaction}
            onReactionChange={() => {
              void handleReactionChanged();
            }}
            variant="circle"
          />
        </View>

        <View style={styles.belowActionGroup}>
          <TouchableOpacity
            style={styles.railHit}
            onPress={handleSendToAiStudio}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Send to AI Studio"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
              ]}
            >
              <Ionicons
                name="sparkles-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={colors.text}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => {
              triggerLightHaptic();
              openAdviceSheet();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Advice"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
                sheetVisible && sheetTab === 'advice'
                  ? {
                    backgroundColor: colors.primary + '22',
                    borderColor: colors.primary + '66',
                  }
                  : null,
              ]}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={sheetVisible && sheetTab === 'advice' ? colors.primary : colors.text}
              />
              {liveCommentCount > 0 ? (
                <View style={[styles.railCountBadge, { backgroundColor: colors.primary }]}>
                  <Text style={styles.railCountBadgeText}>
                    {liveCommentCount > 99 ? '99+' : liveCommentCount}
                  </Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => void handleSavePress()}
            disabled={saveBusy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={
              userSaved ? SocialLabels.removeFromCollection : SocialLabels.collectPost
            }
            accessibilityState={{ selected: userSaved, disabled: saveBusy }}
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
                userSaved
                  ? {
                    backgroundColor: colors.primary + '22',
                    borderColor: colors.primary + '66',
                  }
                  : null,
              ]}
            >
              <Ionicons
                name={userSaved ? 'bookmark' : 'bookmark-outline'}
                size={BELOW_ACTION_ICON_SIZE}
                color={userSaved ? colors.primary : colors.text}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => {
              triggerLightHaptic();
              void handleSharePost();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Share post"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
              ]}
            >
              <Ionicons
                name="arrow-redo-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={colors.text}
              />
            </View>
          </TouchableOpacity>
        </View>
      </View>

      <SmartFeedAdvicesSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        postId={post.id}
        adviceCount={liveCommentCount}
        aiAnswers={post.ai_answers}
        initialTab={sheetTab}
        initialModel={sheetModel}
        onUserPress={onUserPress}
      />

      <Modal
        visible={postMenuVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closePostMenu}
      >
        <View style={styles.menuRoot}>
          <Pressable
            style={[styles.menuBackdrop, { backgroundColor: colors.overlay }]}
            onPress={closePostMenu}
          />
          <View
            style={[
              styles.menuSheet,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.borderLight,
                paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.sm,
              },
            ]}
          >
            <View style={[styles.menuHandle, { backgroundColor: colors.border }]} />
            {isOwnPost ? (
              <>
                {onOpenInsights ? (
                  <>
                    <TouchableOpacity
                      style={styles.menuRow}
                      onPress={() => {
                        closePostMenu();
                        onOpenInsights(post.id);
                      }}
                      activeOpacity={0.65}
                      accessibilityRole="button"
                      accessibilityLabel="View post insights"
                    >
                      <Ionicons
                        name="analytics-outline"
                        size={22}
                        color={colors.primary}
                        style={styles.menuRowIcon}
                      />
                      <Text style={[styles.menuRowLabel, { color: colors.text }]}>Insights</Text>
                    </TouchableOpacity>
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                  </>
                ) : null}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => void handleToggleReactorsHidden()}
                  disabled={menuBusy}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel={
                    reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'
                  }
                >
                  <Ionicons
                    name={reactionsHidden ? 'eye-outline' : 'eye-off-outline'}
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>
                    {reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'}
                  </Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleMenuSharePress}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Share"
                >
                  <Ionicons
                    name="share-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Share</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons
                    name="link-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Copy link</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleDeletePost}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Delete post"
                >
                  <Ionicons
                    name="trash-outline"
                    size={22}
                    color={colors.error}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.error }]}>Delete post</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleReport}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Report"
                >
                  <Ionicons
                    name="flag-outline"
                    size={22}
                    color={colors.warning}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Report</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleBlock}
                  disabled={!canBlock}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Block"
                >
                  <Ionicons
                    name="ban-outline"
                    size={22}
                    color={colors.error}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.error }]}>Block</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleMenuSharePress}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Share"
                >
                  <Ionicons
                    name="share-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Share</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons
                    name="link-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Copy link</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity
              style={[styles.menuCancel, { backgroundColor: colors.borderLight }]}
              onPress={closePostMenu}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={[styles.menuCancelLabel, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    flex: 1,
    width: '100%',
    flexDirection: 'column',
  },
  cardShadowWrap: {
    flex: 1,
    width: '100%',
    borderRadius: VIDEO_CARD_RADIUS,
    borderCurve: 'continuous',
    backgroundColor: '#12121A',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 22,
    elevation: 12,
  },
  cardRoot: {
    flex: 1,
    width: '100%',
    borderRadius: VIDEO_CARD_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    backgroundColor: '#12121A',
  },
  hiddenWhileFullView: {
    opacity: 0,
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 82,
    zIndex: 2,
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '40%',
    zIndex: 2,
  },
  topBar: {
    position: 'absolute',
    top: SMART_FEED_GRID_TOGGLE_INSET,
    left: SMART_FEED_GRID_TOGGLE_INSET,
    right: SMART_FEED_GRID_TOGGLE_INSET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 7,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  topIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topIconGlyph: {
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  topMenuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightRail: {
    position: 'absolute',
    right: 12,
    bottom: 14,
    alignItems: 'center',
    gap: 10,
    zIndex: 8,
  },
  railHit: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  aiRailBtn: {
    width: RAIL_BTN_SIZE,
    height: RAIL_BTN_SIZE,
    borderRadius: RAIL_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  railGlassBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.38)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.72)',
  },
  aiPlainCountBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiPlainCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  railCountBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#6C5CE7',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  bottomLeftStack: {
    position: 'absolute',
    left: 14,
    right: RAIL_BTN_SIZE + 24,
    bottom: 14,
    flexDirection: 'column',
    zIndex: 7,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  authorAvatar: {
    width: AUTHOR_AVATAR_SIZE,
    height: AUTHOR_AVATAR_SIZE,
    borderRadius: AUTHOR_AVATAR_SIZE / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6C5CE7',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    flexShrink: 0,
  },
  authorAvatarInitial: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  authorNameTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minWidth: 0,
  },
  authorName: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    color: 'rgba(255,255,255,0.56)',
    fontSize: 11,
    fontWeight: '500',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  surprisedWrap: {
    marginTop: 5,
    marginBottom: 1,
    alignSelf: 'flex-start',
  },
  captionCollapsedWrap: {
    marginTop: 6,
  },
  captionExpandedScroll: {
    marginTop: 6,
    maxHeight: 140,
  },
  captionExpandedBackdrop: {},
  captionText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  captionMoreLink: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  captionMoreHit: {
    paddingVertical: 2,
  },
  belowCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    height: BELOW_ACTION_BTN_SIZE,
    marginTop: 10,
    paddingHorizontal: 2,
  },
  belowCardRowHidden: {
    opacity: 0,
  },
  belowReactionWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  belowActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  belowActionBtn: {
    width: BELOW_ACTION_BTN_SIZE,
    height: BELOW_ACTION_BTN_SIZE,
    borderRadius: BELOW_ACTION_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
    overflow: 'visible',
  },
  menuRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  menuSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  menuHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: Spacing.sm,
  },
  menuRowIcon: {
    marginRight: 12,
  },
  menuRowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
  },
  menuCancel: {
    marginTop: Spacing.sm,
    paddingVertical: 13,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuCancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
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

export const SmartFeedVideoHero = memo(SmartFeedVideoHeroComponent);
