import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  StyleSheet,
  BackHandler,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';

import { configureVideoAudioMode } from '../lib/videoPrefetch';
import { subscribePostReactionChanged, type PostReactionPatch } from '../lib/postActions';
import { useAuth } from '../contexts/AuthContext';
import {
  VideoScrollPage,
  getVideoScrollLayout,
  videoScrollStyles,
} from './VideoScrollPage';
import { SmartFeedAdvicesSheet } from './SmartFeedAdvicesSheet';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import {
  getSmartFeedHeroRect,
  type SmartFeedHeroRect,
} from '../contexts/SmartFeedVideoActiveContext';
import { resolveSmartFeedCardFrameLayout } from '../lib/smartFeedLayout';
import { SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS } from '../lib/smartFeedMediaFrame';
import type { QuestionWithAnswers } from '../types/database';
import { Spacing } from '../constants/theme';
import { getSharedVideoPlayerCurrentTimeMs } from '../lib/sharedVideoPlayerPool';

const OPEN_DURATION_MS = 195;
const CLOSE_DURATION_MS = 185;
const PRE_FINISH_TAKEOVER_LEAD_MS = 42;
const DISMISS_DISTANCE_PX = 88;
const DISMISS_VELOCITY = 520;
const LEFT_EDGE_STRIP_WIDTH = 24;

export type SmartFeedFullViewVideoSheetProps = {
  post: QuestionWithAnswers;
  initialPositionMs?: number;
  isFocused: boolean;
  /** Keep native VideoPlayer running after exit (true for SmartFeed in-feed return). */
  keepPlayingOnClose: boolean;
  /** Called ~42ms before landing so the card player underneath pre-warms its surface while hidden. */
  onBeforeFinishClose?: () => void;
  /** Called once the return-to-card animation finishes and card takeover can occur. */
  onFinishClose: (lastPositionMs: number) => void;
  onOpenUserProfile: (userId: string) => void;
  onPostDeleted?: (postId: string) => void;
  onAuthorBlocked?: (authorId: string) => void;
  initialOpenAdvices?: boolean;
};

export function SmartFeedFullViewVideoSheet({
  post: initialPost,
  initialPositionMs = 0,
  isFocused,
  keepPlayingOnClose,
  onBeforeFinishClose,
  onFinishClose,
  onOpenUserProfile,
  onPostDeleted,
  onAuthorBlocked,
  initialOpenAdvices = false,
}: SmartFeedFullViewVideoSheetProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const [post, setPost] = useState<QuestionWithAnswers>(initialPost);
  const [advicesVisible, setAdvicesVisible] = useState(false);
  const didInitialOpenAdvicesRef = useRef(false);

  useEffect(() => {
    if (!initialOpenAdvices || didInitialOpenAdvicesRef.current) return;
    didInitialOpenAdvicesRef.current = true;
    const t = setTimeout(() => {
      setAdvicesVisible(true);
    }, 180);
    return () => clearTimeout(t);
  }, [initialOpenAdvices]);
  const [cleanFullscreen, setCleanFullscreen] = useState(false);
  const [progressScrubLocked, setProgressScrubLocked] = useState(false);
  const [textScrollLocked, setTextScrollLocked] = useState(false);
  const [rootOrigin, setRootOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [videoFrameSize, setVideoFrameSize] = useState<{
    frameWidth: number;
    frameHeight: number;
  }>({
    frameWidth: screenWidth,
    frameHeight: screenHeight,
  });

  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const currentPositionMsRef = useRef(initialPositionMs);
  const closeInvokedRef = useRef(false);
  const closingStartedRef = useRef(false);
  const preFinishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const postRef = useRef(post);
  postRef.current = post;
  const liveCommentCount = useLiveCommentCount(post.id, post.comment_count ?? 0);
  const onBeforeFinishCloseRef = useRef(onBeforeFinishClose);
  onBeforeFinishCloseRef.current = onBeforeFinishClose;
  const onFinishCloseRef = useRef(onFinishClose);
  onFinishCloseRef.current = onFinishClose;

  const layout = useMemo(
    () => getVideoScrollLayout(screenWidth, screenHeight),
    [screenWidth, screenHeight],
  );
  const { videoWidth, pageHeight, isTablet, isLargeTablet } = layout;

  const measuredHeroRect = getSmartFeedHeroRect(initialPost.id);
  const hasCardRect = Boolean(keepPlayingOnClose && measuredHeroRect);

  const targetRect = useMemo<SmartFeedHeroRect>(() => {
    if (keepPlayingOnClose && measuredHeroRect) {
      return {
        x: measuredHeroRect.x - rootOrigin.x,
        y: measuredHeroRect.y - rootOrigin.y,
        width: measuredHeroRect.width,
        height: measuredHeroRect.height,
        borderRadius: measuredHeroRect.borderRadius,
      };
    }
    const width = Math.round(screenWidth * 0.88);
    const height = Math.round(pageHeight * 0.88);
    return {
      x: Math.round((screenWidth - width) / 2),
      y: Math.round(pageHeight * 0.12),
      width,
      height,
      borderRadius: 28,
    };
  }, [keepPlayingOnClose, measuredHeroRect, pageHeight, rootOrigin.x, rootOrigin.y, screenWidth]);

  const targetInnerScale = useMemo(() => {
    const fw = Math.max(1, videoFrameSize.frameWidth);
    const fh = Math.max(1, videoFrameSize.frameHeight);
    return Math.max(targetRect.width / fw, targetRect.height / fh);
  }, [targetRect.height, targetRect.width, videoFrameSize.frameHeight, videoFrameSize.frameWidth]);

  // Shared values kept on UI thread so video animation never triggers JS layout passes.
  const cardXSV = useSharedValue(targetRect.x);
  const cardYSV = useSharedValue(targetRect.y);
  const cardWSV = useSharedValue(targetRect.width);
  const cardHSV = useSharedValue(targetRect.height);
  const cardRSV = useSharedValue(targetRect.borderRadius);
  const cardInnerScaleSV = useSharedValue(targetInnerScale);
  const screenWSV = useSharedValue(screenWidth);
  const screenHSV = useSharedValue(pageHeight);
  const hasCardRectSV = useSharedValue(hasCardRect);

  useLayoutEffect(() => {
    cardXSV.value = targetRect.x;
    cardYSV.value = targetRect.y;
    cardWSV.value = targetRect.width;
    cardHSV.value = targetRect.height;
    cardRSV.value = targetRect.borderRadius;
    cardInnerScaleSV.value = targetInnerScale;
    screenWSV.value = screenWidth;
    screenHSV.value = pageHeight;
    hasCardRectSV.value = hasCardRect;
  }, [
    cardXSV,
    cardYSV,
    cardWSV,
    cardHSV,
    cardRSV,
    cardInnerScaleSV,
    screenWSV,
    screenHSV,
    hasCardRectSV,
    hasCardRect,
    targetRect.x,
    targetRect.y,
    targetRect.width,
    targetRect.height,
    targetRect.borderRadius,
    targetInnerScale,
    screenWidth,
    pageHeight,
  ]);

  const morph = useSharedValue(hasCardRect ? 0 : 0.88);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const isClosing = useSharedValue(false);
  const closeProgress = useSharedValue(0);

  const startLeft = useSharedValue(0);
  const startTop = useSharedValue(0);
  const startW = useSharedValue(screenWidth);
  const startH = useSharedValue(pageHeight);
  const startR = useSharedValue(0);
  const startInnerScale = useSharedValue(1);
  const startBackdrop = useSharedValue(1);
  const startChrome = useSharedValue(1);

  const measureRoot = useCallback(() => {
    rootRef.current?.measureInWindow((rx, ry) => {
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return;
      setRootOrigin((prev) => (prev.x === rx && prev.y === ry ? prev : { x: rx, y: ry }));
    });
  }, []);

  const clearPreFinishTimer = useCallback(() => {
    if (preFinishTimerRef.current) {
      clearTimeout(preFinishTimerRef.current);
      preFinishTimerRef.current = null;
    }
  }, []);

  const schedulePreFinishTakeover = useCallback(() => {
    clearPreFinishTimer();
    if (!onBeforeFinishCloseRef.current) return;
    preFinishTimerRef.current = setTimeout(() => {
      preFinishTimerRef.current = null;
      onBeforeFinishCloseRef.current?.();
    }, Math.max(0, CLOSE_DURATION_MS - PRE_FINISH_TAKEOVER_LEAD_MS));
  }, [clearPreFinishTimer]);

  useEffect(() => () => clearPreFinishTimer(), [clearPreFinishTimer]);

  useEffect(() => {
    setPost(initialPost);
    setAdvicesVisible(false);
    setCleanFullscreen(false);
    setProgressScrubLocked(false);
    setTextScrollLocked(false);
    closeInvokedRef.current = false;
    closingStartedRef.current = false;
    clearPreFinishTimer();
    currentPositionMsRef.current = initialPositionMs;

    dragX.value = 0;
    dragY.value = 0;
    isClosing.value = false;
    closeProgress.value = 0;
    morph.value = hasCardRect ? 0 : 0.88;
    morph.value = withTiming(1, {
      duration: OPEN_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });

    void configureVideoAudioMode().catch(() => { });
  }, [
    initialPost,
    initialPositionMs,
    hasCardRect,
    morph,
    dragX,
    dragY,
    isClosing,
    closeProgress,
    clearPreFinishTimer,
  ]);

  useEffect(() => {
    return subscribePostReactionChanged((patch: PostReactionPatch) => {
      setPost((prev) =>
        prev.id === patch.postId
          ? { ...prev, reaction_counts: patch.reaction_counts, user_reaction: patch.user_reaction }
          : prev,
      );
    });
  }, []);

  const finishCloseOnJS = useCallback(() => {
    if (closeInvokedRef.current) return;
    closeInvokedRef.current = true;
    clearPreFinishTimer();
    const liveMs =
      getSharedVideoPlayerCurrentTimeMs(postRef.current.video_url) ??
      currentPositionMsRef.current;
    currentPositionMsRef.current = liveMs;
    onFinishCloseRef.current(liveMs);
  }, [clearPreFinishTimer]);

  const markClosingOnJS = useCallback(() => {
    closingStartedRef.current = true;
    schedulePreFinishTakeover();
  }, [schedulePreFinishTakeover]);

  const startCloseToCardWorklet = useCallback(() => {
    'worklet';
    if (isClosing.value) return;
    isClosing.value = true;
    runOnJS(markClosingOnJS)();

    const m = morph.value;
    const bLeft = cardXSV.value * (1 - m);
    const bTop = cardYSV.value * (1 - m);
    const bW = cardWSV.value + (screenWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (screenHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    const dragDist = Math.max(dragY.value, dragX.value * 0.85);
    const dragRatio = Math.min(1, Math.max(0, dragDist / 320));
    const shrink = 1 - dragRatio * 0.22;

    const curW = bW * shrink;
    const curH = bH * shrink;
    startLeft.value = bLeft + (bW - curW) / 2 + dragX.value;
    startTop.value = bTop + (bH - curH) / 2 + dragY.value;
    startW.value = curW;
    startH.value = curH;
    startR.value = Math.max(bR, dragRatio * cardRSV.value);
    startInnerScale.value = bScale * shrink;
    startBackdrop.value = m * Math.max(0, 1 - dragRatio * 0.82);
    const openFade = Math.max(0, Math.min(1, (m - 0.35) / 0.65));
    const dragFade = Math.max(0, 1 - Math.min(1, dragDist / 72));
    startChrome.value = openFade * dragFade;

    closeProgress.value = 0;
    closeProgress.value = withTiming(
      1,
      {
        duration: CLOSE_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      },
      (finished) => {
        if (finished) {
          runOnJS(finishCloseOnJS)();
        }
      },
    );
  }, [
    cardHSV,
    cardInnerScaleSV,
    cardRSV,
    cardWSV,
    cardXSV,
    cardYSV,
    closeProgress,
    dragX,
    dragY,
    finishCloseOnJS,
    isClosing,
    markClosingOnJS,
    morph,
    screenHSV,
    screenWSV,
    startBackdrop,
    startChrome,
    startH,
    startInnerScale,
    startLeft,
    startR,
    startTop,
    startW,
    schedulePreFinishTakeover,
  ]);

  const triggerButtonClose = useCallback(() => {
    if (closeInvokedRef.current || closingStartedRef.current || isClosing.value) return;
    closingStartedRef.current = true;
    isClosing.value = true;
    schedulePreFinishTakeover();

    const m = morph.value;
    const bLeft = cardXSV.value * (1 - m);
    const bTop = cardYSV.value * (1 - m);
    const bW = cardWSV.value + (screenWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (screenHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    startLeft.value = bLeft + dragX.value;
    startTop.value = bTop + dragY.value;
    startW.value = bW;
    startH.value = bH;
    startR.value = bR;
    startInnerScale.value = bScale;
    startBackdrop.value = m;
    startChrome.value = Math.max(0, Math.min(1, (m - 0.35) / 0.65));

    closeProgress.value = 0;
    closeProgress.value = withTiming(
      1,
      {
        duration: CLOSE_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      },
      (finished) => {
        if (finished) {
          runOnJS(finishCloseOnJS)();
        }
      },
    );
  }, [
    cardHSV,
    cardInnerScaleSV,
    cardRSV,
    cardWSV,
    cardXSV,
    cardYSV,
    closeProgress,
    dragX,
    dragY,
    finishCloseOnJS,
    isClosing,
    morph,
    screenHSV,
    screenWSV,
    startBackdrop,
    startChrome,
    startH,
    startInnerScale,
    startLeft,
    startR,
    startTop,
    startW,
    schedulePreFinishTakeover,
  ]);

  useEffect(() => {
    if (!isFocused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (progressScrubLocked) return true;
      if (advicesVisible) {
        setAdvicesVisible(false);
        return true;
      }
      triggerButtonClose();
      return true;
    });
    return () => sub.remove();
  }, [advicesVisible, isFocused, progressScrubLocked, triggerButtonClose]);

  const dismissGestureEnabled =
    isFocused &&
    !advicesVisible &&
    !progressScrubLocked &&
    !textScrollLocked &&
    !cleanFullscreen;

  const dismissDownPan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dismissGestureEnabled)
        .maxPointers(1)
        .activeOffsetY(14)
        .failOffsetY(-8)
        .failOffsetX([-24, 24])
        .onUpdate((e) => {
          if (isClosing.value) return;
          dragY.value = Math.max(0, e.translationY);
          dragX.value = e.translationX * 0.48;
        })
        .onEnd((e) => {
          if (isClosing.value) return;
          if (dragY.value >= DISMISS_DISTANCE_PX || e.velocityY >= DISMISS_VELOCITY) {
            startCloseToCardWorklet();
            return;
          }
          dragX.value = withSpring(0, { damping: 24, stiffness: 340, mass: 0.8 });
          dragY.value = withSpring(0, { damping: 24, stiffness: 340, mass: 0.8 });
        }),
    [dismissGestureEnabled, dragX, dragY, isClosing, startCloseToCardWorklet],
  );

  const edgeSwipePan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dismissGestureEnabled)
        .maxPointers(1)
        .activeOffsetX(14)
        .failOffsetX(-10)
        .failOffsetY([-20, 20])
        .onUpdate((e) => {
          if (isClosing.value) return;
          dragX.value = Math.max(0, e.translationX);
          dragY.value = Math.max(0, e.translationY * 0.35);
        })
        .onEnd((e) => {
          if (isClosing.value) return;
          if (dragX.value >= DISMISS_DISTANCE_PX * 0.9 || e.velocityX >= DISMISS_VELOCITY) {
            startCloseToCardWorklet();
            return;
          }
          dragX.value = withSpring(0, { damping: 24, stiffness: 340, mass: 0.8 });
          dragY.value = withSpring(0, { damping: 24, stiffness: 340, mass: 0.8 });
        }),
    [dismissGestureEnabled, dragX, dragY, isClosing, startCloseToCardWorklet],
  );

  const controlsOpacitySV = useDerivedValue(() => {
    if (isClosing.value) {
      return startChrome.value * Math.max(0, 1 - closeProgress.value * 3.2);
    }
    const dragDist = Math.max(dragY.value, dragX.value * 0.85);
    const dragFade = Math.max(0, 1 - Math.min(1, dragDist / 72));
    const openFade = Math.max(0, Math.min(1, (morph.value - 0.35) / 0.65));
    return openFade * dragFade;
  });

  const backdropAnimatedStyle = useAnimatedStyle(() => {
    if (isClosing.value) {
      return {
        opacity: startBackdrop.value * Math.max(0, 1 - closeProgress.value * 1.15),
      };
    }
    const dragDist = Math.max(dragY.value, dragX.value * 0.85);
    const dragRatio = Math.min(1, Math.max(0, dragDist / 320));
    return {
      opacity: morph.value * Math.max(0, 1 - dragRatio * 0.82),
    };
  });

  const clipBoxAnimatedStyle = useAnimatedStyle(() => {
    if (isClosing.value) {
      const t = closeProgress.value;
      return {
        left: interpolate(t, [0, 1], [startLeft.value, cardXSV.value]),
        top: interpolate(t, [0, 1], [startTop.value, cardYSV.value]),
        width: interpolate(t, [0, 1], [startW.value, cardWSV.value]),
        height: interpolate(t, [0, 1], [startH.value, cardHSV.value]),
        borderRadius: interpolate(t, [0, 1], [startR.value, cardRSV.value]),
        opacity: hasCardRectSV.value ? 1 : interpolate(t, [0, 0.25, 1], [1, 0.9, 0]),
      };
    }

    const m = morph.value;
    const bLeft = cardXSV.value * (1 - m);
    const bTop = cardYSV.value * (1 - m);
    const bW = cardWSV.value + (screenWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (screenHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);

    const dragDist = Math.max(dragY.value, dragX.value * 0.85);
    const dragRatio = Math.min(1, Math.max(0, dragDist / 320));
    const shrink = 1 - dragRatio * 0.22;
    const w = bW * shrink;
    const h = bH * shrink;

    return {
      left: bLeft + (bW - w) / 2 + dragX.value,
      top: bTop + (bH - h) / 2 + dragY.value,
      width: w,
      height: h,
      borderRadius: Math.max(bR, dragRatio * cardRSV.value),
      opacity: hasCardRectSV.value ? 1 : interpolate(m, [0.88, 1], [0, 1]),
    };
  });

  const innerPageAnimatedStyle = useAnimatedStyle(() => {
    if (isClosing.value) {
      const t = closeProgress.value;
      const w = interpolate(t, [0, 1], [startW.value, cardWSV.value]);
      const h = interpolate(t, [0, 1], [startH.value, cardHSV.value]);
      const scale = interpolate(t, [0, 1], [startInnerScale.value, cardInnerScaleSV.value]);
      return {
        transform: [
          { translateX: (w - screenWSV.value) / 2 },
          { translateY: (h - screenHSV.value) / 2 },
          { scale },
        ],
      };
    }

    const m = morph.value;
    const bW = cardWSV.value + (screenWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (screenHSV.value - cardHSV.value) * m;
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    const dragDist = Math.max(dragY.value, dragX.value * 0.85);
    const dragRatio = Math.min(1, Math.max(0, dragDist / 320));
    const shrink = 1 - dragRatio * 0.22;

    return {
      transform: [
        { translateX: (bW * shrink - screenWSV.value) / 2 },
        { translateY: (bH * shrink - screenHSV.value) / 2 },
        { scale: bScale * shrink },
      ],
    };
  });

  const backBtnAnimatedStyle = useAnimatedStyle(() => ({
    opacity: controlsOpacitySV.value,
  }));

  const handleVideoFrameChange = useCallback(
    (frame: { frameWidth: number; frameHeight: number }) => {
      setVideoFrameSize((prev) =>
        Math.abs(prev.frameWidth - frame.frameWidth) < 1 &&
        Math.abs(prev.frameHeight - frame.frameHeight) < 1
          ? prev
          : { frameWidth: frame.frameWidth, frameHeight: frame.frameHeight },
      );
    },
    [],
  );

  const handlePositionChange = useCallback((positionMs: number) => {
    currentPositionMsRef.current = positionMs;
  }, []);

  const updatePost = useCallback((updated: QuestionWithAnswers) => {
    setPost((prev) => (prev.id === updated.id ? { ...prev, ...updated } : prev));
  }, []);

  const handleDeleted = useCallback(
    (deletedPostId: string) => {
      onPostDeleted?.(deletedPostId);
    },
    [onPostDeleted],
  );

  const handleAuthorBlocked = useCallback(
    (authorId: string) => {
      onAuthorBlocked?.(authorId);
    },
    [onAuthorBlocked],
  );

  const [advicesInitialTab, setAdvicesInitialTab] = useState<'advice' | 'ai_responses'>('advice');
  const [advicesInitialModel, setAdvicesInitialModel] = useState<
    import('../types/models').AiModelName | null
  >(null);
  const openAdvices = useCallback(() => {
    setAdvicesInitialTab('advice');
    setAdvicesInitialModel(null);
    setAdvicesVisible(true);
  }, []);
  const openAiResponses = useCallback((model?: import('../types/models').AiModelName) => {
    setAdvicesInitialTab('ai_responses');
    setAdvicesInitialModel(model ?? null);
    setAdvicesVisible(true);
  }, []);
  const closeAdvices = useCallback(() => setAdvicesVisible(false), []);

  const advicesHeight = Math.max(240, Math.round(pageHeight * 0.7));
  const adviceSheetTranslateY = useSharedValue(advicesHeight);

  useEffect(() => {
    if (!advicesVisible) {
      adviceSheetTranslateY.value = advicesHeight;
    }
  }, [advicesHeight, advicesVisible, adviceSheetTranslateY]);

  const adviceTopHeight = Math.max(160, pageHeight - advicesHeight);
  const adviceTopAvailable = Math.max(120, adviceTopHeight - insets.top - Spacing.xs);
  const adviceSplitScale = Math.min(1, adviceTopAvailable / Math.max(1, pageHeight));
  const adviceSplitTranslateY = insets.top + adviceTopAvailable / 2 - pageHeight / 2;

  const adviceSplitAnimatedStyle = useAnimatedStyle(() => {
    const p = 1 - Math.min(1, Math.max(0, adviceSheetTranslateY.value / advicesHeight));
    return {
      transform: [
        { translateY: adviceSplitTranslateY * p },
        { scale: 1 + (adviceSplitScale - 1) * p },
      ],
    };
  });

  if (!post.video_url) {
    return (
      <View ref={rootRef} onLayout={measureRoot} style={styles.root} pointerEvents="box-none">
        <Reanimated.View style={[styles.backdrop, backdropAnimatedStyle]} pointerEvents="none" />
        <Reanimated.View style={[styles.clipBox, videoScrollStyles.centered, clipBoxAnimatedStyle]}>
          <TouchableOpacity
            style={[videoScrollStyles.backBtn, { top: insets.top + Spacing.sm }]}
            onPress={triggerButtonClose}
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={26} color="#fff" />
          </TouchableOpacity>
          <Ionicons name="videocam-off-outline" size={48} color="rgba(255,255,255,0.45)" />
          <Text style={videoScrollStyles.emptyTitle}>Video not found</Text>
        </Reanimated.View>
      </View>
    );
  }

  return (
    <View ref={rootRef} onLayout={measureRoot} style={styles.root} pointerEvents="box-none">
      <StatusBar style="light" hidden={cleanFullscreen} animated />
      <Reanimated.View style={[styles.backdrop, backdropAnimatedStyle]} pointerEvents="none" />

      <GestureDetector gesture={dismissDownPan}>
        <Reanimated.View style={[styles.clipBox, clipBoxAnimatedStyle]} collapsable={false}>
          <Reanimated.View
            style={[
              styles.fixedPage,
              { width: screenWidth, height: pageHeight },
              innerPageAnimatedStyle,
            ]}
            collapsable={false}
          >
            <Reanimated.View style={[{ flex: 1 }, adviceSplitAnimatedStyle]} collapsable={false}>
              <VideoScrollPage
                key={post.id}
                post={post}
                isActive
                shouldMountPlayer
                keepPlayingOnUnmount={keepPlayingOnClose}
                suppressPauseOnBlur={false}
                isFocused={isFocused}
                screenWidth={layout.screenWidth}
                videoWidth={videoWidth}
                pageHeight={pageHeight}
                topInset={insets.top}
                bottomInset={insets.bottom}
                isTablet={isTablet}
                isLargeTablet={isLargeTablet}
                onUserPress={onOpenUserProfile}
                onOpenComments={openAdvices}
                onOpenAiResponses={openAiResponses}
                onDismissFullView={finishCloseOnJS}
                onPostUpdated={updatePost}
                onDeleted={handleDeleted}
                onAuthorBlocked={handleAuthorBlocked}
                viewerUserId={user?.id}
                onProgressScrubLockChange={setProgressScrubLocked}
                onAiSectionTouchLockChange={setTextScrollLocked}
                onPositionChange={handlePositionChange}
                onCleanFullscreenChange={setCleanFullscreen}
                initialPositionMs={initialPositionMs}
                controlsOpacity={controlsOpacitySV}
                onVideoFrameChange={handleVideoFrameChange}
              />
            </Reanimated.View>
          </Reanimated.View>

          {!cleanFullscreen ? (
            <Reanimated.View
              style={[
                videoScrollStyles.backBtn,
                {
                  top: insets.top + Spacing.sm,
                  pointerEvents: progressScrubLocked ? 'none' : 'auto',
                },
                backBtnAnimatedStyle,
              ]}
            >
              <TouchableOpacity
                style={styles.backBtnHit}
                onPress={triggerButtonClose}
                delayPressIn={0}
                activeOpacity={0.75}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                disabled={progressScrubLocked}
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <Ionicons name="chevron-back" size={26} color="#fff" />
              </TouchableOpacity>
            </Reanimated.View>
          ) : null}

          <GestureDetector gesture={edgeSwipePan}>
            <View
              style={[
                styles.leftEdgeSwipeZone,
                {
                  top: insets.top + 68,
                  bottom: 180,
                },
              ]}
            />
          </GestureDetector>

          <SmartFeedAdvicesSheet
            visible={advicesVisible}
            onClose={closeAdvices}
            host="overlay"
            postId={post.id}
            adviceCount={liveCommentCount}
            aiAnswers={post.ai_answers}
            initialTab={advicesInitialTab}
            initialModel={advicesInitialModel}
            externalTranslateY={adviceSheetTranslateY}
            onUserPress={onOpenUserProfile}
          />
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
  },
  clipBox: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: '#000',
    borderCurve: 'continuous',
  },
  fixedPage: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'visible',
  },
  backBtnHit: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftEdgeSwipeZone: {
    position: 'absolute',
    left: 0,
    width: LEFT_EDGE_STRIP_WIDTH,
    zIndex: 12,
  },
});
