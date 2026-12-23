import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Platform,
  useWindowDimensions,
  BackHandler,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Reanimated, {
  Easing as ReanimatedEasing,
  interpolate,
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
import {
  getSmartFeedHeroAspect,
  getSmartFeedHeroRect,
  setSmartFeedHeroAspect,
} from '../contexts/SmartFeedVideoActiveContext';
import { useTheme } from '../contexts/ThemeContext';
import { fetchAiAnswerReactions } from '../lib/api';
import { triggerLightHaptic } from '../lib/haptics';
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
const DISMISS_VELOCITY = 500;
const SNAP_ZOOM = 1.1;
const OPEN_DURATION_MS = 195;
const CLOSE_DURATION_MS = 185;

/** Header for the custom full-screen image viewer. */
export function ImageViewerSafeHeader({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const splitCtx = useContext(ImageViewerSplitContext);
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <TouchableOpacity
        onPress={() => (splitCtx?.requestAnimatedClose ? splitCtx.requestAnimatedClose() : onClose())}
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

type ImageViewerFooterMeta = {
  postId: string;
  answers: AiAnswer[];
  adviceCount: number;
  onUserPress?: (userId: string) => void;
};

type ImageViewerSplitContextValue = {
  openAiSplitView: (opts: {
    postId: string;
    answers: AiAnswer[];
    model?: AiModelName;
    adviceCount?: number;
    tab?: SplitSheetTab;
    onUserPress?: (userId: string) => void;
  }) => void;
  registerFooterMeta: (meta: ImageViewerFooterMeta | null) => void;
  requestAnimatedClose?: () => void;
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
    splitCtx?.registerFooterMeta({
      postId,
      answers: sortedAnswers,
      adviceCount,
      onUserPress,
    });
    return () => {
      splitCtx?.registerFooterMeta(null);
    };
  }, [adviceCount, onUserPress, postId, sortedAnswers, splitCtx]);

  useEffect(() => {
    const ids = sortedAnswers.map((a) => a.id).filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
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
    // Defer network & WebSocket setup until after the 220ms open animation finishes so frame 0 is 120fps.
    const deferTimer = setTimeout(() => {
      if (cancelled) return;
      refresh();
      channel = supabase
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
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(deferTimer);
      if (channel) {
        supabase.removeChannel(channel);
      }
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
              onPress={() => {
                triggerLightHaptic();
                splitCtx?.openAiSplitView({
                  postId,
                  answers: sortedAnswers,
                  model: ans.model_name,
                  adviceCount,
                  tab: 'ai_responses',
                  onUserPress,
                });
              }}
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
          onPress={() => {
            triggerLightHaptic();
            splitCtx?.openAiSplitView({
              postId,
              answers: sortedAnswers,
              model: sortedAnswers[0]?.model_name,
              adviceCount,
              tab: 'advice',
              onUserPress,
            });
          }}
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

type ImageViewerOverlayHostContextValue = {
  setOverlayNode: (key: string, node: React.ReactNode | null) => void;
};

const ImageViewerOverlayHostContext =
  createContext<ImageViewerOverlayHostContextValue | null>(null);

type OverlayStore = {
  setNode: (key: string, node: React.ReactNode | null) => void;
  subscribe: (listener: () => void) => () => void;
  getEntries: () => Array<[string, React.ReactNode]>;
};

function createOverlayStore(): OverlayStore {
  const map = new Map<string, React.ReactNode>();
  const listeners = new Set<() => void>();
  let snapshot: Array<[string, React.ReactNode]> = [];
  return {
    setNode(key, node) {
      if (node == null) {
        if (!map.has(key)) return;
        map.delete(key);
      } else {
        map.set(key, node);
      }
      snapshot = Array.from(map.entries());
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getEntries() {
      return snapshot;
    },
  };
}

function ImageViewerOverlayMount({ store }: { store: OverlayStore }) {
  const [entries, setEntries] = useState<Array<[string, React.ReactNode]>>(() =>
    store.getEntries(),
  );
  useLayoutEffect(() => {
    setEntries(store.getEntries());
    return store.subscribe(() => {
      setEntries(store.getEntries());
    });
  }, [store]);

  if (entries.length === 0) return null;
  return (
    <View style={viewerStyles.overlayHostRoot} pointerEvents="box-none">
      {entries.map(([k, node]) => (
        <React.Fragment key={k}>{node}</React.Fragment>
      ))}
    </View>
  );
}

/**
 * Renders `CachedImageViewer` as an in-tree full-screen overlay (no `<Modal>`),
 * isolated in a leaf mount so opening/closing never re-renders `{children}`.
 */
export function ImageViewerOverlayProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<OverlayStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createOverlayStore();
  }
  const store = storeRef.current;
  const ctxValue = useMemo(
    () => ({ setOverlayNode: store.setNode }),
    [store],
  );

  return (
    <ImageViewerOverlayHostContext.Provider value={ctxValue}>
      {children}
      <ImageViewerOverlayMount store={store} />
    </ImageViewerOverlayHostContext.Provider>
  );
}

interface CachedImageViewerProps {
  visible: boolean;
  uri: string;
  postId?: string;
  initialAspectRatio?: number;
  onViewerShown?: () => void;
  onBeforeClose?: () => void;
  onRequestClose: () => void;
  HeaderComponent?: React.ComponentType<{ imageIndex: number }>;
  FooterComponent?: React.ComponentType<{ imageIndex: number }>;
}

type CachedImageViewerInnerProps = CachedImageViewerProps & {
  width: number;
  height: number;
  inlineOverlay?: boolean;
};

/**
 * Full-screen image: fixed-size `expo-image` inside a GPU-transformed clip box + Reanimated gestures.
 * Never mutates `<Image>` width/height during open, drag, or close -> 0 layout/downscale glitches.
 */
function CachedImageViewerInner({
  visible,
  uri,
  postId,
  initialAspectRatio,
  onViewerShown,
  onBeforeClose,
  onRequestClose,
  HeaderComponent,
  FooterComponent,
  width,
  height,
  inlineOverlay = false,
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

  const zoomScaleSV = useSharedValue(1);
  const pinchBaseSV = useSharedValue(1);
  const pinchFocalXSV = useSharedValue(0);
  const pinchFocalYSV = useSharedValue(0);
  const pinchStartTxSV = useSharedValue(0);
  const pinchStartTySV = useSharedValue(0);
  const isPinchingSV = useSharedValue(false);
  const zoomTxSV = useSharedValue(0);
  const zoomTySV = useSharedValue(0);
  const panBaseTxSV = useSharedValue(0);
  const panBaseTySV = useSharedValue(0);
  const panAnchorXSV = useSharedValue(0);
  const panAnchorYSV = useSharedValue(0);
  const panNeedsReanchorSV = useSharedValue(false);
  const hasFooterMetaSV = useSharedValue(false);
  const isSplitOpenSV = useSharedValue(false);

  const footerMetaRef = useRef<ImageViewerFooterMeta | null>(null);
  const registerFooterMeta = useCallback(
    (meta: ImageViewerFooterMeta | null) => {
      footerMetaRef.current = meta;
      hasFooterMetaSV.value = meta !== null;
    },
    [hasFooterMetaSV],
  );

  const resetTransforms = useCallback(() => {
    zoomScaleSV.value = 1;
    pinchBaseSV.value = 1;
    pinchFocalXSV.value = 0;
    pinchFocalYSV.value = 0;
    pinchStartTxSV.value = 0;
    pinchStartTySV.value = 0;
    isPinchingSV.value = false;
    zoomTxSV.value = 0;
    zoomTySV.value = 0;
    panBaseTxSV.value = 0;
    panBaseTySV.value = 0;
    panAnchorXSV.value = 0;
    panAnchorYSV.value = 0;
    panNeedsReanchorSV.value = false;
  }, [
    isPinchingSV,
    panAnchorXSV,
    panAnchorYSV,
    panBaseTxSV,
    panBaseTySV,
    panNeedsReanchorSV,
    pinchBaseSV,
    pinchFocalXSV,
    pinchFocalYSV,
    pinchStartTxSV,
    pinchStartTySV,
    zoomScaleSV,
    zoomTxSV,
    zoomTySV,
  ]);

  // Compute exact Frame-0 hero rect & natural aspect synchronously before initializing shared values.
  const initialMeasured = postId ? getSmartFeedHeroRect(postId) : null;
  const initialHasCardRect = Boolean(initialMeasured);
  const fallbackW = Math.round(width * 0.88);
  const fallbackH = Math.round(height * 0.76);
  const initialRect = initialMeasured ?? {
    x: Math.round((width - fallbackW) / 2),
    y: Math.round(height * 0.12),
    width: fallbackW,
    height: fallbackH,
    borderRadius: 28,
  };
  const cachedOrPropAspect =
    (initialAspectRatio && Number.isFinite(initialAspectRatio) && initialAspectRatio > 0
      ? initialAspectRatio
      : undefined) ?? getSmartFeedHeroAspect(uri);

  const [resolvedAspect, setResolvedAspect] = useState<number>(() =>
    cachedOrPropAspect && cachedOrPropAspect > 0.05
      ? cachedOrPropAspect
      : initialRect.height > 0
        ? initialRect.width / initialRect.height
        : 1,
  );

  // Fixed full-screen fitted image dimensions (never mutated during animations -> 0 `<Image>` resizes).
  const fittedFull = useMemo(() => {
    const aspect = resolvedAspect > 0.05 ? resolvedAspect : 1;
    let fullW = width;
    let fullH = width / aspect;
    if (fullH > height) {
      fullH = height;
      fullW = height * aspect;
    }
    return {
      width: Math.max(1, Math.round(fullW)),
      height: Math.max(1, Math.round(fullH)),
      left: Math.round((width - fullW) / 2),
      top: Math.round((height - fullH) / 2),
    };
  }, [height, resolvedAspect, width]);

  const initialCardInnerScale = Math.max(
    initialRect.width / Math.max(1, fittedFull.width),
    initialRect.height / Math.max(1, fittedFull.height),
  );

  const modalRootRef = useRef<React.ComponentRef<typeof View>>(null);
  const rootOffsetXSV = useSharedValue(0);
  const rootOffsetYSV = useSharedValue(0);
  const cardXSV = useSharedValue(initialRect.x);
  const cardYSV = useSharedValue(initialRect.y);
  const cardWSV = useSharedValue(initialRect.width);
  const cardHSV = useSharedValue(initialRect.height);
  const cardRSV = useSharedValue(initialRect.borderRadius);
  const cardInnerScaleSV = useSharedValue(initialCardInnerScale);
  const hasCardRectSV = useSharedValue(initialHasCardRect);
  const fullWSV = useSharedValue(fittedFull.width);
  const fullHSV = useSharedValue(fittedFull.height);
  const fullLeftSV = useSharedValue(fittedFull.left);
  const fullTopSV = useSharedValue(fittedFull.top);

  const morph = useSharedValue(initialHasCardRect ? 0 : 0.88);
  const dragXSV = useSharedValue(0);
  const dragYSV = useSharedValue(0);
  const isClosingSV = useSharedValue(false);
  const closeProgressSV = useSharedValue(0);
  const startLeftSV = useSharedValue(0);
  const startTopSV = useSharedValue(0);
  const startWSV = useSharedValue(width);
  const startHSV = useSharedValue(height);
  const startRSV = useSharedValue(0);
  const startInnerScaleSV = useSharedValue(1);
  const startBackdropSV = useSharedValue(1);

  const closingJsRef = useRef(false);
  const enterStartedRef = useRef(false);
  const enterFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBeforeCloseRef = useRef(onBeforeClose);
  onBeforeCloseRef.current = onBeforeClose;
  const onRequestCloseRef = useRef(onRequestClose);
  onRequestCloseRef.current = onRequestClose;
  const onViewerShownRef = useRef(onViewerShown);
  onViewerShownRef.current = onViewerShown;
  const initialAspectRef = useRef(cachedOrPropAspect);
  initialAspectRef.current = cachedOrPropAspect;

  useLayoutEffect(() => {
    fullWSV.value = fittedFull.width;
    fullHSV.value = fittedFull.height;
    fullLeftSV.value = fittedFull.left;
    fullTopSV.value = fittedFull.top;
    cardInnerScaleSV.value = Math.max(
      cardWSV.value / Math.max(1, fittedFull.width),
      cardHSV.value / Math.max(1, fittedFull.height),
    );
  }, [
    cardHSV,
    cardInnerScaleSV,
    cardWSV,
    fittedFull.height,
    fittedFull.left,
    fittedFull.top,
    fittedFull.width,
    fullHSV,
    fullLeftSV,
    fullTopSV,
    fullWSV,
  ]);

  const clearEnterFallbackTimer = useCallback(() => {
    if (enterFallbackTimerRef.current) {
      clearTimeout(enterFallbackTimerRef.current);
      enterFallbackTimerRef.current = null;
    }
  }, []);

  const beginEnterTransition = useCallback(() => {
    if (enterStartedRef.current || closingJsRef.current) return;
    enterStartedRef.current = true;
    clearEnterFallbackTimer();
    onViewerShownRef.current?.();
    morph.value = withTiming(1, {
      duration: OPEN_DURATION_MS,
      easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
    });
  }, [clearEnterFallbackTimer, morph]);

  useEffect(() => () => clearEnterFallbackTimer(), [clearEnterFallbackTimer]);

  const measureModalRoot = useCallback(() => {
    modalRootRef.current?.measureInWindow((rx, ry) => {
      if (Number.isFinite(rx) && Number.isFinite(ry)) {
        if (Math.abs(rootOffsetXSV.value - rx) > 0.5) rootOffsetXSV.value = rx;
        if (Math.abs(rootOffsetYSV.value - ry) > 0.5) rootOffsetYSV.value = ry;
      }
    });
  }, [rootOffsetXSV, rootOffsetYSV]);

  const handleFullImageLoad = useCallback(
    (ev: { source?: { width?: number; height?: number } }) => {
      const w = ev.source?.width;
      const h = ev.source?.height;
      if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
        const next = w / h;
        setSmartFeedHeroAspect(uri, next);
        const known = initialAspectRef.current;
        if (known && Number.isFinite(known) && known > 0 && Math.abs(known - next) < 0.02) {
          return;
        }
        const apply = () => {
          if (closingJsRef.current) return;
          setResolvedAspect((prev) => (Math.abs(prev - next) < 0.001 ? prev : next));
        };
        if (morph.value >= 0.999) apply();
        else setTimeout(apply, OPEN_DURATION_MS + 30);
      }
    },
    [morph, uri],
  );

  const finishCloseOnJS = useCallback(() => {
    clearEnterFallbackTimer();
    onBeforeCloseRef.current?.();
    requestAnimationFrame(() => {
      closingJsRef.current = false;
      onRequestCloseRef.current();
    });
  }, [clearEnterFallbackTimer]);

  const markClosingOnJS = useCallback(() => {
    closingJsRef.current = true;
    clearEnterFallbackTimer();
  }, [clearEnterFallbackTimer]);

  const startCloseToCardWorklet = useCallback(() => {
    'worklet';
    if (isClosingSV.value) return;
    isClosingSV.value = true;
    runOnJS(markClosingOnJS)();

    if (zoomScaleSV.value !== 1 || zoomTxSV.value !== 0 || zoomTySV.value !== 0) {
      const closeZoomCfg = {
        duration: CLOSE_DURATION_MS,
        easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
      };
      zoomScaleSV.value = withTiming(1, closeZoomCfg);
      zoomTxSV.value = withTiming(0, closeZoomCfg);
      zoomTySV.value = withTiming(0, closeZoomCfg);
    }

    const cX = cardXSV.value - rootOffsetXSV.value;
    const cY = cardYSV.value - rootOffsetYSV.value;
    const m = morph.value;
    const bLeft = cX + (fullLeftSV.value - cX) * m;
    const bTop = cY + (fullTopSV.value - cY) * m;
    const bW = cardWSV.value + (fullWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (fullHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    const dx = dragXSV.value;
    const dy = dragYSV.value;
    const dist = Math.hypot(dx, dy);
    const dragRatio = Math.min(1, dist / 320);
    const shrink = 1 - dragRatio * 0.22;
    const curW = bW * shrink;
    const curH = bH * shrink;

    startLeftSV.value = bLeft + (bW - curW) / 2 + dx;
    startTopSV.value = bTop + (bH - curH) / 2 + dy;
    startWSV.value = curW;
    startHSV.value = curH;
    startRSV.value = Math.max(bR, dragRatio * cardRSV.value);
    startInnerScaleSV.value = bScale * shrink;
    startBackdropSV.value = m * Math.max(0, 1 - dragRatio * 0.82);

    closeProgressSV.value = 0;
    closeProgressSV.value = withTiming(
      1,
      {
        duration: CLOSE_DURATION_MS,
        easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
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
    closeProgressSV,
    dragXSV,
    dragYSV,
    finishCloseOnJS,
    fullHSV,
    fullLeftSV,
    fullTopSV,
    fullWSV,
    isClosingSV,
    markClosingOnJS,
    morph,
    rootOffsetXSV,
    rootOffsetYSV,
    startBackdropSV,
    startHSV,
    startInnerScaleSV,
    startLeftSV,
    startRSV,
    startTopSV,
    startWSV,
    zoomScaleSV,
    zoomTxSV,
    zoomTySV,
  ]);

  const triggerSmoothClose = useCallback(() => {
    if (closingJsRef.current || isClosingSV.value) return;
    closingJsRef.current = true;
    clearEnterFallbackTimer();
    isClosingSV.value = true;
    if (zoomScaleSV.value !== 1 || zoomTxSV.value !== 0 || zoomTySV.value !== 0) {
      const closeZoomCfg = {
        duration: CLOSE_DURATION_MS,
        easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
      };
      zoomScaleSV.value = withTiming(1, closeZoomCfg);
      zoomTxSV.value = withTiming(0, closeZoomCfg);
      zoomTySV.value = withTiming(0, closeZoomCfg);
    }

    const cX = cardXSV.value - rootOffsetXSV.value;
    const cY = cardYSV.value - rootOffsetYSV.value;
    const m = morph.value;
    const bLeft = cX + (fullLeftSV.value - cX) * m;
    const bTop = cY + (fullTopSV.value - cY) * m;
    const bW = cardWSV.value + (fullWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (fullHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    const dx = dragXSV.value;
    const dy = dragYSV.value;
    const dist = Math.hypot(dx, dy);
    const dragRatio = Math.min(1, dist / 320);
    const shrink = 1 - dragRatio * 0.22;
    const curW = bW * shrink;
    const curH = bH * shrink;

    startLeftSV.value = bLeft + (bW - curW) / 2 + dx;
    startTopSV.value = bTop + (bH - curH) / 2 + dy;
    startWSV.value = curW;
    startHSV.value = curH;
    startRSV.value = Math.max(bR, dragRatio * cardRSV.value);
    startInnerScaleSV.value = bScale * shrink;
    startBackdropSV.value = m * Math.max(0, 1 - dragRatio * 0.82);

    closeProgressSV.value = 0;
    closeProgressSV.value = withTiming(
      1,
      { duration: CLOSE_DURATION_MS, easing: ReanimatedEasing.out(ReanimatedEasing.cubic) },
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
    clearEnterFallbackTimer,
    closeProgressSV,
    dragXSV,
    dragYSV,
    finishCloseOnJS,
    fullHSV,
    fullLeftSV,
    fullTopSV,
    fullWSV,
    isClosingSV,
    morph,
    rootOffsetXSV,
    rootOffsetYSV,
    startBackdropSV,
    startHSV,
    startInnerScaleSV,
    startLeftSV,
    startRSV,
    startTopSV,
    startWSV,
    zoomScaleSV,
    zoomTxSV,
    zoomTySV,
  ]);

  const clipBoxAnimatedStyle = useAnimatedStyle(() => {
    const cX = cardXSV.value - rootOffsetXSV.value;
    const cY = cardYSV.value - rootOffsetYSV.value;

    if (isClosingSV.value) {
      const p = closeProgressSV.value;
      return {
        left: startLeftSV.value + (cX - startLeftSV.value) * p,
        top: startTopSV.value + (cY - startTopSV.value) * p,
        width: startWSV.value + (cardWSV.value - startWSV.value) * p,
        height: startHSV.value + (cardHSV.value - startHSV.value) * p,
        borderRadius: startRSV.value + (cardRSV.value - startRSV.value) * p,
        opacity: hasCardRectSV.value ? 1 : 1 - p,
      };
    }

    const m = morph.value;
    const bLeft = cX + (fullLeftSV.value - cX) * m;
    const bTop = cY + (fullTopSV.value - cY) * m;
    const bW = cardWSV.value + (fullWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (fullHSV.value - cardHSV.value) * m;
    const bR = cardRSV.value * (1 - m);

    const dx = dragXSV.value;
    const dy = dragYSV.value;
    const dist = Math.hypot(dx, dy);
    const dragRatio = Math.min(1, dist / 320);
    const shrink = 1 - dragRatio * 0.22;
    const w = bW * shrink;
    const h = bH * shrink;

    return {
      left: bLeft + (bW - w) / 2 + dx,
      top: bTop + (bH - h) / 2 + dy,
      width: w,
      height: h,
      borderRadius: Math.max(bR, dragRatio * cardRSV.value),
      opacity: hasCardRectSV.value ? 1 : interpolate(m, [0.88, 1], [0, 1]),
    };
  });

  const innerImageAnimatedStyle = useAnimatedStyle(() => {
    if (isClosingSV.value) {
      const p = closeProgressSV.value;
      const w = startWSV.value + (cardWSV.value - startWSV.value) * p;
      const h = startHSV.value + (cardHSV.value - startHSV.value) * p;
      const s = startInnerScaleSV.value + (cardInnerScaleSV.value - startInnerScaleSV.value) * p;
      return {
        transform: [
          { translateX: (w - fullWSV.value) / 2 },
          { translateY: (h - fullHSV.value) / 2 },
          { scale: s },
        ],
      };
    }

    const m = morph.value;
    const bW = cardWSV.value + (fullWSV.value - cardWSV.value) * m;
    const bH = cardHSV.value + (fullHSV.value - cardHSV.value) * m;
    const bScale = cardInnerScaleSV.value + (1 - cardInnerScaleSV.value) * m;

    const dx = dragXSV.value;
    const dy = dragYSV.value;
    const dist = Math.hypot(dx, dy);
    const dragRatio = Math.min(1, dist / 320);
    const shrink = 1 - dragRatio * 0.22;

    return {
      transform: [
        { translateX: (bW * shrink - fullWSV.value) / 2 },
        { translateY: (bH * shrink - fullHSV.value) / 2 },
        { scale: bScale * shrink },
      ],
    };
  });

  const zoomAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: zoomTxSV.value },
      { translateY: zoomTySV.value },
      { scale: zoomScaleSV.value },
    ],
  }));

  const backdropAnimatedStyle = useAnimatedStyle(() => {
    if (isClosingSV.value) {
      return {
        opacity: startBackdropSV.value * Math.max(0, 1 - closeProgressSV.value * 1.12),
      };
    }
    const dist = Math.hypot(dragXSV.value, dragYSV.value);
    const dragRatio = Math.min(1, dist / 320);
    return {
      opacity: morph.value * Math.max(0, 1 - dragRatio * 0.82),
    };
  });

  const chromeAnimatedStyle = useAnimatedStyle(() => {
    if (isClosingSV.value) return { opacity: 0 };
    const m = morph.value;
    const openFade = Math.max(0, Math.min(1, (m - 0.35) / 0.65));
    const dist = Math.hypot(dragXSV.value, dragYSV.value);
    const dragFade = Math.max(0, 1 - Math.min(1, dist / 80));
    return {
      opacity: openFade * dragFade,
    };
  });

  const winSizeRef = useRef({ width, height });
  winSizeRef.current = { width, height };
  const resetTransformsRef = useRef(resetTransforms);
  resetTransformsRef.current = resetTransforms;
  const beginEnterRef = useRef(beginEnterTransition);
  beginEnterRef.current = beginEnterTransition;

  useLayoutEffect(() => {
    const { width: winW, height: winH } = winSizeRef.current;
    if (!visible) {
      enterStartedRef.current = false;
      closingJsRef.current = false;
      clearEnterFallbackTimer();
      setActiveAiAnswers([]);
      setActivePostId(null);
      setActiveAdviceCount(0);
      setSplitTab('advice');
      setSplitModel(null);
      isSplitOpenSV.value = false;
      aiSheetTranslateY.value = 0;
      aiSheetScrollOffsetY.value = 0;
      aiDragStartScrollY.value = 0;
      aiDragAnchorY.value = 0;
      aiIsDraggingSheet.value = false;
      return;
    }

    enterStartedRef.current = false;
    closingJsRef.current = false;
    isClosingSV.value = false;
    closeProgressSV.value = 0;
    dragXSV.value = 0;
    dragYSV.value = 0;
    resetTransformsRef.current();

    const measured = postId ? getSmartFeedHeroRect(postId) : null;
    const hasRect = Boolean(measured);
    const fbW = Math.round(winW * 0.88);
    const fbH = Math.round(winH * 0.76);
    const rect = measured ?? {
      x: Math.round((winW - fbW) / 2),
      y: Math.round(winH * 0.12),
      width: fbW,
      height: fbH,
      borderRadius: 28,
    };

    hasCardRectSV.value = hasRect;
    cardXSV.value = rect.x;
    cardYSV.value = rect.y;
    cardWSV.value = rect.width;
    cardHSV.value = rect.height;
    cardRSV.value = rect.borderRadius;
    cardInnerScaleSV.value = Math.max(
      rect.width / Math.max(1, fullWSV.value),
      rect.height / Math.max(1, fullHSV.value),
    );
    morph.value = hasRect ? 0 : 0.88;

    if (inlineOverlay) {
      clearEnterFallbackTimer();
      enterFallbackTimerRef.current = setTimeout(() => {
        enterFallbackTimerRef.current = null;
        beginEnterRef.current();
      }, 24);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineOverlay, postId, visible]);

  const isSplitOpen = activePostId !== null;
  useLayoutEffect(() => {
    isSplitOpenSV.value = isSplitOpen;
  }, [isSplitOpen, isSplitOpenSV]);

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

  useEffect(() => {
    if (!inlineOverlay || !visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSplitOpen) {
        animateCloseAiSplitView();
      } else {
        triggerSmoothClose();
      }
      return true;
    });
    return () => sub.remove();
  }, [animateCloseAiSplitView, inlineOverlay, isSplitOpen, triggerSmoothClose, visible]);

  const topAvailableHeight = Math.max(100, topImageHeight - insets.top);
  const splitTargetScale = Math.min(1, topAvailableHeight / Math.max(1, fittedFull.height));
  const splitTargetTranslateY =
    topImageHeight - (height / 2 + (fittedFull.height * splitTargetScale) / 2);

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
    () => ({
      openAiSplitView,
      registerFooterMeta,
      requestAnimatedClose: triggerSmoothClose,
      isSplitOpen,
    }),
    [isSplitOpen, openAiSplitView, registerFooterMeta, triggerSmoothClose],
  );

  const openAdviceFromSwipeOnJS = useCallback(() => {
    const meta = footerMetaRef.current;
    if (!meta) return;
    triggerLightHaptic();
    openAiSplitView({
      postId: meta.postId,
      answers: meta.answers,
      model: meta.answers[0]?.model_name,
      adviceCount: meta.adviceCount,
      tab: 'advice',
      onUserPress: meta.onUserPress,
    });
  }, [openAiSplitView]);

  const composedPhotoGesture = useMemo(() => {
    if (isSplitOpen) {
      return Gesture.Tap()
        .numberOfTaps(1)
        .onEnd((_e, success) => {
          if (success && isSplitOpenSV.value) {
            runOnJS(animateCloseAiSplitView)();
          }
        });
    }

    const pinchGesture = Gesture.Pinch()
      .onBegin((e) => {
        isPinchingSV.value = true;
        pinchBaseSV.value = Math.max(0.72, zoomScaleSV.value);
        pinchFocalXSV.value = e.focalX;
        pinchFocalYSV.value = e.focalY;
        pinchStartTxSV.value = zoomTxSV.value;
        pinchStartTySV.value = zoomTySV.value;
      })
      .onUpdate((e) => {
        if (isClosingSV.value) return;
        const raw = pinchBaseSV.value * e.scale;
        let nextScale = raw;
        if (raw < 1) {
          nextScale = Math.max(0.72, 1 - (1 - raw) * 0.45);
        } else if (raw > MAX_SCALE) {
          nextScale = Math.min(MAX_SCALE + 1.4, MAX_SCALE + (raw - MAX_SCALE) * 0.28);
        }
        const cx = width / 2;
        const cy = height / 2;
        const s0 = Math.max(0.1, pinchBaseSV.value);
        const nextTx =
          e.focalX - cx - ((pinchFocalXSV.value - cx - pinchStartTxSV.value) / s0) * nextScale;
        const nextTy =
          e.focalY - cy - ((pinchFocalYSV.value - cy - pinchStartTySV.value) / s0) * nextScale;
        zoomScaleSV.value = nextScale;
        zoomTxSV.value = nextTx;
        zoomTySV.value = nextTy;
      })
      .onFinalize(() => {
        isPinchingSV.value = false;
        panNeedsReanchorSV.value = true;
        if (isClosingSV.value) return;
        const zoomCfg = {
          duration: 240,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        };
        if (zoomScaleSV.value < SNAP_ZOOM) {
          zoomScaleSV.value = withTiming(1, zoomCfg);
          zoomTxSV.value = withTiming(0, zoomCfg);
          zoomTySV.value = withTiming(0, zoomCfg);
          panBaseTxSV.value = 0;
          panBaseTySV.value = 0;
          return;
        }
        const targetScale = Math.min(MAX_SCALE, zoomScaleSV.value);
        if (zoomScaleSV.value > MAX_SCALE) {
          zoomScaleSV.value = withTiming(targetScale, zoomCfg);
        }
        const maxTx = Math.max(0, (fullWSV.value * targetScale - width) / 2);
        const maxTy = Math.max(0, (fullHSV.value * targetScale - height) / 2);
        const clampedTx = Math.max(-maxTx, Math.min(maxTx, zoomTxSV.value));
        const clampedTy = Math.max(-maxTy, Math.min(maxTy, zoomTySV.value));
        if (Math.abs(clampedTx - zoomTxSV.value) > 0.5) {
          zoomTxSV.value = withTiming(clampedTx, zoomCfg);
        }
        if (Math.abs(clampedTy - zoomTySV.value) > 0.5) {
          zoomTySV.value = withTiming(clampedTy, zoomCfg);
        }
        panBaseTxSV.value = clampedTx;
        panBaseTySV.value = clampedTy;
      });

    const panGesture = Gesture.Pan()
      .maxPointers(1)
      .minDistance(10)
      .onBegin(() => {
        panBaseTxSV.value = zoomTxSV.value;
        panBaseTySV.value = zoomTySV.value;
        panAnchorXSV.value = 0;
        panAnchorYSV.value = 0;
        panNeedsReanchorSV.value = false;
        if (zoomScaleSV.value <= 1.02) {
          dragXSV.value = 0;
          dragYSV.value = 0;
        }
      })
      .onUpdate((e) => {
        if (isClosingSV.value || isPinchingSV.value) return;
        if (panNeedsReanchorSV.value) {
          panAnchorXSV.value = e.translationX;
          panAnchorYSV.value = e.translationY;
          panBaseTxSV.value = zoomTxSV.value;
          panBaseTySV.value = zoomTySV.value;
          panNeedsReanchorSV.value = false;
        }
        const dx = e.translationX - panAnchorXSV.value;
        const dy = e.translationY - panAnchorYSV.value;

        if (zoomScaleSV.value > 1.02) {
          const maxTx = Math.max(0, (fullWSV.value * zoomScaleSV.value - width) / 2);
          const maxTy = Math.max(0, (fullHSV.value * zoomScaleSV.value - height) / 2);
          const rawTx = panBaseTxSV.value + dx;
          const rawTy = panBaseTySV.value + dy;
          zoomTxSV.value =
            rawTx > maxTx
              ? maxTx + (rawTx - maxTx) * 0.25
              : rawTx < -maxTx
                ? -maxTx + (rawTx + maxTx) * 0.25
                : rawTx;
          zoomTySV.value =
            rawTy > maxTy
              ? maxTy + (rawTy - maxTy) * 0.25
              : rawTy < -maxTy
                ? -maxTy + (rawTy + maxTy) * 0.25
                : rawTy;
          return;
        }
        if (isSplitOpenSV.value) return;
        if (dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.25 && hasFooterMetaSV.value) {
          dragXSV.value = dx * 0.25;
          dragYSV.value = dy * 0.22;
        } else {
          dragXSV.value = dx;
          dragYSV.value = dy;
        }
      })
      .onEnd((e) => {
        if (isClosingSV.value || isPinchingSV.value || isSplitOpenSV.value) return;
        if (zoomScaleSV.value > 1.02) {
          const snapCfg = {
            duration: 210,
            easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
          };
          const maxTx = Math.max(0, (fullWSV.value * zoomScaleSV.value - width) / 2);
          const maxTy = Math.max(0, (fullHSV.value * zoomScaleSV.value - height) / 2);
          const clampedTx = Math.max(-maxTx, Math.min(maxTx, zoomTxSV.value));
          const clampedTy = Math.max(-maxTy, Math.min(maxTy, zoomTySV.value));
          if (Math.abs(clampedTx - zoomTxSV.value) > 0.5) {
            zoomTxSV.value = withTiming(clampedTx, snapCfg);
          }
          if (Math.abs(clampedTy - zoomTySV.value) > 0.5) {
            zoomTySV.value = withTiming(clampedTy, snapCfg);
          }
          return;
        }

        const dx = e.translationX - panAnchorXSV.value;
        const dy = e.translationY - panAnchorYSV.value;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        const swipedUp =
          absY > absX * 1.25 && (dy < -64 || (dy < -28 && e.velocityY < -520));
        if (swipedUp && hasFooterMetaSV.value) {
          dragXSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
          dragYSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
          runOnJS(openAdviceFromSwipeOnJS)();
          return;
        }

        const dragDist = Math.hypot(dx, dy);
        const shouldDismiss =
          dy > 78 ||
          (dy > 32 && e.velocityY > DISMISS_VELOCITY) ||
          (absX > absY && (dx > 72 || (dx > 32 && e.velocityX > 520))) ||
          (dy >= 0 && dragDist > 115);

        if (shouldDismiss) {
          startCloseToCardWorklet();
          return;
        }

        dragXSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
        dragYSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
      })
      .onFinalize((_e, success) => {
        if (!success && !isClosingSV.value && !isPinchingSV.value && zoomScaleSV.value <= 1.02) {
          dragXSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
          dragYSV.value = withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 });
        }
      });

    const doubleTapGesture = Gesture.Tap()
      .numberOfTaps(2)
      .maxDelay(260)
      .maxDistance(36)
      .maxDuration(250)
      .onEnd((e, success) => {
        if (!success || isClosingSV.value || isSplitOpenSV.value) return;
        const zoomCfg = {
          duration: 250,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        };
        if (zoomScaleSV.value > 1.05) {
          zoomScaleSV.value = withTiming(1, zoomCfg);
          zoomTxSV.value = withTiming(0, zoomCfg);
          zoomTySV.value = withTiming(0, zoomCfg);
          return;
        }
        const targetScale = 2.5;
        const maxTx = Math.max(0, (fullWSV.value * targetScale - width) / 2);
        const maxTy = Math.max(0, (fullHSV.value * targetScale - height) / 2);
        const rawTx = (width / 2 - e.x) * (targetScale - 1);
        const rawTy = (height / 2 - e.y) * (targetScale - 1);
        zoomScaleSV.value = withTiming(targetScale, zoomCfg);
        zoomTxSV.value = withTiming(Math.max(-maxTx, Math.min(maxTx, rawTx)), zoomCfg);
        zoomTySV.value = withTiming(Math.max(-maxTy, Math.min(maxTy, rawTy)), zoomCfg);
      });

    return Gesture.Simultaneous(pinchGesture, panGesture, doubleTapGesture);
  }, [
    animateCloseAiSplitView,
    dragXSV,
    dragYSV,
    fullHSV,
    fullWSV,
    hasFooterMetaSV,
    height,
    isClosingSV,
    isPinchingSV,
    isSplitOpen,
    isSplitOpenSV,
    openAdviceFromSwipeOnJS,
    panAnchorXSV,
    panAnchorYSV,
    panBaseTxSV,
    panBaseTySV,
    panNeedsReanchorSV,
    pinchBaseSV,
    pinchFocalXSV,
    pinchFocalYSV,
    pinchStartTxSV,
    pinchStartTySV,
    startCloseToCardWorklet,
    width,
    zoomScaleSV,
    zoomTxSV,
    zoomTySV,
  ]);

  const stageContent = (
    <ImageViewerSplitContext.Provider value={splitContextValue}>
      <View
        ref={modalRootRef}
        onLayout={measureModalRoot}
        collapsable={false}
        style={[viewerStyles.root, { backgroundColor: 'transparent' }]}
      >
        <Reanimated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: '#000000' },
            backdropAnimatedStyle,
          ]}
          pointerEvents="none"
        />

        <GestureDetector gesture={composedPhotoGesture}>
          <Reanimated.View
            style={[
              { width: '100%', flex: 1, backgroundColor: 'transparent' },
              isSplitOpen ? topStageSplitStyle : undefined,
            ]}
          >
            <Reanimated.View
              style={[{ width: '100%', height: '100%' }, zoomAnimatedStyle]}
            >
              <Reanimated.View
                style={[
                  {
                    position: 'absolute',
                    overflow: 'hidden',
                    borderCurve: 'continuous',
                  },
                  clipBoxAnimatedStyle,
                ]}
                collapsable={false}
              >
                <Reanimated.View
                  style={[
                    {
                      width: fittedFull.width,
                      height: fittedFull.height,
                    },
                    innerImageAnimatedStyle,
                  ]}
                >
                  <Image
                    source={{ uri }}
                    style={{ width: fittedFull.width, height: fittedFull.height }}
                    contentFit="cover"
                    contentPosition="center"
                    allowDownscaling={false}
                    cachePolicy="memory-disk"
                    priority="high"
                    recyclingKey={uri}
                    transition={0}
                    accessibilityIgnoresInvertColors
                    onDisplay={beginEnterTransition}
                    onLoad={handleFullImageLoad}
                  />
                </Reanimated.View>
              </Reanimated.View>
            </Reanimated.View>
          </Reanimated.View>
        </GestureDetector>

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
          <Reanimated.View style={[viewerStyles.header, chromeAnimatedStyle]} pointerEvents="box-none">
            <HeaderComponent imageIndex={0} />
          </Reanimated.View>
        ) : null}
        {FooterComponent ? (
          <Reanimated.View style={[viewerStyles.footer, chromeAnimatedStyle]} pointerEvents="box-none">
            <FooterComponent imageIndex={0} />
          </Reanimated.View>
        ) : null}
      </View>
    </ImageViewerSplitContext.Provider>
  );

  if (inlineOverlay) {
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="auto">
        {visible && Platform.OS === 'android' ? (
          <StatusBar backgroundColor="transparent" barStyle="light-content" translucent />
        ) : null}
        {stageContent}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onShow={beginEnterTransition}
      onRequestClose={isSplitOpen ? animateCloseAiSplitView : triggerSmoothClose}
    >
      {visible && Platform.OS === 'android' ? (
        <StatusBar backgroundColor="transparent" barStyle="light-content" translucent />
      ) : null}
      <GestureHandlerRootView style={[viewerStyles.root, { backgroundColor: 'transparent' }]}>
        {stageContent}
      </GestureHandlerRootView>
    </Modal>
  );
}

let overlayInstanceSeq = 0;

export function CachedImageViewer({
  visible,
  uri,
  postId,
  initialAspectRatio,
  onViewerShown,
  onBeforeClose,
  onRequestClose,
  HeaderComponent,
  FooterComponent,
}: CachedImageViewerProps) {
  const { width, height } = useWindowDimensions();
  const hostCtx = useContext(ImageViewerOverlayHostContext);
  const instanceKeyRef = useRef<string | null>(null);
  if (!instanceKeyRef.current) {
    overlayInstanceSeq += 1;
    instanceKeyRef.current = `img-viewer-${overlayInstanceSeq}`;
  }
  const instanceKey = instanceKeyRef.current;

  useLayoutEffect(() => {
    if (!hostCtx) return;
    if (!visible) {
      hostCtx.setOverlayNode(instanceKey, null);
      return;
    }
    hostCtx.setOverlayNode(
      instanceKey,
      <CachedImageViewerInner
        key={postId ?? uri}
        visible={visible}
        uri={uri}
        postId={postId}
        initialAspectRatio={initialAspectRatio}
        onViewerShown={onViewerShown}
        onBeforeClose={onBeforeClose}
        onRequestClose={onRequestClose}
        HeaderComponent={HeaderComponent}
        FooterComponent={FooterComponent}
        width={width}
        height={height}
        inlineOverlay
      />,
    );
  }, [
    FooterComponent,
    HeaderComponent,
    height,
    hostCtx,
    initialAspectRatio,
    instanceKey,
    onBeforeClose,
    onRequestClose,
    onViewerShown,
    postId,
    uri,
    visible,
    width,
  ]);

  useEffect(() => {
    return () => {
      hostCtx?.setOverlayNode(instanceKey, null);
    };
  }, [hostCtx, instanceKey]);

  if (hostCtx) return null;
  if (!visible) return null;
  return (
    <CachedImageViewerInner
      key={postId ?? uri}
      visible={visible}
      uri={uri}
      postId={postId}
      initialAspectRatio={initialAspectRatio}
      onViewerShown={onViewerShown}
      onBeforeClose={onBeforeClose}
      onRequestClose={onRequestClose}
      HeaderComponent={HeaderComponent}
      FooterComponent={FooterComponent}
      width={width}
      height={height}
    />
  );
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
  overlayHostRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 999,
    elevation: 999,
  },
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
