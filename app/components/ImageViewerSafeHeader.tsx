import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Platform,
  useWindowDimensions,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Gesture,
  GestureDetector,
  PanGestureHandler,
  PinchGestureHandler,
  TapGestureHandler,
  State,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { ReactionBar } from './ReactionBar';
import { AiModelLogo } from './AiModelLogo';
import { getImageViewerSplitSheet } from '../lib/imageViewerSplitRegistry';
import { useTheme } from '../contexts/ThemeContext';
import { fetchAiAnswerReactions } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { AiAnswer, ReactionCounts } from '../types/database';
import {
  AI_MODEL_ORDER,
  MODEL_BRAND,
  getModelAccent,
  type AiModelName,
  type ReactionType,
} from '../types/models';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

const MAX_SCALE = 4;
const DISMISS_PX = 100;
const DISMISS_VELOCITY = 500;
const SNAP_ZOOM = 1.1;
const OPACITY_DRAG_DIV = 0.4;
const OPACITY_FLOOR = 0.35;

const SPRING_CFG = { damping: 22, stiffness: 220, useNativeDriver: true as const };
const OPACITY_SPRING = { damping: 20, stiffness: 200, useNativeDriver: true as const };

/** Header for the custom full-screen image viewer. */
export function ImageViewerSafeHeader({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <TouchableOpacity
        onPress={onClose}
        hitSlop={{ top: 16, left: 16, bottom: 16, right: 16 }}
        style={styles.closeBtn}
        accessibilityRole="button"
        accessibilityLabel="Close image"
      >
        <Ionicons name="close" size={22} color="#FFF" />
      </TouchableOpacity>
    </View>
  );
}

export function makeImageViewerHeader(onClose: () => void) {
  return function ImageViewerHeader(_props: { imageIndex: number }) {
    return <ImageViewerSafeHeader onClose={onClose} />;
  };
}

type SplitSheetTab = 'advice' | 'ai_responses';

type ImageViewerSplitContextValue = {
  openAiSplitView: (opts: {
    postId: string;
    answers: AiAnswer[];
    model?: AiModelName;
    adviceCount?: number;
    tab?: SplitSheetTab;
    onUserPress?: (userId: string) => void;
  }) => void;
  isSplitOpen: boolean;
};

const ImageViewerSplitContext = createContext<ImageViewerSplitContextValue | null>(null);

interface ImageViewerReactionFooterProps {
  postId: string;
  counts: ReactionCounts;
  userReaction?: ReactionType | string | null;
  onReactionChange?: () => void;
  aiAnswers?: AiAnswer[];
  adviceCount?: number;
  onUserPress?: (userId: string) => void;
}

function sortAiAnswers(answers?: AiAnswer[]): AiAnswer[] {
  if (!answers || answers.length === 0) return [];
  return [...answers].sort(
    (a, b) => AI_MODEL_ORDER.indexOf(a.model_name) - AI_MODEL_ORDER.indexOf(b.model_name),
  );
}

/** AI model icons + Advice button (or reaction fallback) over the bottom of the fullscreen image viewer. */
export function ImageViewerReactionFooter({
  postId,
  counts,
  userReaction,
  onReactionChange,
  aiAnswers,
  adviceCount = 0,
  onUserPress,
}: ImageViewerReactionFooterProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const splitCtx = useContext(ImageViewerSplitContext);
  const sortedAnswers = useMemo(() => sortAiAnswers(aiAnswers), [aiAnswers]);
  const [aiReactionTotals, setAiReactionTotals] = useState<Record<string, number>>({});

  useEffect(() => {
    const ids = sortedAnswers.map((a) => a.id).filter(Boolean);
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
      .channel(`viewer-ai-reactions-${postId}-${Date.now()}`)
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
  }, [postId, sortedAnswers]);

  if (splitCtx?.isSplitOpen) {
    return null;
  }

  if (sortedAnswers.length === 0) {
    return (
      <View
        style={[
          footerStyles.root,
          { paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.md },
        ]}
      >
        <ReactionBar
          postId={postId}
          counts={counts}
          userReaction={userReaction}
          onReactionChange={onReactionChange}
          variant="overlay"
        />
      </View>
    );
  }

  return (
    <View
      style={[
        footerStyles.root,
        { paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.md },
      ]}
    >
      <View style={footerStyles.aiDock}>
        {sortedAnswers.map((ans) => {
          const accent = getModelAccent(ans.model_name, colors);
          const totalReacts = aiReactionTotals[ans.id] ?? 0;
          return (
            <TouchableOpacity
              key={ans.id || ans.model_name}
              style={[footerStyles.aiIconBtn, { borderColor: accent + '55' }]}
              onPress={() =>
                splitCtx?.openAiSplitView({
                  postId,
                  answers: sortedAnswers,
                  model: ans.model_name,
                  adviceCount,
                  tab: 'ai_responses',
                  onUserPress,
                })
              }
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`View ${MODEL_BRAND[ans.model_name]} AI response, ${totalReacts} reactions`}
            >
              <AiModelLogo model={ans.model_name} size={24} isDark={isDark} />
              <Text style={footerStyles.aiIconCount}>{totalReacts}</Text>
            </TouchableOpacity>
          );
        })}

        <View style={footerStyles.aiDockDivider} />

        <TouchableOpacity
          style={footerStyles.adviceDockBtn}
          onPress={() =>
            splitCtx?.openAiSplitView({
              postId,
              answers: sortedAnswers,
              model: sortedAnswers[0]?.model_name,
              adviceCount,
              tab: 'advice',
              onUserPress,
            })
          }
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Open advice (${adviceCount})`}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={18} color="#FFFFFF" />
          {adviceCount > 0 ? (
            <Text style={footerStyles.adviceDockCount}>{adviceCount}</Text>
          ) : null}
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function makeImageViewerReactionFooter(props: ImageViewerReactionFooterProps) {
  return function ImageViewerFooter(_p: { imageIndex: number }) {
    return <ImageViewerReactionFooter {...props} />;
  };
}

interface CachedImageViewerProps {
  visible: boolean;
  uri: string;
  onRequestClose: () => void;
  HeaderComponent?: React.ComponentType<{ imageIndex: number }>;
  FooterComponent?: React.ComponentType<{ imageIndex: number }>;
}

type CachedImageViewerInnerProps = CachedImageViewerProps & {
  width: number;
  height: number;
};

const AnimatedView = Animated.View;

/**
 * Full-screen image: expo-image + pinch (native Animated) + pan + swipe to dismiss.
 * Uses RN Animated (not Reanimated) to avoid iOS "HostFunction / runtime not ready" issues.
 */
function CachedImageViewerInner({
  visible,
  uri,
  onRequestClose,
  HeaderComponent,
  FooterComponent,
  width,
  height,
}: CachedImageViewerInnerProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const [activeAiAnswers, setActiveAiAnswers] = useState<AiAnswer[]>([]);
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [activeAdviceCount, setActiveAdviceCount] = useState(0);
  const [splitTab, setSplitTab] = useState<SplitSheetTab>('advice');
  const [splitModel, setSplitModel] = useState<AiModelName | null>(null);
  const [onSplitUserPress, setOnSplitUserPress] = useState<((userId: string) => void) | undefined>(
    undefined,
  );
  const aiSheetTranslateY = useSharedValue(0);
  const aiSheetScrollOffsetY = useSharedValue(0);
  const aiDragStartScrollY = useSharedValue(0);
  const aiDragAnchorY = useSharedValue(0);
  const aiIsDraggingSheet = useSharedValue(false);

  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const dismissY = useRef(new Animated.Value(0)).current;
  const rootOpacity = useRef(new Animated.Value(1)).current;

  const lastScaleRef = useRef(1);
  const pinchBaseRef = useRef(1);
  const panStartSaveTx = useRef(0);
  const panStartSaveTy = useRef(0);
  const savedTxRef = useRef(0);
  const savedTyRef = useRef(0);

  const panRef = useRef(null);
  const pinchRef = useRef(null);

  const resetTransforms = useCallback(() => {
    scale.setValue(1);
    translateX.setValue(0);
    translateY.setValue(0);
    dismissY.setValue(0);
    rootOpacity.setValue(1);
    lastScaleRef.current = 1;
    pinchBaseRef.current = 1;
    savedTxRef.current = 0;
    savedTyRef.current = 0;
  }, [dismissY, rootOpacity, scale, translateX, translateY]);

  useEffect(() => {
    if (!visible) {
      resetTransforms();
      setActiveAiAnswers([]);
      setActivePostId(null);
      setActiveAdviceCount(0);
      setSplitTab('advice');
      setSplitModel(null);
      aiSheetTranslateY.value = 0;
      aiSheetScrollOffsetY.value = 0;
      aiDragStartScrollY.value = 0;
      aiDragAnchorY.value = 0;
      aiIsDraggingSheet.value = false;
    }
  }, [
    aiDragAnchorY,
    aiDragStartScrollY,
    aiIsDraggingSheet,
    aiSheetScrollOffsetY,
    aiSheetTranslateY,
    resetTransforms,
    visible,
  ]);

  const isSplitOpen = activePostId !== null;

  const openAiSplitView = useCallback(
    ({
      postId,
      answers,
      model = null,
      adviceCount = 0,
      tab = 'ai_responses',
      onUserPress,
    }: {
      postId: string;
      answers: AiAnswer[];
      model?: AiModelName | null;
      adviceCount?: number;
      tab?: SplitSheetTab;
      onUserPress?: (userId: string) => void;
    }) => {
      resetTransforms();
      aiSheetTranslateY.value = 0;
      aiSheetScrollOffsetY.value = 0;
      aiDragStartScrollY.value = 0;
      aiDragAnchorY.value = 0;
      aiIsDraggingSheet.value = false;
      setActivePostId(postId);
      setActiveAiAnswers(answers);
      setActiveAdviceCount(adviceCount);
      setSplitTab(tab);
      setSplitModel(model ?? null);
      setOnSplitUserPress(() => onUserPress);
    },
    [
      aiDragAnchorY,
      aiDragStartScrollY,
      aiIsDraggingSheet,
      aiSheetScrollOffsetY,
      aiSheetTranslateY,
      resetTransforms,
    ],
  );

  const isClosingSplitRef = useRef(false);

  const cancelCloseSplitFlag = useCallback(() => {
    isClosingSplitRef.current = false;
  }, []);

  const finalizeCloseAiSplitView = useCallback(() => {
    isClosingSplitRef.current = false;
    aiSheetScrollOffsetY.value = 0;
    aiIsDraggingSheet.value = false;
    setActivePostId(null);
    setSplitTab('advice');
  }, [aiIsDraggingSheet, aiSheetScrollOffsetY]);

  const topImageHeight = Math.max(180, Math.round(height * 0.3));
  const aiSheetHeight = Math.max(240, height - topImageHeight);

  const animateCloseAiSplitView = useCallback(() => {
    if (isClosingSplitRef.current) return;
    isClosingSplitRef.current = true;
    aiSheetTranslateY.value = withTiming(aiSheetHeight, { duration: 170 }, (finished) => {
      if (finished) {
        runOnJS(finalizeCloseAiSplitView)();
      } else {
        runOnJS(cancelCloseSplitFlag)();
      }
    });
  }, [aiSheetHeight, aiSheetTranslateY, cancelCloseSplitFlag, finalizeCloseAiSplitView]);

  const topAvailableHeight = Math.max(120, topImageHeight - insets.top - Spacing.xs);
  const splitTargetScale = Math.min(1, topAvailableHeight / Math.max(1, height));
  const splitTargetTranslateY = insets.top + topAvailableHeight / 2 - height / 2;

  const topStageSplitStyle = useAnimatedStyle(() => {
    const progress = 1 - Math.min(1, Math.max(0, aiSheetTranslateY.value / aiSheetHeight));
    return {
      transform: [
        { translateY: splitTargetTranslateY * progress },
        { scale: 1 + (splitTargetScale - 1) * progress },
      ],
    };
  });

  const makeAiHeaderPanGesture = useCallback(
    () =>
      Gesture.Pan()
        .activeOffsetY(6)
        .onUpdate((e) => {
          aiSheetTranslateY.value = Math.max(0, e.translationY);
        })
        .onEnd((e) => {
          const threshold = Math.min(95, aiSheetHeight * 0.2);
          const shouldClose =
            e.translationY > threshold || (e.translationY > 28 && e.velocityY > 450);
          if (shouldClose) {
            aiSheetTranslateY.value = withTiming(aiSheetHeight, { duration: 170 }, (finished) => {
              if (finished) runOnJS(finalizeCloseAiSplitView)();
            });
          } else {
            aiSheetTranslateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        })
        .onFinalize((_e, success) => {
          if (!success) {
            aiSheetTranslateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        }),
    [aiSheetHeight, aiSheetTranslateY, finalizeCloseAiSplitView],
  );

  const aiHandlePanGesture = useMemo(() => makeAiHeaderPanGesture(), [makeAiHeaderPanGesture]);
  const aiTabHeaderPanGesture = useMemo(() => makeAiHeaderPanGesture(), [makeAiHeaderPanGesture]);

  const aiScrollDismissPanGesture = useMemo(
    () =>
      Gesture.Pan()
        .shouldCancelWhenOutside(false)
        .onBegin(() => {
          aiDragStartScrollY.value = aiSheetScrollOffsetY.value;
          aiDragAnchorY.value = 0;
          aiIsDraggingSheet.value = false;
        })
        .onUpdate((e) => {
          const pullingDown =
            e.translationY > 4 && Math.abs(e.translationY) > Math.abs(e.translationX);

          if (!aiIsDraggingSheet.value) {
            if (aiSheetScrollOffsetY.value <= 2 && pullingDown) {
              aiIsDraggingSheet.value = true;
              aiDragAnchorY.value = e.translationY;
            }
            return;
          }

          if (aiSheetScrollOffsetY.value > 2 && aiSheetTranslateY.value <= 0) {
            aiIsDraggingSheet.value = false;
            return;
          }

          const pull = Math.max(0, e.translationY - aiDragAnchorY.value);
          aiSheetTranslateY.value = pull;
        })
        .onEnd((e) => {
          if (!aiIsDraggingSheet.value) return;
          aiIsDraggingSheet.value = false;
          const pull = Math.max(0, e.translationY - aiDragAnchorY.value);
          const threshold = Math.min(95, aiSheetHeight * 0.2);
          const startedAtTop = aiDragStartScrollY.value <= 2;
          const shouldClose =
            pull > threshold || (startedAtTop && pull > 28 && e.velocityY > 450);
          if (shouldClose) {
            aiSheetTranslateY.value = withTiming(aiSheetHeight, { duration: 170 }, (finished) => {
              if (finished) runOnJS(finalizeCloseAiSplitView)();
            });
          } else {
            aiSheetTranslateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        })
        .onFinalize((_e, success) => {
          if (!success && aiIsDraggingSheet.value) {
            aiIsDraggingSheet.value = false;
            aiSheetTranslateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        }),
    [
      aiDragAnchorY,
      aiDragStartScrollY,
      aiIsDraggingSheet,
      aiSheetHeight,
      aiSheetScrollOffsetY,
      aiSheetTranslateY,
      finalizeCloseAiSplitView,
    ],
  );

  const aiSheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: aiSheetTranslateY.value }],
  }));

  const splitContextValue = useMemo<ImageViewerSplitContextValue>(
    () => ({ openAiSplitView, isSplitOpen }),
    [isSplitOpen, openAiSplitView],
  );

  const onPinchEvent = (e: { nativeEvent: { scale: number } }) => {
    if (e.nativeEvent.scale == null) return;
    const next = pinchBaseRef.current * e.nativeEvent.scale;
    const cl = Math.min(MAX_SCALE, Math.max(1, next));
    scale.setValue(cl);
    lastScaleRef.current = cl;
  };

  const onPinchStateChange = (e: { nativeEvent: { state: number; oldState: number } }) => {
    if (e.nativeEvent.state === State.BEGAN) {
      pinchBaseRef.current = lastScaleRef.current;
    }
    if (e.nativeEvent.state === State.END || e.nativeEvent.state === State.CANCELLED) {
      if (lastScaleRef.current < SNAP_ZOOM) {
        lastScaleRef.current = 1;
        savedTxRef.current = 0;
        savedTyRef.current = 0;
        Animated.parallel([
          Animated.spring(scale, { toValue: 1, ...SPRING_CFG }),
          Animated.spring(translateX, { toValue: 0, ...SPRING_CFG }),
          Animated.spring(translateY, { toValue: 0, ...SPRING_CFG }),
        ]).start();
      }
    }
  };

  const onPanStateChange = (e: {
    nativeEvent: {
      state: number;
      oldState: number;
      translationX: number;
      translationY: number;
      velocityX: number;
      velocityY: number;
    };
  }) => {
    const s = e.nativeEvent;
    if (s.state === State.BEGAN) {
      panStartSaveTx.current = savedTxRef.current;
      panStartSaveTy.current = savedTyRef.current;
      if (lastScaleRef.current <= 1.02) {
        dismissY.setValue(0);
        rootOpacity.setValue(1);
      }
    }
    if (s.state === State.END || s.state === State.CANCELLED) {
      if (lastScaleRef.current > 1.02) {
        savedTxRef.current = panStartSaveTx.current + s.translationX;
        savedTyRef.current = panStartSaveTy.current + s.translationY;
        translateX.setValue(savedTxRef.current);
        translateY.setValue(savedTyRef.current);
        return;
      }
      if (
        Math.abs(s.translationY) > DISMISS_PX
        || Math.abs(s.velocityY) > DISMISS_VELOCITY
      ) {
        onRequestClose();
        return;
      }
      Animated.parallel([
        Animated.spring(dismissY, { toValue: 0, ...SPRING_CFG }),
        Animated.spring(rootOpacity, { toValue: 1, ...OPACITY_SPRING }),
      ]).start();
    }
  };

  const onPanEvent = (e: {
    nativeEvent: { state: number; translationX: number; translationY: number };
  }) => {
    if (e.nativeEvent.state !== State.ACTIVE) return;
    if (lastScaleRef.current > 1.02) {
      translateX.setValue(panStartSaveTx.current + e.nativeEvent.translationX);
      translateY.setValue(panStartSaveTy.current + e.nativeEvent.translationY);
    } else {
      const y = e.nativeEvent.translationY;
      dismissY.setValue(y);
      const t = width > 0 ? Math.abs(y) / (width * OPACITY_DRAG_DIV) : 0;
      const o = Math.max(OPACITY_FLOOR, 1 - t);
      rootOpacity.setValue(o);
    }
  };

  const imageTransform = {
    transform: [
      { translateX },
      { translateY: Animated.add(translateY, dismissY) },
      { scale },
    ],
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={isSplitOpen ? animateCloseAiSplitView : onRequestClose}
    >
      {visible && Platform.OS === 'android' ? (
        <StatusBar backgroundColor="transparent" barStyle="light-content" translucent />
      ) : null}
      <ImageViewerSplitContext.Provider value={splitContextValue}>
        <GestureHandlerRootView style={viewerStyles.root}>
          <TapGestureHandler
            enabled={isSplitOpen}
            onHandlerStateChange={(e) => {
              if (e.nativeEvent.state === State.END && isSplitOpen) {
                animateCloseAiSplitView();
              }
            }}
          >
            <Reanimated.View
              style={[
                viewerStyles.backdrop,
                { width: '100%', flex: 1 },
                isSplitOpen ? topStageSplitStyle : undefined,
              ]}
            >
              <AnimatedView style={{ flex: 1, opacity: rootOpacity }}>
                <PinchGestureHandler
                  ref={pinchRef}
                  onGestureEvent={onPinchEvent}
                  onHandlerStateChange={onPinchStateChange}
                  simultaneousHandlers={panRef}
                >
                  <AnimatedView style={{ flex: 1 }}>
                    <PanGestureHandler
                      ref={panRef}
                      onGestureEvent={onPanEvent}
                      onHandlerStateChange={onPanStateChange}
                      simultaneousHandlers={pinchRef}
                      maxPointers={1}
                    >
                      <AnimatedView
                        style={[
                          viewerStyles.imageStage,
                          { width: '100%', height: '100%' },
                          imageTransform,
                        ]}
                      >
                        <Image
                          source={{ uri }}
                          style={StyleSheet.absoluteFill}
                          contentFit="contain"
                          contentPosition="center"
                          cachePolicy="memory-disk"
                          transition={0}
                          accessibilityIgnoresInvertColors
                        />
                      </AnimatedView>
                    </PanGestureHandler>
                  </AnimatedView>
                </PinchGestureHandler>
              </AnimatedView>
            </Reanimated.View>
          </TapGestureHandler>

          {isSplitOpen && activePostId ? (
            <Reanimated.View
              style={[
                footerStyles.aiSheet,
                {
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: aiSheetHeight,
                  backgroundColor: isDark ? '#141320' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight,
                },
                aiSheetAnimatedStyle,
              ]}
            >
              <GestureDetector gesture={aiHandlePanGesture}>
                <View style={footerStyles.aiSheetHandleRow}>
                  <View
                    style={[
                      footerStyles.aiSheetHandle,
                      { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : colors.border },
                    ]}
                  />
                </View>
              </GestureDetector>

              <View style={{ flex: 1, minHeight: 0 }}>
                {(() => {
                  const SplitSheet = getImageViewerSplitSheet();
                  if (!SplitSheet) return null;
                  return (
                    <SplitSheet
                      postId={activePostId}
                      adviceCount={activeAdviceCount}
                      aiAnswers={activeAiAnswers}
                      initialTab={splitTab}
                      initialModel={splitModel}
                      presentation="sheet"
                      sheetHost="overlay"
                      sheetScrollOffsetY={aiSheetScrollOffsetY}
                      sheetHeaderPanGesture={aiTabHeaderPanGesture}
                      sheetScrollDismissGesture={aiScrollDismissPanGesture}
                      onClose={animateCloseAiSplitView}
                      onUserPress={
                        onSplitUserPress
                          ? (uid) => {
                            onRequestClose();
                            onSplitUserPress(uid);
                          }
                          : undefined
                      }
                    />
                  );
                })()}
              </View>
            </Reanimated.View>
          ) : null}

          {HeaderComponent ? (
            <View style={viewerStyles.header} pointerEvents="box-none">
              <HeaderComponent imageIndex={0} />
            </View>
          ) : null}
          {FooterComponent ? (
            <View style={viewerStyles.footer} pointerEvents="box-none">
              <FooterComponent imageIndex={0} />
            </View>
          ) : null}
        </GestureHandlerRootView>
      </ImageViewerSplitContext.Provider>
    </Modal>
  );
}

export function CachedImageViewer(props: CachedImageViewerProps) {
  const { width, height } = useWindowDimensions();
  return <CachedImageViewerInner {...props} width={width} height={height} />;
}

const styles = StyleSheet.create({
  root: { alignItems: 'flex-end' },
  closeBtn: {
    marginRight: 8,
    marginTop: 8,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#00000077',
  },
});

const footerStyles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  aiDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm + 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(14, 13, 24, 0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  aiIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 2,
    paddingLeft: 3,
    paddingRight: 7,
  },
  aiIconCount: {
    color: '#FFFFFF',
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  aiDockDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  adviceDockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  adviceDockCount: {
    color: '#FFFFFF',
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  aiSheetTopTabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
  },
  aiSectionTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  aiSectionTabText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  aiModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  aiModalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  aiSheet: {
    borderTopLeftRadius: BorderRadius.xl + 4,
    borderTopRightRadius: BorderRadius.xl + 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  aiSheetHandleRow: {
    alignItems: 'center',
    paddingTop: Spacing.sm + 2,
    paddingBottom: Spacing.xs,
  },
  aiSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  aiSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: Spacing.md,
    paddingBottom: Spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  aiTabsContent: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.xs + 2,
    alignItems: 'center',
  },
  aiTabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 11,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  aiTabLabel: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  aiResponseTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  aiResponseModelName: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  aiCopyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiSheetScroll: {
    flexGrow: 0,
  },
  aiSheetScrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
  },
});

const viewerStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  backdrop: {
    backgroundColor: '#000',
  },
  imageStage: {
    backgroundColor: 'transparent',
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});
