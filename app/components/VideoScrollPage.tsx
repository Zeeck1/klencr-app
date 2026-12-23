import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Platform,
  useWindowDimensions,
  Modal,
  Alert,
  PanResponder,
  Animated,
  BackHandler,
  Share,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { VideoView, type VideoPlayer } from 'expo-video';
import { ResizeMode } from '../lib/expoAvCompat';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import { triggerSelectionHaptic } from '../lib/haptics';
import { BlurView } from 'expo-blur';

import { fetchPostById, setPostReactionsHidden, fetchAiAnswerReactions } from '../lib/api';
import { supabase } from '../lib/supabase';
import { confirmDeleteOwnPost } from '../lib/postActions';
import { configureVideoAudioMode } from '../lib/videoPrefetch';
import {
  buildCachedSmartFeedVideoSource,
  useSharedVideoPlayer,
} from '../lib/sharedVideoPlayerPool';
import { getPostShareUrl, subscribePostReactionChanged, type PostReactionPatch } from '../lib/postActions';
import type { MainTabParamList } from '../navigation/types';
import { decodeHtmlEntities, normalizeTextContent, prepareAiResponseText, resolveAiAnswerDisplay } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit } from '../lib/textOverflow';
import { useTheme } from '../contexts/ThemeContext';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { PostVisibilityIcon } from '../components/PostVisibilityIcon';
import { ReactionBar } from '../components/ReactionBar';
import { VideoPosterImage } from '../components/VideoPosterImage';
import { useSavePost } from '../hooks/useSavePost';
import { usePostModerationActions } from '../hooks/usePostModerationActions';
import { ExpandableAiResponseText } from '../components/ExpandableAiResponseText';
import { QuestionBodyWithHashtags } from '../components/QuestionBodyWithHashtags';
import { ExpandableTextSection } from '../components/ExpandableTextSection';
import { SurprisedPostTab } from '../components/SurprisedPostTab';
import { AiModelLogo } from '../components/AiModelLogo';
import type { AiAnswer, QuestionWithAnswers } from '../types/database';
import type { AiModelName } from '../types/models';
import { AI_MODELS, MODEL_BRAND, getModelAccent } from '../types/models';
import { FontSize, Spacing, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { showAddedToCollectionsToast } from '../lib/collectionToast';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';

const MODEL_ORDER: AiModelName[] = ['claude', 'chatgpt', 'gemini', 'grok'];
const TABLET_SHORT_SIDE_MIN = 600;
const LARGE_TABLET_LONG_SIDE_MIN = 1024;
const TABLET_VIDEO_MAX_WIDTH = 480;
const LARGE_TABLET_VIDEO_MAX_WIDTH = 560;
const DEFAULT_VIDEO_ASPECT = 9 / 16;
const PORTRAIT_MAX_ASPECT = 0.95;
const LANDSCAPE_MIN_ASPECT = 1.05;
const SWIPE_UP_OPEN_COMMENTS_PX = 48;
const SWIPE_UP_VELOCITY = 0.24;
const GESTURE_AXIS_RATIO = 1.45;
const GESTURE_AXIS_THRESHOLD_PX = 10;
const PROGRESS_BAR_AUTO_HIDE_MS = 3000;
const PROGRESS_BAR_FADE_IN_MS = 160;
const PROGRESS_BAR_FADE_OUT_MS = 320;
const PROGRESS_BAR_SLOT_HEIGHT = 34;
const PINCH_ENTER_FULLSCREEN_SCALE = 1.12;
const PINCH_EXIT_FULLSCREEN_SCALE = 0.9;
const CLEAN_FULLSCREEN_FADE_MS = 180;

type VideoFrameLayout = {
  columnWidth: number;
  frameWidth: number;
  frameHeight: number;
  frameTop: number;
  frameLeft: number;
  resizeMode: ResizeMode;
};

function normalizeVideoAspect(natural?: {
  width: number;
  height: number;
  orientation?: 'portrait' | 'landscape';
}): number | null {
  if (!natural?.width || !natural?.height) return null;

  let w = natural.width;
  let h = natural.height;

  // iOS/iPad often reports storage dimensions — honor orientation metadata.
  if (natural.orientation === 'landscape' && w < h) {
    [w, h] = [h, w];
  } else if (natural.orientation === 'portrait' && w > h) {
    [w, h] = [h, w];
  }

  const aspect = w / h;
  return Number.isFinite(aspect) && aspect > 0 ? aspect : null;
}

function fitAspectInBox(
  aspect: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  let width = maxWidth;
  let height = width / aspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * aspect;
  }
  return { width, height };
}

/** Size the video frame from detected aspect ratio — portrait fills tall, landscape letterboxes. */
function computeVideoFrame(
  videoAspect: number,
  screenWidth: number,
  pageHeight: number,
  tabletVideoWidth: number,
  topInset: number,
  bottomInset: number,
  isTablet: boolean,
  isLargeTablet: boolean,
  cleanFullscreen = false,
): VideoFrameLayout {
  const isLandscape = videoAspect >= LANDSCAPE_MIN_ASPECT;
  const isPortrait = videoAspect <= PORTRAIT_MAX_ASPECT;

  if (cleanFullscreen) {
    if (isPortrait) {
      return {
        columnWidth: screenWidth,
        frameWidth: screenWidth,
        frameHeight: pageHeight,
        frameTop: 0,
        frameLeft: 0,
        resizeMode: ResizeMode.COVER,
      };
    }
    const { width: frameWidth, height: frameHeight } = fitAspectInBox(
      videoAspect,
      screenWidth,
      pageHeight,
    );
    return {
      columnWidth: screenWidth,
      frameWidth,
      frameHeight,
      frameTop: Math.round((pageHeight - frameHeight) / 2),
      frameLeft: Math.round((screenWidth - frameWidth) / 2),
      resizeMode: ResizeMode.CONTAIN,
    };
  }

  if (isLandscape) {
    const columnWidth = screenWidth;

    if (isTablet) {
      const horizontalPad = isLargeTablet ? 36 : 24;
      const topPad = topInset + 52;
      const bottomPad = bottomInset + 210;
      const maxW = screenWidth - horizontalPad * 2;
      const maxH = Math.max(160, pageHeight - topPad - bottomPad);
      const { width: frameWidth, height: frameHeight } = fitAspectInBox(
        videoAspect,
        maxW,
        maxH,
      );

      return {
        columnWidth,
        frameWidth,
        frameHeight,
        frameTop: Math.round(topPad + (maxH - frameHeight) / 2),
        frameLeft: Math.round((columnWidth - frameWidth) / 2),
        resizeMode: ResizeMode.CONTAIN,
      };
    }

    const maxFrameWidth = screenWidth * 0.98;
    const maxFrameHeight = pageHeight * 0.56;
    const { width: frameWidth, height: frameHeight } = fitAspectInBox(
      videoAspect,
      maxFrameWidth,
      maxFrameHeight,
    );

    return {
      columnWidth,
      frameWidth,
      frameHeight,
      frameTop: Math.round((pageHeight - frameHeight) / 2),
      frameLeft: Math.round((columnWidth - frameWidth) / 2),
      resizeMode: ResizeMode.CONTAIN,
    };
  }

  if (isPortrait) {
    const columnWidth = isTablet ? tabletVideoWidth : screenWidth;
    const frameWidth = columnWidth;

    if (isTablet) {
      // iPad/tablet: centered  column, portrait clips fill column height.
      return {
        columnWidth,
        frameWidth,
        frameHeight: pageHeight,
        frameTop: 0,
        frameLeft: 0,
        resizeMode: ResizeMode.COVER,
      };
    }

    // Phone: full-bleed portrait like — no letterbox gaps.
    return {
      columnWidth,
      frameWidth: columnWidth,
      frameHeight: pageHeight,
      frameTop: 0,
      frameLeft: 0,
      resizeMode: ResizeMode.COVER,
    };
  }

  // Near-square clips
  const columnWidth = isTablet ? tabletVideoWidth : screenWidth;
  const maxSize = isTablet
    ? Math.min(columnWidth, pageHeight * (isLargeTablet ? 0.78 : 0.72))
    : Math.min(columnWidth, pageHeight * 0.72);
  return {
    columnWidth,
    frameWidth: maxSize,
    frameHeight: maxSize,
    frameTop: Math.round((pageHeight - maxSize) / 2),
    frameLeft: Math.round((columnWidth - maxSize) / 2),
    resizeMode: ResizeMode.CONTAIN,
  };
}

type VideoScrollLayout = {
  screenWidth: number;
  screenHeight: number;
  videoWidth: number;
  pageHeight: number;
  isTablet: boolean;
  isLargeTablet: boolean;
};

export function getVideoScrollLayout(screenWidth: number, screenHeight: number): VideoScrollLayout {
  const shortSide = Math.min(screenWidth, screenHeight);
  const longSide = Math.max(screenWidth, screenHeight);
  const isTablet =
    shortSide >= TABLET_SHORT_SIDE_MIN ||
    (Platform.OS === 'ios' && Platform.isPad === true);
  const isLargeTablet = isTablet && longSide >= LARGE_TABLET_LONG_SIDE_MIN;

  if (!isTablet) {
    return {
      screenWidth,
      screenHeight,
      videoWidth: screenWidth,
      pageHeight: screenHeight,
      isTablet: false,
      isLargeTablet: false,
    };
  }

  const maxColumnWidth = isLargeTablet ? LARGE_TABLET_VIDEO_MAX_WIDTH : TABLET_VIDEO_MAX_WIDTH;
  const widthFromHeight = screenHeight * (9 / 16);
  const videoWidth = Math.round(
    Math.min(widthFromHeight, maxColumnWidth, screenWidth * 0.88),
  );

  return {
    screenWidth,
    screenHeight,
    videoWidth,
    pageHeight: screenHeight,
    isTablet: true,
    isLargeTablet,
  };
}

/** Scale bottom chrome + right rail for phone/tablet sizes. */
function getVideoOverlayMetrics(
  screenWidth: number,
  screenHeight: number,
  bottomInset: number,
) {
  const isSmallScreen = screenWidth < 380;
  const isCompactHeight = screenHeight < 740;
  const isLargePhone = screenWidth >= 414 && screenHeight >= 800;

  const actionSize = isSmallScreen ? 40 : isCompactHeight ? 44 : isLargePhone ? 50 : 46;
  const actionIconSize = isSmallScreen ? 20 : isCompactHeight ? 21 : 23;
  const authorAvatarSize = isSmallScreen ? 28 : 32;
  const overlayGap = 0;
  const overlayPadTop = 0;
  const actionGroupGap = isSmallScreen ? Spacing.sm : Spacing.md;
  const controlDockGap = isSmallScreen ? Spacing.sm : Spacing.md;
  const bottomPadding = Math.max(bottomInset, isCompactHeight ? 3 : 6);
  const reactionMaxWidth = Math.round(screenWidth * (isSmallScreen ? 0.56 : 0.6));

  return {
    isSmallScreen,
    isCompactHeight,
    actionSize,
    actionIconSize,
    authorAvatarSize,
    overlayGap,
    overlayPadTop,
    actionGroupGap,
    controlDockGap,
    bottomPadding,
    reactionMaxWidth,
  };
}

function isMediaPlaceholder(text: string): boolean {
  return text === '(Image analysis)' || text === '(Video analysis)';
}

function videoCaption(post: QuestionWithAnswers): string {
  if (isMediaPlaceholder(post.question_text)) return '';
  return normalizeTextContent(decodeHtmlEntities(post.question_text));
}

function sortedAnswers(post: QuestionWithAnswers): AiAnswer[] {
  return MODEL_ORDER.map((m) => post.ai_answers.find((a) => a.model_name === m)).filter(
    (a): a is AiAnswer => Boolean(a),
  );
}

const CAPTION_COLLAPSED_LINES = 2;
const AI_ANSWER_COLLAPSED_LINES = 3;
const EXPANDED_TEXT_BACKDROP = 'rgba(0, 0, 0, 0.29)';

const NORMAL_PLAYBACK_RATE = 1;
const FAST_PLAYBACK_RATE = 2;
const SPEED_HOLD_EDGE_MIN_WIDTH = 72;
const SPEED_HOLD_EDGE_WIDTH_RATIO = 0.22;

function GlassCard({ children, style }: { children: React.ReactNode; style?: object }) {
  if (Platform.OS === 'ios') {
    return (
      <BlurView intensity={48} tint="dark" style={[styles.glassCard, style]}>
        {children}
      </BlurView>
    );
  }
  return <View style={[styles.glassCard, styles.glassCardAndroid, style]}>{children}</View>;
}

function readPlayerNaturalSize(
  player: VideoPlayer | null,
): { width: number; height: number; orientation: 'portrait' | 'landscape' } | undefined {
  if (!player) return undefined;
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

function safelyPlayer(fn: () => void): void {
  try {
    fn();
  } catch {
    /* player already released */
  }
}

export function VideoScrollPage({
  post,
  isActive,
  shouldMountPlayer = true,
  keepPlayingOnUnmount = true,
  suppressPauseOnBlur = false,
  isFocused,
  screenWidth,
  videoWidth,
  pageHeight,
  topInset,
  bottomInset,
  isTablet = false,
  isLargeTablet = false,
  onUserPress,
  onOpenComments,
  onOpenAiResponses,
  onDismissFullView,
  onPostUpdated,
  onDeleted,
  onAuthorBlocked,
  viewerUserId,
  onAiSectionTouchLockChange,
  onProgressScrubLockChange,
  onSwipeUpLockChange,
  onPositionChange,
  onCleanFullscreenChange,
  initialPositionMs = 0,
  controlsOpacity,
  onVideoFrameChange,
}: {
  post: QuestionWithAnswers;
  isActive: boolean;
  /** When false, show poster only — keeps at most active ± 1 native players alive. */
  shouldMountPlayer?: boolean;
  /** Keep pooled player running briefly on unmount for seamless return handoff to Smart Feed card. */
  keepPlayingOnUnmount?: boolean;
  /** Do not pause the shared player on blur while detaching for card handoff. */
  suppressPauseOnBlur?: boolean;
  isFocused: boolean;
  screenWidth: number;
  videoWidth: number;
  pageHeight: number;
  topInset: number;
  bottomInset: number;
  isTablet?: boolean;
  isLargeTablet?: boolean;
  onUserPress: (userId: string) => void;
  onOpenComments: () => void;
  onOpenAiResponses?: (model?: AiModelName) => void;
  onDismissFullView?: () => void;
  onPostUpdated: (post: QuestionWithAnswers) => void;
  onDeleted?: (postId: string) => void;
  onAuthorBlocked?: (authorId: string) => void;
  viewerUserId?: string | null;
  /** While true, parent FlatList must not page (touch started in expanded AI section). */
  onAiSectionTouchLockChange?: (locked: boolean) => void;
  /** While true, parent FlatList must not page (user is scrubbing the progress bar). */
  onProgressScrubLockChange?: (locked: boolean) => void;
  /** While true, parent FlatList must not page (user is swiping up for comments). */
  onSwipeUpLockChange?: (locked: boolean) => void;
  /** Current playback position (ms) for parent handoff (e.g. Smart Feed return). */
  onPositionChange?: (positionMs: number) => void;
  /** Notifies parent (e.g. SmartFeedVideoDetailScreen) to hide external chrome like Back button & StatusBar. */
  onCleanFullscreenChange?: (cleanFullscreen: boolean) => void;
  /** Seek to this position (ms) when the video first loads. Only used for initial page. */
  initialPositionMs?: number;
  /** External fade multiplier (0..1) applied to overlay controls while morphing to/from a card frame. */
  controlsOpacity?: SharedValue<number>;
  /** Reports the computed inner video frame rect whenever layout or aspect resolves. */
  onVideoFrameChange?: (frame: {
    frameWidth: number;
    frameHeight: number;
    frameLeft: number;
    frameTop: number;
  }) => void;
}) {
  const { colors } = useTheme();
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  // Acquire the exact same shared VideoPlayer used by SmartFeedVideoHero — instant zero-lag handoff!
  const sharedPlayer = useSharedVideoPlayer(shouldMountPlayer ? post.video_url : null, {
    muted: false,
    keepPlayingOnUnmount,
  });
  const initialReady = Boolean(sharedPlayer && sharedPlayer.status === 'readyToPlay');
  const initialAspect = useMemo(
    () => normalizeVideoAspect(readPlayerNaturalSize(sharedPlayer)) ?? DEFAULT_VIDEO_ASPECT,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [post.id],
  );
  const [ready, setReady] = useState(initialReady);
  const [paused, setPaused] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [aiExpanded, setAiExpanded] = useState(false);
  const [aiRepliesVisible, setAiRepliesVisible] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [captionHasOverflow, setCaptionHasOverflow] = useState(false);
  const [aiReactionTotals, setAiReactionTotals] = useState<Record<string, number>>({});
  const [isFastForwarding, setIsFastForwarding] = useState(false);
  const [videoAspect, setVideoAspect] = useState(initialAspect);
  const [playbackPositionMs, setPlaybackPositionMs] = useState(() =>
    sharedPlayer ? Math.max(0, Math.round((sharedPlayer.currentTime ?? 0) * 1000)) : initialPositionMs,
  );
  const [playbackDurationMs, setPlaybackDurationMs] = useState(() =>
    sharedPlayer && sharedPlayer.duration > 0 ? Math.round(sharedPlayer.duration * 1000) : 0,
  );
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [progressControlsVisible, setProgressControlsVisible] = useState(false);
  const progressBarWidthRef = useRef(0);
  const isScrubbingRef = useRef(false);
  const suppressNextVideoTapRef = useRef(false);
  const progressBarSV = useSharedValue(0);
  const hideProgressControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackPositionMsRef = useRef(playbackPositionMs);
  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [reactionsHidden, setReactionsHidden] = useState(!!post.reactions_hidden);
  const [menuBusy, setMenuBusy] = useState(false);
  const [cleanFullscreen, setCleanFullscreen] = useState(false);
  const cleanFullscreenSV = useSharedValue(false);
  const pinchScaleSV = useSharedValue(1);
  const pinchTriggeredSV = useSharedValue(false);
  const overlayOpacitySV = useSharedValue(1);
  const pinchSuppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiSectionScrollMaxHeight = Math.min(pageHeight * 0.48, 380);
  const captionScrollMaxHeight = Math.min(pageHeight * 0.22, 160);

  const renderCaption = () => {
    if (!caption) return null;

    if (captionExpanded) {
      return (
        <ScrollView
          style={[styles.captionScroll, { maxHeight: captionScrollMaxHeight }]}
          nestedScrollEnabled
          scrollEnabled
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          onTouchStart={handleAiSectionTouchStart}
          onTouchEnd={handleAiSectionTouchEnd}
          onTouchCancel={handleAiSectionTouchEnd}
          onStartShouldSetResponderCapture={() => true}
          onMoveShouldSetResponderCapture={() => true}
        >
          <View style={styles.expandedTextBackdrop}>
            <ExpandableTextSection
              expandable={captionHasOverflow || captionExpanded}
              expanded={captionExpanded}
              onToggle={() => setCaptionExpanded((v) => !v)}
              captureTouches
              pressTarget="all"
              linkStyle={styles.captionMore}
              linkContainerStyle={styles.expandLinkHit}
            >
              <QuestionBodyWithHashtags
                text={caption}
                style={styles.caption}
                disableCollapsedMinHeight
              />
            </ExpandableTextSection>
          </View>
        </ScrollView>
      );
    }

    const collapsedCaption = caption.replace(/\n{2,}/g, '\n');

    return (
      <View style={styles.captionWrap}>
        <ExpandableTextSection
          expandable={captionHasOverflow || captionExpanded}
          expanded={captionExpanded}
          onToggle={() => setCaptionExpanded((v) => !v)}
          captureTouches
          pressTarget="text"
          linkStyle={styles.captionMore}
          linkContainerStyle={styles.expandLinkHit}
        >
          <QuestionBodyWithHashtags
            text={collapsedCaption}
            style={styles.caption}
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
    );
  };

  useEffect(() => {
    if (!isActive || (!aiExpanded && !captionExpanded)) {
      onAiSectionTouchLockChange?.(false);
    }
  }, [isActive, aiExpanded, captionExpanded, onAiSectionTouchLockChange]);

  const handleAiSectionTouchStart = useCallback(() => {
    if (!isActive || (!aiExpanded && !captionExpanded)) return;
    onAiSectionTouchLockChange?.(true);
  }, [aiExpanded, captionExpanded, isActive, onAiSectionTouchLockChange]);

  const handleAiSectionTouchEnd = useCallback(() => {
    if (!isActive) return;
    onAiSectionTouchLockChange?.(false);
  }, [isActive, onAiSectionTouchLockChange]);

  const caption = videoCaption(post);
  const answers = sortedAnswers(post);

  useEffect(() => {
    const ids = answers.map((a) => a.id).filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    const idSet = new Set(ids);
    const refresh = () => {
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
    };
    refresh();
    const channel = supabase
      .channel(`video-ai-reactions-${post.id}-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ai_answer_reactions' },
        (payload) => {
          const row = (payload.new ?? payload.old) as { ai_answer_id?: string } | null;
          if (!row?.ai_answer_id || idSet.has(row.ai_answer_id)) {
            refresh();
          }
        },
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [answers, post.id]);
  const [selectedModel, setSelectedModel] = useState<AiModelName>(
    () => answers[0]?.model_name ?? 'claude',
  );

  const selectedAnswer = answers.find((a) => a.model_name === selectedModel) ?? answers[0];
  const selectedModelConfig = selectedAnswer ? AI_MODELS[selectedAnswer.model_name] : null;
  const selectedAnswerDisplay = useMemo(
    () => resolveAiAnswerDisplay(selectedAnswer?.answer_text ?? ''),
    [selectedAnswer?.answer_text],
  );
  const answerBody = useMemo(() => {
    if (!selectedAnswer) return '';
    if (selectedAnswerDisplay.isServiceError) return selectedAnswerDisplay.serviceErrorMessage;
    return prepareAiResponseText(selectedAnswer.answer_text);
  }, [selectedAnswer, selectedAnswerDisplay]);

  const shouldPlay = shouldMountPlayer && isActive && isFocused && !paused && !videoError;
  const durationMsFallback = Math.max(0, Math.round((post.video_duration_sec ?? 0) * 1000));
  const displayDurationMs =
    playbackDurationMs > 0 ? playbackDurationMs : durationMsFallback;
  const progressBarEligible =
    isActive && isFocused && ready && !videoError && displayDurationMs > 0;
  const progressBarEngaged =
    paused || isFastForwarding || progressControlsVisible || isScrubbing;
  const playbackProgress =
    displayDurationMs > 0
      ? Math.min(1, Math.max(0, playbackPositionMs / displayDurationMs))
      : 0;
  const progressControlsActive =
    isScrubbing || progressControlsVisible || paused || isFastForwarding;

  const progressFromLocationX = useCallback((locationX: number) => {
    const width = progressBarWidthRef.current;
    if (width <= 0) return 0;
    return Math.min(1, Math.max(0, locationX / width));
  }, []);

  const setProgressScrubLock = useCallback(
    (locked: boolean) => {
      onProgressScrubLockChange?.(locked);
    },
    [onProgressScrubLockChange],
  );

  const seekToProgress = useCallback(
    (progress: number) => {
      if (displayDurationMs <= 0) return;
      const ms = Math.round(Math.min(1, Math.max(0, progress)) * displayDurationMs);
      setPlaybackPositionMs(ms);
      playbackPositionMsRef.current = ms;
      onPositionChange?.(ms);
      if (sharedPlayer) {
        safelyPlayer(() => {
          sharedPlayer.currentTime = ms / 1000;
        });
      }
    },
    [displayDurationMs, onPositionChange, sharedPlayer],
  );

  const clearHideProgressControlsTimer = useCallback(() => {
    if (hideProgressControlsTimerRef.current) {
      clearTimeout(hideProgressControlsTimerRef.current);
      hideProgressControlsTimerRef.current = null;
    }
  }, []);

  const fadeProgressBar = useCallback(
    (toValue: number) => {
      progressBarSV.value = withTiming(toValue, {
        duration: toValue === 0 ? PROGRESS_BAR_FADE_OUT_MS : PROGRESS_BAR_FADE_IN_MS,
      });
    },
    [progressBarSV],
  );

  const progressBarSlotAnimatedStyle = useAnimatedStyle(() => ({
    height: progressBarSV.value * PROGRESS_BAR_SLOT_HEIGHT,
    opacity: progressBarSV.value,
  }));

  const scheduleHideProgressControls = useCallback(() => {
    clearHideProgressControlsTimer();
    setProgressControlsVisible(true);
    hideProgressControlsTimerRef.current = setTimeout(() => {
      hideProgressControlsTimerRef.current = null;
      setProgressControlsVisible(false);
    }, PROGRESS_BAR_AUTO_HIDE_MS);
  }, [clearHideProgressControlsTimer]);

  const scrubSuppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleProgressTouchLock = useCallback(() => {
    if (scrubSuppressTimerRef.current) {
      clearTimeout(scrubSuppressTimerRef.current);
      scrubSuppressTimerRef.current = null;
    }
    suppressNextVideoTapRef.current = true;
    isScrubbingRef.current = true;
    setIsScrubbing(true);
    setProgressScrubLock(true);
    onSwipeUpLockChange?.(false);
    clearHideProgressControlsTimer();
  }, [clearHideProgressControlsTimer, onSwipeUpLockChange, setProgressScrubLock]);

  const handleProgressGrant = useCallback(
    (locationX: number) => {
      if (scrubSuppressTimerRef.current) {
        clearTimeout(scrubSuppressTimerRef.current);
        scrubSuppressTimerRef.current = null;
      }
      suppressNextVideoTapRef.current = true;
      setProgressScrubLock(true);
      isScrubbingRef.current = true;
      setIsScrubbing(true);
      clearHideProgressControlsTimer();
      setProgressControlsVisible(true);
      seekToProgress(progressFromLocationX(locationX));
    },
    [clearHideProgressControlsTimer, progressFromLocationX, seekToProgress, setProgressScrubLock],
  );

  const handleProgressMove = useCallback(
    (locationX: number) => {
      if (!isScrubbingRef.current) return;
      seekToProgress(progressFromLocationX(locationX));
    },
    [progressFromLocationX, seekToProgress],
  );

  const handleProgressRelease = useCallback(() => {
    const wasScrubbing = isScrubbingRef.current;
    isScrubbingRef.current = false;
    setIsScrubbing(false);
    setProgressScrubLock(false);
    if (scrubSuppressTimerRef.current) {
      clearTimeout(scrubSuppressTimerRef.current);
    }
    scrubSuppressTimerRef.current = setTimeout(() => {
      suppressNextVideoTapRef.current = false;
      scrubSuppressTimerRef.current = null;
    }, 140);
    if (!wasScrubbing) return;
    if (paused || isFastForwarding) {
      clearHideProgressControlsTimer();
      setProgressControlsVisible(false);
      return;
    }
    scheduleHideProgressControls();
  }, [
    clearHideProgressControlsTimer,
    isFastForwarding,
    paused,
    scheduleHideProgressControls,
    setProgressScrubLock,
  ]);

  const overlayMetrics = useMemo(
    () => getVideoOverlayMetrics(screenWidth, pageHeight, bottomInset),
    [screenWidth, pageHeight, bottomInset],
  );
  const {
    isSmallScreen,
    isCompactHeight,
    actionSize,
    actionIconSize,
    authorAvatarSize,
    overlayGap,
    overlayPadTop,
    actionGroupGap,
    controlDockGap,
    bottomPadding,
    reactionMaxWidth,
  } = overlayMetrics;
  const adviceCount = useLiveCommentCount(post.id, post.comment_count);
  const showAdviceBadge = adviceCount > 0;
  const { saved: userSaved, busy: saveBusy, toggle: toggleSave } = useSavePost(
    post.id,
    !!post.user_saved,
  );

  const handleSharePost = useCallback(async () => {
    triggerSelectionHaptic();
    const url = getPostShareUrl(post.id);
    const message = caption ? `${caption}\n\n${url}` : url;
    try {
      await Share.share(Platform.OS === 'ios' ? { message, url } : { message });
    } catch {
      /* user cancelled or share unavailable */
    }
  }, [caption, post.id]);

  const handleSendToAiStudio = useCallback(() => {
    triggerSelectionHaptic();
    onDismissFullView?.();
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
  }, [caption, navigation, onDismissFullView, post]);

  const handleSavePress = useCallback(async () => {
    if (saveBusy) return;
    const wasSaved = userSaved;
    onPostUpdated({ ...post, user_saved: !wasSaved });
    if (!wasSaved) showAddedToCollectionsToast();
    try {
      await toggleSave();
    } catch {
      onPostUpdated({ ...post, user_saved: wasSaved });
    }
  }, [saveBusy, toggleSave, userSaved, onPostUpdated, post]);

  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const closePostMenu = useCallback(() => setPostMenuVisible(false), []);
  const {
    handleCopyLink,
    handleReport,
    handleBlock,
    canBlock,
  } = usePostModerationActions({
    postId: post.id,
    authorId: post.user_id,
    authorDisplayName: post.user?.display_name,
    onMenuClose: closePostMenu,
    onAuthorBlocked,
  });

  const handleDeletePost = useCallback(() => {
    confirmDeleteOwnPost(post.id, {
      onCloseMenu: closePostMenu,
      onDeleted,
    });
  }, [closePostMenu, post.id, onDeleted]);

  const handleToggleReactorsHidden = useCallback(async () => {
    const next = !reactionsHidden;
    closePostMenu();
    setReactionsHidden(next);
    setMenuBusy(true);
    try {
      await setPostReactionsHidden(post.id, next);
      onPostUpdated({ ...post, reactions_hidden: next });
    } catch (err) {
      setReactionsHidden(!next);
      console.error('Toggle reactions visibility error:', err);
      Alert.alert('Could not update', 'Please try again.');
    } finally {
      setMenuBusy(false);
    }
  }, [reactionsHidden, post, closePostMenu, onPostUpdated]);
  const visibilityIconSize = isSmallScreen ? 11 : isCompactHeight ? 12 : 13;
  const authorNameSize = isSmallScreen ? 14 : isCompactHeight ? 15 : FontSize.md;
  const authorTimeSize = isSmallScreen ? 10 : FontSize.xs;
  const premiumMarkSize = isSmallScreen ? 12 : 13;

  const speedHoldEdgeWidth = Math.max(
    SPEED_HOLD_EDGE_MIN_WIDTH,
    Math.round(screenWidth * SPEED_HOLD_EDGE_WIDTH_RATIO),
  );

  const videoFrame = useMemo(
    () =>
      computeVideoFrame(
        videoAspect,
        screenWidth,
        pageHeight,
        videoWidth,
        topInset,
        bottomInset,
        isTablet,
        isLargeTablet,
        cleanFullscreen,
      ),
    [
      videoAspect,
      screenWidth,
      pageHeight,
      videoWidth,
      topInset,
      bottomInset,
      isTablet,
      isLargeTablet,
      cleanFullscreen,
    ],
  );

  const coverFrameSize = useMemo(() => {
    if (videoFrame.resizeMode !== ResizeMode.COVER) {
      return { width: videoFrame.frameWidth, height: videoFrame.frameHeight };
    }
    const safeAspect = Number.isFinite(videoAspect) && videoAspect > 0 ? videoAspect : DEFAULT_VIDEO_ASPECT;
    const width = Math.max(videoFrame.frameWidth, Math.round(videoFrame.frameHeight * safeAspect));
    const height = Math.max(videoFrame.frameHeight, Math.round(videoFrame.frameWidth / safeAspect));
    return { width, height };
  }, [videoAspect, videoFrame.frameHeight, videoFrame.frameWidth, videoFrame.resizeMode]);

  useEffect(() => {
    onVideoFrameChange?.({
      frameWidth: coverFrameSize.width,
      frameHeight: coverFrameSize.height,
      frameLeft: videoFrame.frameLeft,
      frameTop: videoFrame.frameTop,
    });
  }, [
    coverFrameSize.height,
    coverFrameSize.width,
    onVideoFrameChange,
    videoFrame.frameLeft,
    videoFrame.frameTop,
  ]);

  const applyNaturalSize = useCallback(
    (natural?: { width: number; height: number; orientation?: 'portrait' | 'landscape' }) => {
      const aspect = normalizeVideoAspect(natural);
      if (aspect == null) return;
      setVideoAspect((prev) => (Math.abs(prev - aspect) > 0.01 ? aspect : prev));
    },
    [],
  );

  useEffect(() => {
    if (answers.length === 0) return;
    if (!answers.some((a) => a.model_name === selectedModel)) {
      setSelectedModel(answers[0].model_name);
    }
  }, [answers, selectedModel]);

  const prevPostIdRef = useRef(post.id);
  useEffect(() => {
    if (prevPostIdRef.current === post.id) return;
    prevPostIdRef.current = post.id;
    setAiExpanded(false);
    setAiRepliesVisible(false);
    setCaptionExpanded(false);
    setCaptionHasOverflow(false);
    setPaused(false);
    setIsFastForwarding(false);
    const isAlreadyReady = Boolean(sharedPlayer && sharedPlayer.status === 'readyToPlay');
    setReady(isAlreadyReady);
    setVideoError(false);
    setVideoAspect(
      normalizeVideoAspect(readPlayerNaturalSize(sharedPlayer)) ?? DEFAULT_VIDEO_ASPECT,
    );
    const posMs = sharedPlayer
      ? Math.max(0, Math.round((sharedPlayer.currentTime ?? 0) * 1000))
      : 0;
    setPlaybackPositionMs(posMs);
    playbackPositionMsRef.current = posMs;
    setPlaybackDurationMs(
      sharedPlayer && sharedPlayer.duration > 0 ? Math.round(sharedPlayer.duration * 1000) : 0,
    );
    isScrubbingRef.current = false;
    setIsScrubbing(false);
    setProgressControlsVisible(false);
    clearHideProgressControlsTimer();
    progressBarSV.value = 0;
    setProgressScrubLock(false);
    setReactionsHidden(!!post.reactions_hidden);
    setCleanFullscreen(false);
    cleanFullscreenSV.value = false;
    pinchScaleSV.value = 1;
    overlayOpacitySV.value = 1;
    onCleanFullscreenChange?.(false);
  }, [
    post.id,
    post.reactions_hidden,
    sharedPlayer,
    clearHideProgressControlsTimer,
    progressBarSV,
    setProgressScrubLock,
    cleanFullscreenSV,
    pinchScaleSV,
    overlayOpacitySV,
    onCleanFullscreenChange,
  ]);

  useEffect(() => {
    if (!progressBarEligible) {
      progressBarSV.value = 0;
      return;
    }
    if (progressBarEngaged) {
      fadeProgressBar(1);
    } else {
      fadeProgressBar(0);
    }
  }, [fadeProgressBar, progressBarEligible, progressBarEngaged, progressBarSV]);

  useEffect(() => {
    if (!isActive) return;
    setAiExpanded(false);
    setAiRepliesVisible(false);
  }, [isActive, post.id]);

  useEffect(() => () => clearHideProgressControlsTimer(), [clearHideProgressControlsTimer]);

  useEffect(() => {
    if (isActive) return;
    isScrubbingRef.current = false;
    setIsScrubbing(false);
    setProgressControlsVisible(false);
    clearHideProgressControlsTimer();
    progressBarSV.value = 0;
    setProgressScrubLock(false);
  }, [isActive, clearHideProgressControlsTimer, progressBarSV, setProgressScrubLock]);

  useEffect(() => {
    setAiExpanded(false);
  }, [selectedAnswer?.id]);

  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;
  const onPositionChangeRef = useRef(onPositionChange);
  onPositionChangeRef.current = onPositionChange;

  // Auto-play: always start playing when this page becomes active
  useEffect(() => {
    if (isActive && isFocused) {
      setPaused(false);
    }
  }, [isActive, isFocused]);

  // Configure shared player for full-view playback and restore clean defaults on unmount
  useEffect(() => {
    if (!sharedPlayer) return;
    safelyPlayer(() => {
      const wasMuted = sharedPlayer.muted;
      const wasPlaying = sharedPlayer.playing;
      sharedPlayer.loop = true;
      sharedPlayer.muted = false;
      sharedPlayer.preservesPitch = true;
      sharedPlayer.playbackRate = NORMAL_PLAYBACK_RATE;
      sharedPlayer.timeUpdateEventInterval = 0;
      if (sharedPlayer.status === 'readyToPlay') {
        setReady(true);
        applyNaturalSize(readPlayerNaturalSize(sharedPlayer));
        if (sharedPlayer.duration > 0) {
          setPlaybackDurationMs(Math.round(sharedPlayer.duration * 1000));
        }
      }
      if (shouldPlayRef.current) {
        if (wasMuted || !wasPlaying) {
          void configureVideoAudioMode().catch(() => { });
        }
        if (!wasPlaying) sharedPlayer.play();
      }
    });
    return () => {
      safelyPlayer(() => {
        sharedPlayer.playbackRate = NORMAL_PLAYBACK_RATE;
        sharedPlayer.timeUpdateEventInterval = 0;
      });
    };
  }, [sharedPlayer, applyNaturalSize]);

  // Play/pause & timeUpdate interval sync (only poll 4Hz timeUpdate when the scrubber bar is visible)
  useEffect(() => {
    if (!sharedPlayer) return;
    safelyPlayer(() => {
      if (shouldPlay) {
        const wasPlaying = sharedPlayer.playing;
        sharedPlayer.timeUpdateEventInterval = progressBarEngaged ? 0.25 : 0;
        if (!wasPlaying) {
          void configureVideoAudioMode().catch(() => { });
          sharedPlayer.play();
        }
      } else {
        if (!suppressPauseOnBlur || paused) {
          sharedPlayer.pause();
        }
        sharedPlayer.timeUpdateEventInterval = 0;
      }
    });
  }, [sharedPlayer, shouldPlay, suppressPauseOnBlur, paused, progressBarEngaged]);

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    void fetchPostById(post.id).then((fresh) => {
      if (!cancelled && fresh) onPostUpdated(fresh);
    });
    return () => {
      cancelled = true;
    };
  }, [isActive, post.id, onPostUpdated]);

  const applyPlaybackRate = useCallback(
    (rate: number) => {
      if (!sharedPlayer) return;
      safelyPlayer(() => {
        sharedPlayer.playbackRate = rate;
        sharedPlayer.preservesPitch = true;
      });
    },
    [sharedPlayer],
  );

  useEffect(() => {
    if (isActive) return;
    setIsFastForwarding(false);
    setIsFastForwardLocked(false);
    isFastForwardLockedRef.current = false;
    setPaused(false);
    if (!shouldMountPlayer) {
      setReady(false);
      return;
    }
    applyPlaybackRate(NORMAL_PLAYBACK_RATE);
    if (sharedPlayer) {
      safelyPlayer(() => {
        sharedPlayer.pause();
        sharedPlayer.currentTime = 0;
      });
    }
  }, [isActive, shouldMountPlayer, applyPlaybackRate, sharedPlayer]);

  const [isFastForwardLocked, setIsFastForwardLocked] = useState(false);
  const [fastForwardSide, setFastForwardSide] = useState<'left' | 'right' | null>(null);
  const isFastForwardLockedRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const startFastForward = useCallback(
    (side: 'left' | 'right') => {
      if (videoError || !ready || !sharedPlayer || isScrubbingRef.current || pausedRef.current) {
        return;
      }
      clearHideProgressControlsTimer();
      setProgressControlsVisible(false);
      setFastForwardSide(side);
      setIsFastForwarding(true);
      applyPlaybackRate(FAST_PLAYBACK_RATE);
      safelyPlayer(() => {
        if (!sharedPlayer.playing) sharedPlayer.play();
      });
    },
    [applyPlaybackRate, clearHideProgressControlsTimer, ready, sharedPlayer, videoError],
  );

  const stopFastForward = useCallback(() => {
    isFastForwardLockedRef.current = false;
    setIsFastForwardLocked(false);
    setFastForwardSide(null);
    setIsFastForwarding(false);
    applyPlaybackRate(NORMAL_PLAYBACK_RATE);
    if (!pausedRef.current) {
      scheduleHideProgressControls();
    }
  }, [applyPlaybackRate, scheduleHideProgressControls]);

  const handleSpeedHoldStart = useCallback(
    (side: 'left' | 'right') => {
      if (isScrubbingRef.current || pausedRef.current) return;
      onProgressScrubLockChange?.(true);
      startFastForward(side);
    },
    [onProgressScrubLockChange, startFastForward],
  );

  const handleSpeedHoldLock = useCallback(() => {
    if (!isFastForwardLockedRef.current) {
      isFastForwardLockedRef.current = true;
      setIsFastForwardLocked(true);
    }
  }, []);

  const handleSpeedHoldEnd = useCallback(() => {
    onProgressScrubLockChange?.(false);
    if (!isFastForwardLockedRef.current) {
      stopFastForward();
    }
  }, [onProgressScrubLockChange, stopFastForward]);

  const handleSpeedZoneTap = useCallback(() => {
    if (isScrubbingRef.current) return;
    handleVideoTapRef.current?.();
  }, []);

  const makeSpeedHoldGesture = useCallback(
    (side: 'left' | 'right') => {
      const holdPan = Gesture.Pan()
        .enabled(!isScrubbing)
        .maxPointers(1)
        .activateAfterLongPress(200)
        .onStart(() => {
          'worklet';
          runOnJS(handleSpeedHoldStart)(side);
        })
        .onUpdate((e) => {
          'worklet';
          const swipedToCenter = side === 'right' ? e.translationX < -36 : e.translationX > 36;
          if (swipedToCenter) {
            runOnJS(handleSpeedHoldLock)();
          }
        })
        .onFinalize(() => {
          'worklet';
          runOnJS(handleSpeedHoldEnd)();
        });

      const tap = Gesture.Tap()
        .enabled(!isScrubbing)
        .maxDistance(12)
        .onEnd((_e, success) => {
          'worklet';
          if (success) {
            runOnJS(handleSpeedZoneTap)();
          }
        });

      return Gesture.Exclusive(holdPan, tap);
    },
    [handleSpeedHoldEnd, handleSpeedHoldLock, handleSpeedHoldStart, handleSpeedZoneTap, isScrubbing],
  );

  const rightSpeedHoldGesture = useMemo(
    () => makeSpeedHoldGesture('right'),
    [makeSpeedHoldGesture],
  );
  const leftSpeedHoldGesture = useMemo(
    () => makeSpeedHoldGesture('left'),
    [makeSpeedHoldGesture],
  );

  const seekedRef = useRef(false);
  const lastSeekMsRef = useRef(0);

  useEffect(() => {
    lastSeekMsRef.current = 0;
    seekedRef.current = false;
  }, [post.id]);

  // Only seek if the shared player is NOT already playing from the SmartFeed card handoff
  useEffect(() => {
    if (!sharedPlayer || !isActive || initialPositionMs <= 0) return;
    if (lastSeekMsRef.current === initialPositionMs) return;
    lastSeekMsRef.current = initialPositionMs;

    if (sharedPlayer.status === 'readyToPlay') {
      if (keepPlayingOnUnmount && sharedPlayer.playing) {
        seekedRef.current = true;
        return;
      }
      const currentMs = Math.round((sharedPlayer.currentTime ?? 0) * 1000);
      if (Math.abs(currentMs - initialPositionMs) > 600) {
        seekedRef.current = true;
        safelyPlayer(() => {
          sharedPlayer.currentTime = initialPositionMs / 1000;
        });
      } else {
        seekedRef.current = true;
      }
    }
  }, [sharedPlayer, initialPositionMs, isActive, keepPlayingOnUnmount]);

  // Native expo-video event listeners
  useEffect(() => {
    if (!sharedPlayer) return;
    const subs = [
      sharedPlayer.addListener('sourceLoad', (payload) => {
        setReady(true);
        setVideoError(false);
        const trackSize = payload.availableVideoTracks?.[0]?.size;
        if (trackSize && trackSize.width > 0 && trackSize.height > 0) {
          applyNaturalSize({
            width: trackSize.width,
            height: trackSize.height,
            orientation: trackSize.height > trackSize.width ? 'portrait' : 'landscape',
          });
        } else {
          applyNaturalSize(readPlayerNaturalSize(sharedPlayer));
        }
        if (payload.duration > 0) {
          setPlaybackDurationMs(Math.round(payload.duration * 1000));
        }
        if (!seekedRef.current && initialPositionMs > 0) {
          seekedRef.current = true;
          const currentMs = Math.round((sharedPlayer.currentTime ?? 0) * 1000);
          if (Math.abs(currentMs - initialPositionMs) > 600) {
            safelyPlayer(() => {
              sharedPlayer.currentTime = initialPositionMs / 1000;
            });
          }
        }
        if (shouldPlayRef.current && !sharedPlayer.playing) {
          safelyPlayer(() => sharedPlayer.play());
        }
      }),
      sharedPlayer.addListener('statusChange', ({ status }) => {
        if (status === 'readyToPlay') {
          setReady(true);
          setVideoError(false);
          applyNaturalSize(readPlayerNaturalSize(sharedPlayer));
          if (sharedPlayer.duration > 0) {
            setPlaybackDurationMs(Math.round(sharedPlayer.duration * 1000));
          }
          if (shouldPlayRef.current && !sharedPlayer.playing) {
            safelyPlayer(() => sharedPlayer.play());
          }
        } else if (status === 'error') {
          setVideoError(true);
        }
      }),
      sharedPlayer.addListener('playingChange', ({ isPlaying }) => {
        if (isPlaying && sharedPlayer.status === 'readyToPlay') {
          setReady(true);
        }
      }),
      sharedPlayer.addListener('timeUpdate', ({ currentTime }) => {
        const ms = Math.max(0, Math.round(currentTime * 1000));
        if (!isScrubbingRef.current) {
          setPlaybackPositionMs(ms);
          playbackPositionMsRef.current = ms;
          onPositionChangeRef.current?.(ms);
        }
        if (sharedPlayer.duration > 0) {
          setPlaybackDurationMs(Math.round(sharedPlayer.duration * 1000));
        }
      }),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, [sharedPlayer, initialPositionMs, applyNaturalSize]);

  const handleFirstFrame = useCallback(() => {
    setReady(true);
    setVideoError(false);
    applyNaturalSize(readPlayerNaturalSize(sharedPlayer));
  }, [applyNaturalSize, sharedPlayer]);

  useEffect(() => {
    if (isActive && isFocused) return;
    setCleanFullscreen(false);
    cleanFullscreenSV.value = false;
    pinchScaleSV.value = 1;
    overlayOpacitySV.value = 1;
    onCleanFullscreenChange?.(false);
  }, [isActive, isFocused, cleanFullscreenSV, pinchScaleSV, overlayOpacitySV, onCleanFullscreenChange]);

  useEffect(() => {
    return () => {
      if (pinchSuppressTimerRef.current) {
        clearTimeout(pinchSuppressTimerRef.current);
        pinchSuppressTimerRef.current = null;
      }
      if (scrubSuppressTimerRef.current) {
        clearTimeout(scrubSuppressTimerRef.current);
        scrubSuppressTimerRef.current = null;
      }
      isScrubbingRef.current = false;
      setProgressScrubLock(false);
      onCleanFullscreenChange?.(false);
    };
  }, [onCleanFullscreenChange, setProgressScrubLock]);

  const setCleanFullscreenMode = useCallback(
    (next: boolean) => {
      setCleanFullscreen(next);
      cleanFullscreenSV.value = next;
      overlayOpacitySV.value = withTiming(next ? 0 : 1, { duration: CLEAN_FULLSCREEN_FADE_MS });
      if (next) {
        setPostMenuVisible(false);
        setIsFastForwarding(false);
        setProgressControlsVisible(false);
        clearHideProgressControlsTimer();
      }
      onCleanFullscreenChange?.(next);
    },
    [cleanFullscreenSV, clearHideProgressControlsTimer, onCleanFullscreenChange, overlayOpacitySV],
  );

  useEffect(() => {
    if (!isActive || !isFocused || !cleanFullscreen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setCleanFullscreenMode(false);
      return true;
    });
    return () => sub.remove();
  }, [cleanFullscreen, isActive, isFocused, setCleanFullscreenMode]);

  const handleVideoTapRef = useRef<(() => void) | null>(null);
  const handleVideoTap = useCallback(() => {
    if (isScrubbingRef.current) return;
    if (suppressNextVideoTapRef.current) {
      suppressNextVideoTapRef.current = false;
      return;
    }
    if (!isActive || !isFocused || videoError) return;
    if (cleanFullscreen) {
      setCleanFullscreenMode(false);
      return;
    }
    if (paused) {
      clearHideProgressControlsTimer();
      setProgressControlsVisible(false);
      setPaused(false);
      return;
    }
    clearHideProgressControlsTimer();
    setProgressControlsVisible(false);
    if (sharedPlayer) {
      safelyPlayer(() => {
        if (sharedPlayer.duration > 0) {
          setPlaybackDurationMs(Math.round(sharedPlayer.duration * 1000));
        }
        const curMs = Math.max(0, Math.round((sharedPlayer.currentTime ?? 0) * 1000));
        setPlaybackPositionMs(curMs);
        playbackPositionMsRef.current = curMs;
      });
    }
    setPaused(true);
  }, [
    cleanFullscreen,
    clearHideProgressControlsTimer,
    isActive,
    isFocused,
    paused,
    setCleanFullscreenMode,
    sharedPlayer,
    videoError,
  ]);

  const handlePinchStart = useCallback(() => {
    if (pinchSuppressTimerRef.current) {
      clearTimeout(pinchSuppressTimerRef.current);
      pinchSuppressTimerRef.current = null;
    }
    suppressNextVideoTapRef.current = true;
    if (isFastForwarding) {
      stopFastForward();
    }
  }, [isFastForwarding, stopFastForward]);

  const handlePinchFinalize = useCallback(() => {
    if (pinchSuppressTimerRef.current) {
      clearTimeout(pinchSuppressTimerRef.current);
    }
    pinchSuppressTimerRef.current = setTimeout(() => {
      suppressNextVideoTapRef.current = false;
      pinchSuppressTimerRef.current = null;
    }, 140);
  }, []);

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .enabled(isActive && isFocused && !videoError && !postMenuVisible && !isScrubbing)
        .onStart(() => {
          pinchTriggeredSV.value = false;
          runOnJS(handlePinchStart)();
        })
        .onUpdate((e) => {
          const clampedScale = Math.max(0.92, Math.min(1.18, e.scale));
          pinchScaleSV.value = clampedScale;
          if (!cleanFullscreenSV.value && !pinchTriggeredSV.value && e.scale >= PINCH_ENTER_FULLSCREEN_SCALE) {
            pinchTriggeredSV.value = true;
            cleanFullscreenSV.value = true;
            overlayOpacitySV.value = withTiming(0, { duration: CLEAN_FULLSCREEN_FADE_MS });
            runOnJS(setCleanFullscreenMode)(true);
          } else if (
            cleanFullscreenSV.value &&
            !pinchTriggeredSV.value &&
            e.scale <= PINCH_EXIT_FULLSCREEN_SCALE
          ) {
            pinchTriggeredSV.value = true;
            cleanFullscreenSV.value = false;
            overlayOpacitySV.value = withTiming(1, { duration: CLEAN_FULLSCREEN_FADE_MS });
            runOnJS(setCleanFullscreenMode)(false);
          }
        })
        .onEnd(() => {
          pinchScaleSV.value = withSpring(1, { damping: 22, stiffness: 280 });
        })
        .onFinalize(() => {
          pinchScaleSV.value = withSpring(1, { damping: 22, stiffness: 280 });
          runOnJS(handlePinchFinalize)();
        }),
    [
      cleanFullscreenSV,
      handlePinchFinalize,
      handlePinchStart,
      isActive,
      isFocused,
      isScrubbing,
      overlayOpacitySV,
      pinchScaleSV,
      pinchTriggeredSV,
      postMenuVisible,
      setCleanFullscreenMode,
      videoError,
    ],
  );

  const videoPinchAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pinchScaleSV.value }],
  }));

  useEffect(() => {
    handleVideoTapRef.current = handleVideoTap;
  }, [handleVideoTap]);

  const overlayAnimatedStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacitySV.value * (controlsOpacity ? controlsOpacity.value : 1),
  }));

  const controlsOnlyAnimatedStyle = useAnimatedStyle(() => ({
    opacity: controlsOpacity ? controlsOpacity.value : 1,
  }));

  const progressBarGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(progressBarEligible && progressBarEngaged && !cleanFullscreen)
        .minDistance(0)
        .maxPointers(1)
        .shouldCancelWhenOutside(false)
        .onTouchesDown(() => {
          runOnJS(handleProgressTouchLock)();
        })
        .onBegin((e) => {
          runOnJS(handleProgressGrant)(e.x);
        })
        .onUpdate((e) => {
          runOnJS(handleProgressMove)(e.x);
        })
        .onFinalize(() => {
          runOnJS(handleProgressRelease)();
        }),
    [
      cleanFullscreen,
      handleProgressGrant,
      handleProgressMove,
      handleProgressRelease,
      handleProgressTouchLock,
      progressBarEligible,
      progressBarEngaged,
    ],
  );

  const setSwipeUpLock = useCallback(
    (locked: boolean) => {
      onSwipeUpLockChange?.(locked);
    },
    [onSwipeUpLockChange],
  );

  const isSwipeUpGesture = useCallback((dx: number, dy: number, vy: number) => {
    const verticalDominant = Math.abs(dy) > Math.abs(dx) * GESTURE_AXIS_RATIO;
    const distanceUp = dy < -SWIPE_UP_OPEN_COMMENTS_PX && verticalDominant;
    const flickUp = dy < -16 && vy < -SWIPE_UP_VELOCITY && verticalDominant;
    return distanceUp || flickUp;
  }, []);

  const noteVerticalGesture = useCallback(
    (dx: number, dy: number) => {
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      if (absDy > GESTURE_AXIS_THRESHOLD_PX && absDy > absDx * GESTURE_AXIS_RATIO) {
        setSwipeUpLock(true);
        return true;
      }
      return false;
    },
    [setSwipeUpLock],
  );

  const videoSwipePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          if (
            !isActive ||
            !isFocused ||
            isScrubbingRef.current ||
            cleanFullscreen ||
            gestureState.numberActiveTouches > 1
          ) {
            return false;
          }
          const { dx, dy } = gestureState;
          if (!noteVerticalGesture(dx, dy)) return false;
          return dy < -4;
        },
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (
            !isActive ||
            !isFocused ||
            isScrubbingRef.current ||
            cleanFullscreen ||
            gestureState.numberActiveTouches > 1
          ) {
            return false;
          }
          const { dx, dy } = gestureState;
          if (!noteVerticalGesture(dx, dy)) return false;
          return dy < -4;
        },
        onPanResponderGrant: () => {
          setSwipeUpLock(true);
        },
        onPanResponderRelease: (_, gestureState) => {
          const { dx, dy, vy } = gestureState;
          setSwipeUpLock(false);
          if (isSwipeUpGesture(dx, dy, vy)) {
            suppressNextVideoTapRef.current = true;
            setTimeout(() => {
              suppressNextVideoTapRef.current = false;
            }, 180);
            onOpenComments();
            return;
          }
        },
        onPanResponderTerminate: () => {
          setSwipeUpLock(false);
        },
      }),
    [cleanFullscreen, isActive, isFocused, isSwipeUpGesture, noteVerticalGesture, onOpenComments, setSwipeUpLock],
  );

  const bottomSwipePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          if (
            !isActive ||
            !isFocused ||
            isScrubbingRef.current ||
            aiExpanded ||
            captionExpanded ||
            cleanFullscreen ||
            gestureState.numberActiveTouches > 1
          ) {
            return false;
          }
          noteVerticalGesture(gestureState.dx, gestureState.dy);
          return false;
        },
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (
            !isActive ||
            !isFocused ||
            isScrubbingRef.current ||
            aiExpanded ||
            captionExpanded ||
            cleanFullscreen ||
            gestureState.numberActiveTouches > 1
          ) {
            return false;
          }
          const { dx, dy } = gestureState;
          if (!noteVerticalGesture(dx, dy)) return false;
          return dy < -4;
        },
        onPanResponderGrant: () => {
          setSwipeUpLock(true);
        },
        onPanResponderRelease: (_, gestureState) => {
          const { dx, dy, vy } = gestureState;
          setSwipeUpLock(false);
          if (isSwipeUpGesture(dx, dy, vy)) {
            onOpenComments();
          }
        },
        onPanResponderTerminate: () => {
          setSwipeUpLock(false);
        },
      }),
    [
      aiExpanded,
      captionExpanded,
      cleanFullscreen,
      isActive,
      isFocused,
      isSwipeUpGesture,
      noteVerticalGesture,
      onOpenComments,
      setSwipeUpLock,
    ],
  );

  const retryVideo = useCallback(() => {
    setVideoError(false);
    setReady(false);
    setVideoAspect(DEFAULT_VIDEO_ASPECT);
    if (sharedPlayer && post.video_url) {
      const source = buildCachedSmartFeedVideoSource(post.video_url);
      void sharedPlayer
        .replaceAsync(source)
        .then(() => {
          if (shouldPlayRef.current) safelyPlayer(() => sharedPlayer.play());
        })
        .catch(() => setVideoError(true));
    }
  }, [post.video_url, sharedPlayer]);

  const aiBlockInner = (
    <>
      <TouchableOpacity
        style={styles.aiBlockHeader}
        onPress={() => setAiRepliesVisible((v) => !v)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={aiRepliesVisible ? 'Hide AI responses' : 'Show AI responses'}
      >
        <View style={styles.aiTitleRow}>
          <Ionicons name="sparkles" size={15} color="#C4B5FD" />
          <Text style={styles.aiTitle}>AI responses</Text>
        </View>
        <View style={styles.aiHeaderActions}>
          {answers.length > 0 && aiRepliesVisible ? (
            <Text style={styles.aiCount}>{answers.length} models</Text>
          ) : null}
          <View style={styles.aiToggleBtn}>
            <Ionicons
              name={aiRepliesVisible ? 'chevron-down' : 'chevron-up'}
              size={18}
              color="#fff"
            />
          </View>
        </View>
      </TouchableOpacity>

      {aiRepliesVisible && answers.length === 0 ? (
        <GlassCard style={styles.aiLoadingCard}>
          <ActivityIndicator color="#A78BFA" size="small" />
          <Text style={styles.aiLoadingText}>Generating answers…</Text>
        </GlassCard>
      ) : null}

      {aiRepliesVisible && answers.length > 0 ? (
        <>
          <ScrollView
            horizontal
            style={styles.modelTabScroller}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.modelTabRow}
            nestedScrollEnabled
          >
            {answers.map((answer) => {
              const model = AI_MODELS[answer.model_name];
              const modelAccent = getModelAccent(answer.model_name, colors);
              const active = answer.model_name === selectedAnswer?.model_name;
              return (
                <TouchableOpacity
                  key={answer.id}
                  style={[
                    styles.modelTab,
                    active && {
                      backgroundColor: `${modelAccent}28`,
                      borderColor: modelAccent,
                    },
                  ]}
                  onPress={() => {
                    setSelectedModel(answer.model_name);
                    setAiExpanded(false);
                  }}
                  activeOpacity={0.88}
                >
                  <View style={[styles.modelDot, { backgroundColor: modelAccent }]} />
                  <Text
                    style={[styles.modelTabText, active && { color: modelAccent }]}
                    numberOfLines={1}
                  >
                    {model.displayName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {selectedAnswer && selectedModelConfig ? (
            <GlassCard
              style={[
                styles.aiResponseCard,
                aiExpanded && styles.expandedTextBackdrop,
                { borderLeftColor: getModelAccent(selectedAnswer.model_name, colors) },
              ]}
            >
              <View style={styles.aiResponseHeader}>
                <Text style={[styles.aiResponseModel, { color: getModelAccent(selectedAnswer.model_name, colors) }]}>
                  {selectedModelConfig.displayName}
                </Text>
                {aiExpanded ? (
                  <TouchableOpacity
                    onPress={() => setAiExpanded(false)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Collapse AI response"
                  >
                    <Text style={styles.aiCollapseHeaderBtn}>See less</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <ScrollView
                style={aiExpanded ? { maxHeight: aiSectionScrollMaxHeight } : undefined}
                scrollEnabled={aiExpanded}
                nestedScrollEnabled
                showsVerticalScrollIndicator={aiExpanded}
                keyboardShouldPersistTaps="handled"
                bounces={false}
                directionalLockEnabled
              >
                {selectedAnswerDisplay.isServiceError ? (
                  <Text style={[styles.aiResponseBody, { color: colors.error }]}>
                    {selectedAnswerDisplay.serviceErrorMessage}
                  </Text>
                ) : (
                  <ExpandableAiResponseText
                    text={answerBody}
                    resetKey={selectedAnswer.id}
                    expanded={aiExpanded}
                    collapsedLines={AI_ANSWER_COLLAPSED_LINES}
                    captureTouches={!aiExpanded}
                    pressTarget="all"
                    onToggle={setAiExpanded}
                    linkStyle={styles.aiExpandHint}
                    expandedStyle={styles.aiResponseBody}
                    collapsedStyle={styles.aiResponseBody}
                  />
                )}
              </ScrollView>
            </GlassCard>
          ) : null}
        </>
      ) : null}
    </>
  );

  return (
    <GestureDetector gesture={pinchGesture}>
      <View style={[styles.page, { height: pageHeight, width: screenWidth }]} collapsable={false}>
        <Reanimated.View
          style={[
            styles.videoColumn,
            { width: videoFrame.columnWidth, height: pageHeight },
            videoPinchAnimatedStyle,
          ]}
        >
          <View
            style={{
              position: 'absolute',
              top: videoFrame.frameTop,
              left: videoFrame.frameLeft,
              width: videoFrame.frameWidth,
              height: videoFrame.frameHeight,
              backgroundColor: '#000',
              overflow: 'visible',
            }}
          >
            {shouldMountPlayer && sharedPlayer ? (
              <>
                <VideoView
                  player={sharedPlayer}
                  style={{
                    position: 'absolute',
                    left: Math.round((videoFrame.frameWidth - coverFrameSize.width) / 2),
                    top: Math.round((videoFrame.frameHeight - coverFrameSize.height) / 2),
                    width: coverFrameSize.width,
                    height: coverFrameSize.height,
                  }}
                  contentFit="contain"
                  nativeControls={false}
                  allowsPictureInPicture={false}
                  surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
                  onFirstFrameRender={handleFirstFrame}
                />
                {!ready ? (
                  <View
                    style={{
                      position: 'absolute',
                      left: Math.round((videoFrame.frameWidth - coverFrameSize.width) / 2),
                      top: Math.round((videoFrame.frameHeight - coverFrameSize.height) / 2),
                      width: coverFrameSize.width,
                      height: coverFrameSize.height,
                    }}
                    pointerEvents="none"
                  >
                    <VideoPosterImage
                      videoUrl={post.video_url!}
                      videoThumbnailUrl={post.video_thumbnail_url}
                      style={StyleSheet.absoluteFill}
                      contentFit="contain"
                    />
                  </View>
                ) : null}
              </>
            ) : (
              <VideoPosterImage
                videoUrl={post.video_url!}
                videoThumbnailUrl={post.video_thumbnail_url}
                style={{
                  position: 'absolute',
                  left: Math.round((videoFrame.frameWidth - coverFrameSize.width) / 2),
                  top: Math.round((videoFrame.frameHeight - coverFrameSize.height) / 2),
                  width: coverFrameSize.width,
                  height: coverFrameSize.height,
                }}
                contentFit="contain"
              />
            )}

            {shouldMountPlayer && !ready && !videoError ? (
              <View style={styles.videoLoader} pointerEvents="none">
                <ActivityIndicator size="large" color="#fff" />
              </View>
            ) : null}

            {videoError ? (
              <View style={styles.videoLoader}>
                <View style={styles.loaderContent}>
                  <Ionicons name="alert-circle-outline" size={40} color="rgba(255,255,255,0.7)" />
                  <Text style={styles.errorText}>Couldn't load video</Text>
                  <TouchableOpacity style={styles.retrySmallBtn} onPress={retryVideo}>
                    <Ionicons name="refresh" size={18} color="#fff" />
                    <Text style={styles.retrySmallText}>Tap to retry</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            <View style={styles.playTapLayer} {...videoSwipePan.panHandlers}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={handleVideoTap}
                accessibilityRole="button"
                accessibilityLabel={
                  cleanFullscreen ? 'Exit fullscreen' : paused ? 'Play video' : 'Pause video'
                }
              />
              {!cleanFullscreen && paused && ready && !videoError ? (
                <Reanimated.View style={[styles.playOverlay, controlsOnlyAnimatedStyle]} pointerEvents="none">
                  <View style={styles.playCircle}>
                    <Ionicons name="play" size={isSmallScreen ? 28 : 36} color="#fff" style={{ marginLeft: 3 }} />
                  </View>
                </Reanimated.View>
              ) : null}
            </View>
          </View>
        </Reanimated.View>

        {cleanFullscreen ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleVideoTap}
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen video"
          />
        ) : null}

        <Reanimated.View
          style={[
            styles.postMenuBtn,
            { top: topInset + Spacing.sm },
            overlayAnimatedStyle,
            isFastForwarding ? { opacity: 0 } : null,
          ]}
          pointerEvents={cleanFullscreen || isScrubbing || isFastForwarding ? 'none' : 'auto'}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={() => setPostMenuVisible(true)}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Post options"
          >
            <View style={styles.postMenuBtnInner}>
              <Ionicons name="ellipsis-horizontal" size={18} color="#fff" />
            </View>
          </TouchableOpacity>
        </Reanimated.View>

        <>
          <GestureDetector gesture={leftSpeedHoldGesture}>
            <View
              style={[
                styles.speedHoldZoneLeft,
                {
                  width: speedHoldEdgeWidth,
                  height: pageHeight,
                },
              ]}
              pointerEvents={isScrubbing ? 'none' : 'auto'}
              accessibilityRole="button"
              accessibilityLabel="Hold to play faster"
            >
              {isFastForwarding && fastForwardSide === 'left' && !isFastForwardLocked ? (
                <View style={styles.speedHoldHintLeft} pointerEvents="none">
                  <View style={styles.speedHoldBadge}>
                    <Text style={styles.speedHoldBadgeText}>{FAST_PLAYBACK_RATE}x</Text>
                  </View>
                </View>
              ) : null}
            </View>
          </GestureDetector>

          <GestureDetector gesture={rightSpeedHoldGesture}>
            <View
              style={[
                styles.speedHoldZone,
                {
                  width: speedHoldEdgeWidth,
                  height: pageHeight,
                },
              ]}
              pointerEvents={isScrubbing ? 'none' : 'auto'}
              accessibilityRole="button"
              accessibilityLabel="Hold to play faster"
            >
              {isFastForwarding && fastForwardSide === 'right' && !isFastForwardLocked ? (
                <View style={styles.speedHoldHint} pointerEvents="none">
                  <View style={styles.speedHoldBadge}>
                    <Text style={styles.speedHoldBadgeText}>{FAST_PLAYBACK_RATE}x</Text>
                  </View>
                </View>
              ) : null}
            </View>
          </GestureDetector>
        </>

        {isFastForwardLocked ? (
          <TouchableOpacity
            style={[styles.speedLockAlert, { top: topInset + Spacing.sm + 2 }]}
            onPress={stopFastForward}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="2x speed locked. Tap to stop."
          >
            <Ionicons name="lock-closed" size={13} color="#fff" />
            <Text style={styles.speedLockAlertText}>2x Locked · Tap to stop</Text>
          </TouchableOpacity>
        ) : isFastForwarding ? (
          <View
            style={[styles.speedLockAlert, { top: topInset + Spacing.sm + 2 }]}
            pointerEvents="none"
          >
            <Ionicons name="swap-horizontal" size={13} color="#fff" />
            <Text style={styles.speedLockAlertText}>2x · Swipe center to lock</Text>
          </View>
        ) : null}

        <Reanimated.View
          style={[
            styles.bottomOverlay,
            { width: screenWidth },
            overlayAnimatedStyle,
            isFastForwarding ? { opacity: 0 } : null,
          ]}
          pointerEvents={cleanFullscreen || isFastForwarding ? 'none' : 'box-none'}
        >
          <View
            style={[
              styles.bottomOverlayInner,
              {
                paddingBottom: bottomPadding,
                paddingRight: Spacing.md,
              },
            ]}
            pointerEvents={cleanFullscreen ? 'none' : 'auto'}
          >
            <View style={styles.bottomContentStack} {...bottomSwipePan.panHandlers}>
              <View pointerEvents="box-none">
                <TouchableOpacity
                style={[
                  styles.authorRow,
                  {
                    gap: isSmallScreen ? 6 : 8,
                    maxWidth: Math.round(screenWidth * (isSmallScreen ? 0.78 : 0.84)),
                  },
                ]}
                onPress={() => post.user?.id && onUserPress(post.user.id)}
                disabled={isScrubbing}
                activeOpacity={0.85}
              >
                <View
                  style={[
                    styles.authorAvatar,
                    {
                      width: authorAvatarSize,
                      height: authorAvatarSize,
                      borderRadius: authorAvatarSize / 2,
                    },
                  ]}
                >
                  {post.user?.avatar_url ? (
                    <Image
                      source={{ uri: post.user.avatar_url }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text
                      style={[
                        styles.authorAvatarLetter,
                        isSmallScreen && { fontSize: FontSize.xs },
                      ]}
                    >
                      {(post.user?.display_name ?? 'U')[0].toUpperCase()}
                    </Text>
                  )}
                </View>
                <View style={[styles.authorMeta, { gap: isCompactHeight ? 1 : 2 }]}>
                  <View style={styles.authorNameRow}>
                    <Text
                      style={[styles.authorName, { fontSize: authorNameSize }]}
                      numberOfLines={1}
                    >
                      {post.user?.display_name ?? 'User'}
                    </Text>
                    {post.user?.is_premium ? <PremiumBlueMark size={premiumMarkSize} /> : null}
                  </View>
                  <View style={styles.timeRow}>
                    <PostVisibilityIcon
                      visibility={post.visibility}
                      color="rgba(255,255,255,0.55)"
                      size={visibilityIconSize}
                    />
                    <Text
                      style={[styles.timeLine, { fontSize: authorTimeSize }]}
                      numberOfLines={1}
                    >
                      {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>

              {post.is_surprised ? (
                <View style={styles.surprisedAboveCaption}>
                  <SurprisedPostTab noOuterMargin />
                </View>
              ) : null}

              <View style={answers.length > 0 ? { paddingRight: actionSize + 14 } : undefined}>
                {renderCaption()}
              </View>
              </View>

              {progressBarEligible ? (
                <Reanimated.View
                  style={[
                    styles.videoProgressSlot,
                    progressBarSlotAnimatedStyle,
                  ]}
                  pointerEvents={progressBarEngaged ? 'auto' : 'none'}
                >
                  <GestureDetector gesture={progressBarGesture}>
                    <View
                      style={styles.videoProgressTrackHost}
                      collapsable={false}
                      onLayout={(e) => {
                        progressBarWidthRef.current = e.nativeEvent.layout.width;
                      }}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onStartShouldSetResponderCapture={() => true}
                      onMoveShouldSetResponderCapture={() => true}
                      onResponderTerminationRequest={() => false}
                      accessibilityRole="adjustable"
                      accessibilityLabel="Video progress"
                      accessibilityHint="Tap or drag the bar to seek forward or backward"
                    >
                      <View
                        style={[
                          styles.videoProgressTrack,
                          progressControlsActive && styles.videoProgressTrackActive,
                          isScrubbing && styles.videoProgressTrackScrubbing,
                        ]}
                      >
                        <View
                          style={[
                            styles.videoProgressFill,
                            isScrubbing && styles.videoProgressFillScrubbing,
                            { width: `${Math.round(playbackProgress * 10000) / 100}%` },
                          ]}
                        />
                      </View>
                    </View>
                  </GestureDetector>
                </Reanimated.View>
              ) : null}

              <View
                style={styles.bottomControlDock}
                pointerEvents={isScrubbing ? 'none' : 'auto'}
              >
                <View style={styles.reactionDock}>
                  <ReactionBar
                    postId={post.id}
                    counts={post.reaction_counts}
                    userReaction={post.user_reaction}
                    variant="circle"
                    darkSurface
                  />
                </View>

                <View style={[styles.bottomActionGroup, { gap: 6 }]}>
                  <TouchableOpacity
                    style={styles.bottomAction}
                    onPress={handleSendToAiStudio}
                    activeOpacity={0.88}
                    accessibilityLabel="Send to AI Studio"
                    accessibilityRole="button"
                  >
                    <View
                      style={[
                        styles.bottomIconButton,
                        {
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                        },
                      ]}
                    >
                      <Ionicons name="sparkles-outline" size={20} color="#fff" />
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.bottomAction}
                    onPress={onOpenComments}
                    activeOpacity={0.88}
                    accessibilityLabel="Advice"
                    accessibilityRole="button"
                  >
                    <View
                      style={[
                        styles.bottomIconButton,
                        {
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                        },
                      ]}
                    >
                      <Ionicons name="chatbubble-ellipses-outline" size={20} color="#fff" />
                      {showAdviceBadge ? (
                        <View style={styles.railCountBadge}>
                          <Text style={styles.railCountBadgeText}>
                            {adviceCount > 99 ? '99+' : adviceCount}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.bottomAction}
                    onPress={() => void handleSavePress()}
                    disabled={saveBusy}
                    activeOpacity={0.88}
                    accessibilityLabel={userSaved ? SocialLabels.removeFromCollection : SocialLabels.collectPost}
                    accessibilityRole="button"
                    accessibilityState={{ selected: userSaved, disabled: saveBusy }}
                  >
                    <View
                      style={[
                        styles.bottomIconButton,
                        userSaved ? styles.bottomSaveBtnActive : null,
                        {
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                        },
                      ]}
                    >
                      <Ionicons
                        name={userSaved ? 'bookmark' : 'bookmark-outline'}
                        size={20}
                        color="#fff"
                      />
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.bottomAction}
                    onPress={() => void handleSharePost()}
                    activeOpacity={0.88}
                    accessibilityLabel="Share post"
                    accessibilityRole="button"
                  >
                    <View
                      style={[
                        styles.bottomIconButton,
                        {
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                        },
                      ]}
                    >
                      <Ionicons name="arrow-redo-outline" size={20} color="#fff" />
                    </View>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
            {answers.length > 0 ? (
              <View
                style={[
                  styles.verticalAiRail,
                  {
                    gap: actionGroupGap,
                    bottom:
                      bottomPadding +
                      40 +
                      14 +
                      (progressBarEngaged ? PROGRESS_BAR_SLOT_HEIGHT : 0),
                    right: Spacing.md,
                  },
                ]}
                pointerEvents={isScrubbing ? 'none' : 'auto'}
              >
                {answers.map((ans) => {
                  const totalReacts = aiReactionTotals[ans.id] ?? 0;
                  return (
                    <TouchableOpacity
                      key={ans.id || ans.model_name}
                      style={styles.bottomAction}
                      onPress={() => {
                        triggerSelectionHaptic();
                        if (onOpenAiResponses) {
                          onOpenAiResponses(ans.model_name);
                        } else {
                          onOpenComments();
                        }
                      }}
                      activeOpacity={0.88}
                      accessibilityRole="button"
                      accessibilityLabel={`View ${MODEL_BRAND[ans.model_name]} AI response, ${totalReacts} reactions`}
                    >
                      <View
                        style={[
                          styles.aiRailIcon,
                          {
                            width: actionSize,
                            height: actionSize,
                            borderRadius: actionSize / 2,
                          },
                        ]}
                      >
                        <AiModelLogo model={ans.model_name} size={actionIconSize} isDark />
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
          </View>
        </Reanimated.View>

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
                  paddingBottom: Math.max(bottomInset, Spacing.md) + Spacing.sm,
                },
              ]}
            >
              <View style={[styles.menuHandle, { backgroundColor: colors.border }]} />
              {isOwnPost ? (
                <>
                  <TouchableOpacity
                    style={styles.menuRow}
                    onPress={() => void handleToggleReactorsHidden()}
                    disabled={menuBusy}
                    activeOpacity={0.65}
                    accessibilityRole="button"
                    accessibilityLabel={reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'}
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
                    onPress={handleCopyLink}
                    activeOpacity={0.65}
                    accessibilityRole="button"
                    accessibilityLabel="Copy link"
                  >
                    <Ionicons name="link-outline" size={22} color={colors.primary} style={styles.menuRowIcon} />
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
                    <Ionicons name="trash-outline" size={22} color={colors.error} style={styles.menuRowIcon} />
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
                    <Ionicons name="flag-outline" size={22} color={colors.warning} style={styles.menuRowIcon} />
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
                    <Ionicons name="ban-outline" size={22} color={colors.error} style={styles.menuRowIcon} />
                    <Text style={[styles.menuRowLabel, { color: colors.error }]}>Block</Text>
                  </TouchableOpacity>
                  <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                  <TouchableOpacity
                    style={styles.menuRow}
                    onPress={handleCopyLink}
                    activeOpacity={0.65}
                    accessibilityRole="button"
                    accessibilityLabel="Copy link"
                  >
                    <Ionicons name="link-outline" size={22} color={colors.primary} style={styles.menuRowIcon} />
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
                <Text style={[styles.menuCancelLabel, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingLabel: {
    color: 'rgba(255,255,255,0.6)',
    marginTop: Spacing.md,
    fontSize: FontSize.sm,
  },
  page: {
    backgroundColor: '#000',
    overflow: 'visible',
  },
  videoColumn: {
    alignSelf: 'center',
    backgroundColor: '#000',
    overflow: 'visible',
  },
  videoLoader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  loaderContent: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  errorText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginTop: Spacing.xs,
  },
  retrySmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(108,92,231,0.6)',
    marginTop: Spacing.sm,
  },
  retrySmallText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  playTapLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 3,
  },
  playOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  topBadges: {
    position: 'absolute',
    right: Spacing.md,
    alignItems: 'flex-end',
    gap: Spacing.sm,
    zIndex: 12,
  },
  postMenuBtn: {
    position: 'absolute',
    right: Spacing.md,
    zIndex: 13,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  postMenuBtnInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedHoldZone: {
    position: 'absolute',
    top: 0,
    right: 0,
    zIndex: 10,
  },
  speedHoldZoneLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
  },
  speedHoldHint: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: Spacing.lg,
  },
  speedHoldHintLeft: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: Spacing.lg,
  },
  speedLockAlert: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 35,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  speedLockAlertText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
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
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  standaloneProgressBarWrap: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 25,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  speedHoldBadge: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  speedHoldBadgeText: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  videoProgressSlot: {
    width: '100%',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  videoProgressTrackHost: {
    position: 'relative',
    justifyContent: 'center',
    height: PROGRESS_BAR_SLOT_HEIGHT,
    paddingVertical: Spacing.sm,
  },
  videoProgressTrack: {
    height: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  videoProgressTrackActive: {
    height: 4.5,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.24)',
  },
  videoProgressTrackScrubbing: {
    height: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.32)',
  },
  videoProgressFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  videoProgressFillScrubbing: {
    backgroundColor: '#FFFFFF',
  },
  rightRail: {
    position: 'absolute',
    right: Spacing.sm,
    alignItems: 'center',
    zIndex: 12,
  },
  railActionWrap: {
    alignItems: 'center',
    gap: 5,
    overflow: 'visible',
  },
  railAvatarOuter: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.95)',
    backgroundColor: 'rgba(108,92,231,0.28)',
    shadowColor: '#6C5CE7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.42,
    shadowRadius: 10,
    elevation: 6,
  },
  railAvatarInner: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6C5CE7',
  },
  railAvatarLetter: {
    color: '#fff',
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  railGlassBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
    overflow: 'visible',
  },
  railGlassBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.34)',
    borderColor: 'rgba(167,139,250,0.52)',
  },
  railMuteBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.52)',
    borderColor: 'rgba(196,181,253,0.78)',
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
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCountBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  railBtnLabel: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 0.25,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bottomOverlay: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    zIndex: 11,
    justifyContent: 'flex-end',
  },
  bottomOverlayInner: {
    width: '100%',
    paddingLeft: Spacing.md,
  },
  bottomContentStack: {
    width: '100%',
    flexDirection: 'column',
    gap: 0,
  },
  captionWrap: {
    marginBottom: 0,
  },
  captionScroll: {
    marginBottom: 0,
  },
  aiSectionScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  bottomControlDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: Spacing.md,
  },
  verticalAiRail: {
    position: 'absolute',
    alignItems: 'center',
    zIndex: 4,
  },
  aiRailIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  surprisedAboveCaption: {
    marginTop: 4,
    marginBottom: 2,
  },
  reactionDock: {
    flexShrink: 1,
    minWidth: 0,
  },
  bottomActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    marginLeft: 'auto',
  },
  bottomAction: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  bottomIconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.26,
    shadowRadius: 7,
    elevation: 5,
    overflow: 'visible',
  },
  bottomSaveBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.52)',
    borderColor: 'rgba(196,181,253,0.78)',
  },
  authorAvatar: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6C5CE7',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.9)',
    flexShrink: 0,
  },
  authorAvatarLetter: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  authorName: {
    color: '#fff',
    fontWeight: '800',
    flexShrink: 1,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  timeLine: {
    color: 'rgba(255,255,255,0.55)',
    flexShrink: 1,
  },
  caption: {
    color: '#fff',
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  captionMore: {
    color: '#C4B5FD',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  expandedTextBackdrop: {
    backgroundColor: EXPANDED_TEXT_BACKDROP,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  expandLinkHit: {
    marginTop: 0,
    alignSelf: 'flex-start',
  },
  captionMuted: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: FontSize.sm,
    fontStyle: 'italic',
  },
  aiBlock: {
    marginTop: 0,
    marginBottom: 0,
  },
  aiBlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 0,
    marginBottom: 0,
    marginTop: 4,
  },
  aiHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  aiToggleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  aiTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiTitle: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  aiCount: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  modelTabRow: {
    gap: Spacing.sm,
    paddingRight: Spacing.md,
    alignItems: 'center',
  },
  modelTabScroller: {
    height: 34,
    marginTop: 6,
    marginBottom: 6,
  },
  modelTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modelDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  modelTabText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  glassCard: {
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  glassCardAndroid: {
    backgroundColor: 'rgba(16,16,20,0.82)',
  },
  aiLoadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  aiLoadingText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: FontSize.sm,
  },
  aiResponseCard: {
    padding: Spacing.md,
    borderLeftWidth: 3,
  },
  aiResponseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  aiResponseModel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  expandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  aiExpandHint: {
    color: '#C4B5FD',
    fontSize: FontSize.xs,
    fontWeight: '700',
    marginTop: 6,
  },
  aiCollapseHeaderBtn: {
    color: '#C4B5FD',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  aiResponseBody: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
  backBtn: {
    position: 'absolute',
    left: Spacing.md,
    zIndex: 30,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  emptyTitle: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: FontSize.md,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  retryBtn: {
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: '#6C5CE7',
  },
  retryBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  menuRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  menuSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  menuHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.md,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  menuRowIcon: {
    marginRight: Spacing.md,
  },
  menuRowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Spacing.md + 22,
  },
  menuCancel: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
  },
  menuCancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});

export { styles as videoScrollStyles };
