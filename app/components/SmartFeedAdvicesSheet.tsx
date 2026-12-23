import React, { memo, useCallback, useEffect, useId, useMemo, useRef } from 'react';
import {
  View,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  Platform,
  Keyboard,
  BackHandler,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SmartFeedAdvices } from './SmartFeedAdvices';
import { useTheme } from '../contexts/ThemeContext';
import { triggerLightHaptic } from '../lib/haptics';
import { useSmartFeedAdvicesOverlayHost } from '../contexts/SmartFeedAdvicesOverlayContext';
import { BorderRadius, Spacing } from '../constants/theme';
import type { AiAnswer } from '../types/database';

type SmartFeedAdvicesSheetProps = {
  visible: boolean;
  onClose: () => void;
  postId: string;
  adviceCount: number;
  aiAnswers?: AiAnswer[];
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  onUserPress?: (userId: string) => void;
  /** Max height as a fraction of screen height (default 0.7). */
  maxHeightRatio?: number;
  /**
   * `modal` — delegates to screen-level overlay host when available (or RN Modal fallback).
   * `overlay` — absolute bottom layer without Modal (stays behind pushed stack screens like UserProfile).
   */
  host?: 'modal' | 'overlay';
  initialTab?: 'advice' | 'ai_responses';
  initialModel?: import('../types/models').AiModelName | null;
  externalTranslateY?: SharedValue<number>;
};

function SmartFeedAdvicesSheetBody({
  visible,
  onClose,
  postId,
  adviceCount,
  aiAnswers,
  blockSiblingPressRef,
  onUserPress,
  maxHeightRatio = 0.7,
  host = 'modal',
  initialTab = 'advice',
  initialModel = null,
  externalTranslateY,
}: SmartFeedAdvicesSheetProps) {
  const { colors } = useTheme();
  const isScreenFocused = useIsFocused();
  const { height: windowHeight } = useWindowDimensions();
  const panelHeight = Math.round(windowHeight * maxHeightRatio);

  const internalTranslateY = useSharedValue(host === 'overlay' ? panelHeight : 0);
  const translateY = externalTranslateY ?? internalTranslateY;
  const scrollOffsetY = useSharedValue(0);
  const dragStartScrollY = useSharedValue(0);
  const dragAnchorY = useSharedValue(0);
  const isDraggingSheet = useSharedValue(false);
  const closingRef = useRef(false);
  const openSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) {
      openSessionRef.current = null;
      return;
    }
    const sessionKey = `${postId}:${host}`;
    if (openSessionRef.current === sessionKey) return;
    openSessionRef.current = sessionKey;
    triggerLightHaptic();

    closingRef.current = false;
    scrollOffsetY.value = 0;
    dragStartScrollY.value = 0;
    dragAnchorY.value = 0;
    isDraggingSheet.value = false;
    if (host === 'overlay') {
      translateY.value = panelHeight;
      translateY.value = withTiming(0, { duration: 210 });
    } else {
      translateY.value = 0;
    }
  }, [
    visible,
    postId,
    host,
    panelHeight,
    translateY,
    scrollOffsetY,
    dragStartScrollY,
    dragAnchorY,
    isDraggingSheet,
  ]);

  const finishClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onClose();
  }, [onClose]);

  const triggerClose = useCallback(() => {
    if (closingRef.current) return;
    Keyboard.dismiss();
    if (host === 'overlay') {
      closingRef.current = true;
      translateY.value = withTiming(panelHeight, { duration: 170 }, (finished) => {
        if (finished) runOnJS(onClose)();
      });
      return;
    }
    finishClose();
  }, [finishClose, host, onClose, panelHeight, translateY]);

  useEffect(() => {
    if (!visible || host !== 'overlay' || !isScreenFocused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      triggerClose();
      return true;
    });
    return () => sub.remove();
  }, [host, isScreenFocused, triggerClose, visible]);

  const handleUserPress = useCallback(
    (userId: string) => {
      if (!onUserPress) return;
      Keyboard.dismiss();
      onUserPress(userId);
    },
    [onUserPress],
  );

  const makeHeaderPanGesture = useCallback(
    () =>
      Gesture.Pan()
        .activeOffsetY(6)
        .onUpdate((e) => {
          translateY.value = Math.max(0, e.translationY);
        })
        .onEnd((e) => {
          const threshold = Math.min(95, panelHeight * 0.2);
          const shouldClose =
            e.translationY > threshold || (e.translationY > 28 && e.velocityY > 450);
          if (shouldClose) {
            translateY.value = withTiming(panelHeight, { duration: 170 }, (finished) => {
              if (finished) runOnJS(finishClose)();
            });
          } else {
            translateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        })
        .onFinalize((_e, success) => {
          if (!success) {
            translateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        }),
    [finishClose, panelHeight, translateY],
  );

  const handlePanGesture = useMemo(() => makeHeaderPanGesture(), [makeHeaderPanGesture]);
  const tabHeaderPanGesture = useMemo(() => makeHeaderPanGesture(), [makeHeaderPanGesture]);

  /**
   * Composed directly with `Gesture.Native()` on the inner `ScrollView` so it runs
   * simultaneously even when the list has multi-screen scrollable content.
   */
  const scrollDismissPanGesture = useMemo(
    () =>
      Gesture.Pan()
        .shouldCancelWhenOutside(false)
        .onBegin(() => {
          dragStartScrollY.value = scrollOffsetY.value;
          dragAnchorY.value = 0;
          isDraggingSheet.value = false;
        })
        .onUpdate((e) => {
          const pullingDown =
            e.translationY > 4 && Math.abs(e.translationY) > Math.abs(e.translationX);

          if (!isDraggingSheet.value) {
            if (scrollOffsetY.value <= 2 && pullingDown) {
              isDraggingSheet.value = true;
              dragAnchorY.value = e.translationY;
            }
            return;
          }

          if (scrollOffsetY.value > 2 && translateY.value <= 0) {
            isDraggingSheet.value = false;
            return;
          }

          const pull = Math.max(0, e.translationY - dragAnchorY.value);
          translateY.value = pull;
        })
        .onEnd((e) => {
          if (!isDraggingSheet.value) return;
          isDraggingSheet.value = false;
          const pull = Math.max(0, e.translationY - dragAnchorY.value);
          const threshold = Math.min(95, panelHeight * 0.2);
          const startedAtTop = dragStartScrollY.value <= 2;
          const shouldClose =
            pull > threshold || (startedAtTop && pull > 28 && e.velocityY > 450);
          if (shouldClose) {
            translateY.value = withTiming(panelHeight, { duration: 170 }, (finished) => {
              if (finished) runOnJS(finishClose)();
            });
          } else {
            translateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        })
        .onFinalize((_e, success) => {
          if (!success && isDraggingSheet.value) {
            isDraggingSheet.value = false;
            translateY.value = withSpring(0, { damping: 24, stiffness: 300 });
          }
        }),
    [
      dragAnchorY,
      dragStartScrollY,
      finishClose,
      isDraggingSheet,
      panelHeight,
      scrollOffsetY,
      translateY,
    ],
  );

  const panelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  if (!visible) return null;

  const backdrop = (
    <Pressable
      style={styles.backdrop}
      onPress={triggerClose}
      accessibilityRole="button"
      accessibilityLabel="Close advices"
    />
  );

  const panel = (
    <Animated.View
      style={[
        styles.panel,
        {
          backgroundColor: colors.surface,
          borderColor: colors.borderLight,
          height: panelHeight,
        },
        panelAnimatedStyle,
      ]}
    >
      <GestureDetector gesture={handlePanGesture}>
        <View style={styles.handleHitArea}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
        </View>
      </GestureDetector>
      <View style={styles.body}>
        <SmartFeedAdvices
          postId={postId}
          adviceCount={adviceCount}
          aiAnswers={aiAnswers}
          blockSiblingPressRef={blockSiblingPressRef}
          onUserPress={onUserPress ? handleUserPress : undefined}
          presentation="sheet"
          onClose={triggerClose}
          sheetHost={host}
          sheetScrollOffsetY={scrollOffsetY}
          sheetHeaderPanGesture={tabHeaderPanGesture}
          sheetScrollDismissGesture={scrollDismissPanGesture}
          initialTab={initialTab}
          initialModel={initialModel}
        />
      </View>
    </Animated.View>
  );

  if (host === 'overlay') {
    return (
      <View style={styles.overlayHost}>
        {backdrop}
        {panel}
      </View>
    );
  }

  return (
    <Modal
      visible={visible && isScreenFocused}
      transparent
      animationType="slide"
      statusBarTranslucent
      {...(Platform.OS === 'ios' ? { presentationStyle: 'overFullScreen' as const } : {})}
      onRequestClose={triggerClose}
    >
      <GestureHandlerRootView style={styles.root}>
        {backdrop}
        {panel}
      </GestureHandlerRootView>
    </Modal>
  );
}

function SmartFeedAdvicesSheetComponent(props: SmartFeedAdvicesSheetProps) {
  const overlayHost = useSmartFeedAdvicesOverlayHost();
  const instanceId = useId();
  const {
    visible,
    host = 'modal',
    postId,
    adviceCount,
    aiAnswers,
    initialTab,
    initialModel,
    blockSiblingPressRef,
    onUserPress,
    onClose,
    maxHeightRatio,
  } = props;

  const usePortaledOverlay = host === 'modal' && overlayHost !== null;

  useEffect(() => {
    if (!usePortaledOverlay || !overlayHost) return;
    if (visible) {
      overlayHost.mountOverlay({
        id: instanceId,
        postId,
        adviceCount,
        aiAnswers,
        initialTab,
        initialModel,
        blockSiblingPressRef,
        onUserPress,
        onClose,
        maxHeightRatio,
      });
    } else {
      overlayHost.unmountOverlay(instanceId);
    }
  }, [
    adviceCount,
    aiAnswers,
    blockSiblingPressRef,
    initialModel,
    initialTab,
    instanceId,
    maxHeightRatio,
    onClose,
    onUserPress,
    overlayHost,
    postId,
    usePortaledOverlay,
    visible,
  ]);

  useEffect(() => {
    if (!usePortaledOverlay || !overlayHost) return;
    return () => {
      overlayHost.unmountOverlay(instanceId);
    };
  }, [instanceId, overlayHost, usePortaledOverlay]);

  if (usePortaledOverlay) {
    return null;
  }

  return <SmartFeedAdvicesSheetBody {...props} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent',
  },
  overlayHost: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent',
    zIndex: 40,
    elevation: 40,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
  },
  panel: {
    width: '100%',
    flexDirection: 'column',
    borderTopLeftRadius: BorderRadius.xl + 4,
    borderTopRightRadius: BorderRadius.xl + 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 16,
  },
  handleHitArea: {
    width: '100%',
    paddingTop: Spacing.sm + 2,
    paddingBottom: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
});

export const SmartFeedAdvicesSheet = memo(SmartFeedAdvicesSheetComponent);
