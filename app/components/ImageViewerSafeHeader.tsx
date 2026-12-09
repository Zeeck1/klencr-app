import React, { useCallback, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Platform,
  useWindowDimensions,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  PanGestureHandler,
  PinchGestureHandler,
  State,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { ReactionBar } from './ReactionBar';
import type { ReactionCounts } from '../types/database';
import type { ReactionType } from '../types/models';
import { Spacing } from '../constants/theme';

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

interface ImageViewerReactionFooterProps {
  postId: string;
  counts: ReactionCounts;
  userReaction?: ReactionType | string | null;
  onReactionChange?: () => void;
}

/** Reaction bar over the bottom of the fullscreen image viewer — no backdrop pill. */
export function ImageViewerReactionFooter({
  postId,
  counts,
  userReaction,
  onReactionChange,
}: ImageViewerReactionFooterProps) {
  const insets = useSafeAreaInsets();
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
}: CachedImageViewerInnerProps) {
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
    }
  }, [resetTransforms, visible]);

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
      onRequestClose={onRequestClose}
    >
      {visible && Platform.OS === 'android' ? (
        <StatusBar backgroundColor="transparent" barStyle="light-content" translucent />
      ) : null}
      <GestureHandlerRootView style={viewerStyles.root}>
        <AnimatedView
          style={[
            viewerStyles.backdrop,
            { opacity: rootOpacity, width: '100%', height: '100%' },
          ]}
        >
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
