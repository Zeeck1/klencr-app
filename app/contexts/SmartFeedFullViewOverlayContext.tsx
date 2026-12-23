import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SmartFeedFullViewVideoSheet } from '../components/SmartFeedFullViewVideoSheet';
import { SmartFeedAdvicesSheet } from '../components/SmartFeedAdvicesSheet';
import { SmartFeedAdvicesOverlayProvider } from './SmartFeedAdvicesOverlayContext';
import { ImageViewerOverlayProvider } from '../components/ImageViewerSafeHeader';
import {
  isSmartFeedCardFirstFrameReady,
  resumeSmartFeedVideoStream,
  subscribeSmartFeedCardFirstFrame,
  suspendSmartFeedVideoStream,
} from './SmartFeedVideoActiveContext';
import { subscribeSmartFeedPostFocus } from '../lib/smartFeedPostFocus';
import type { RootStackParamList } from '../navigation/types';
import type { QuestionWithAnswers } from '../types/database';

const CARD_TAKEOVER_POST_LANDING_MAX_MS = 32;

type OpenFullViewOptions = {
  keepPlayingOnClose?: boolean;
};

type OverlayState = {
  post: QuestionWithAnswers;
  initialPositionMs: number;
  openKey: number;
  keepPlayingOnClose: boolean;
};

type SmartFeedFullViewOverlayContextValue = {
  isFullViewOpen: boolean;
  openFullViewVideo: (
    post: QuestionWithAnswers,
    initialPositionMs?: number,
    options?: OpenFullViewOptions,
  ) => void;
  closeFullViewVideo: () => void;
};

const noopOpen = () => { };
const noopClose = () => { };

const SmartFeedFullViewOverlayContext = createContext<SmartFeedFullViewOverlayContextValue>({
  isFullViewOpen: false,
  openFullViewVideo: noopOpen,
  closeFullViewVideo: noopClose,
});

export function useSmartFeedFullViewOverlay(): SmartFeedFullViewOverlayContextValue {
  return useContext(SmartFeedFullViewOverlayContext);
}

export function SmartFeedFullViewOverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlay, setOverlay] = useState<OverlayState | null>(null);
  const openSeqRef = useRef(0);
  const cleanupTakeoverRef = useRef<(() => void) | null>(null);
  const cardReadyForOverlayRef = useRef(false);

  const cancelPendingTakeover = useCallback(() => {
    if (cleanupTakeoverRef.current) {
      cleanupTakeoverRef.current();
      cleanupTakeoverRef.current = null;
    }
    cardReadyForOverlayRef.current = false;
  }, []);

  useEffect(() => () => cancelPendingTakeover(), [cancelPendingTakeover]);

  const dismissNow = useCallback(() => {
    cancelPendingTakeover();
    setOverlay(null);
  }, [cancelPendingTakeover]);

  /**
   * Called ~42ms before the return-to-card animation finishes: resumes the card player underneath
   * `clipBox` so `onFirstFrameRender` fires while the card is still hidden behind the flight.
   */
  const prepareCardTakeover = useCallback(
    (postId: string) => {
      cancelPendingTakeover();
      if (isSmartFeedCardFirstFrameReady(postId)) {
        // Card VideoView is already live underneath (hidden via opacity: 0); keep it hidden
        // until the full-view sheet lands and unmounts so nothing shows in the background.
        cardReadyForOverlayRef.current = true;
        return;
      }
      const unsub = subscribeSmartFeedCardFirstFrame(postId, () => {
        cardReadyForOverlayRef.current = true;
      });
      cleanupTakeoverRef.current = unsub;
      resumeSmartFeedVideoStream();
    },
    [cancelPendingTakeover],
  );

  /**
   * Called at `closeProgress === 1.0`: if the pre-warmed card underneath already painted frame 1,
   * unmount the overlay immediately (`0ms`); otherwise wait at most 1–2 frames (`32ms` max).
   */
  const finishLandingOnCard = useCallback(
    (postId: string) => {
      if (cardReadyForOverlayRef.current || isSmartFeedCardFirstFrameReady(postId)) {
        dismissNow();
        resumeSmartFeedVideoStream();
        return;
      }
      if (!cleanupTakeoverRef.current) {
        resumeSmartFeedVideoStream();
      }
      cancelPendingTakeover();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        if (settled) return;
        settled = true;
        unsub();
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        cleanupTakeoverRef.current = null;
        setOverlay(null);
      };
      const unsub = subscribeSmartFeedCardFirstFrame(postId, done);
      timer = setTimeout(done, CARD_TAKEOVER_POST_LANDING_MAX_MS);
      cleanupTakeoverRef.current = () => {
        settled = true;
        unsub();
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
    },
    [cancelPendingTakeover, dismissNow],
  );

  const openFullViewVideo = useCallback(
    (post: QuestionWithAnswers, initialPositionMs = 0, options?: OpenFullViewOptions) => {
      cancelPendingTakeover();
      const keepPlayingOnClose = options?.keepPlayingOnClose ?? true;
      if (keepPlayingOnClose) {
        suspendSmartFeedVideoStream();
      }
      openSeqRef.current += 1;
      setOverlay({
        post,
        initialPositionMs,
        openKey: openSeqRef.current,
        keepPlayingOnClose,
      });
    },
    [cancelPendingTakeover],
  );

  const closeImmediateFromExternal = useCallback(() => {
    cancelPendingTakeover();
    setOverlay(null);
    resumeSmartFeedVideoStream();
  }, [cancelPendingTakeover]);

  useEffect(() => {
    return subscribeSmartFeedPostFocus(() => {
      setOverlay((prev) => {
        if (!prev) return null;
        cancelPendingTakeover();
        resumeSmartFeedVideoStream();
        return null;
      });
    });
  }, [cancelPendingTakeover]);

  return (
    <SmartFeedFullViewOverlayContext.Provider
      value={{
        isFullViewOpen: overlay !== null,
        openFullViewVideo,
        closeFullViewVideo: closeImmediateFromExternal,
      }}
    >
      <ImageViewerOverlayProvider>
        <SmartFeedAdvicesOverlayProvider
          renderOverlay={(sheet) => (
            <SmartFeedAdvicesSheet
              key={sheet.id}
              visible
              host="overlay"
              postId={sheet.postId}
              adviceCount={sheet.adviceCount}
              aiAnswers={sheet.aiAnswers}
              initialTab={sheet.initialTab}
              initialModel={sheet.initialModel}
              blockSiblingPressRef={sheet.blockSiblingPressRef}
              onUserPress={sheet.onUserPress}
              onClose={sheet.onClose}
              maxHeightRatio={sheet.maxHeightRatio}
            />
          )}
        >
          {children}
        </SmartFeedAdvicesOverlayProvider>
      </ImageViewerOverlayProvider>
      {overlay ? (
        <SmartFeedFullViewVideoOverlayHost
          key={`${overlay.post.id}:${overlay.openKey}`}
          overlay={overlay}
          onBeforeFinishClose={() => {
            if (overlay.keepPlayingOnClose) {
              prepareCardTakeover(overlay.post.id);
            }
          }}
          onLandedOnCard={() => {
            if (overlay.keepPlayingOnClose) {
              finishLandingOnCard(overlay.post.id);
            } else {
              dismissNow();
            }
          }}
          onImmediateDismiss={() => {
            dismissNow();
            if (overlay.keepPlayingOnClose) {
              resumeSmartFeedVideoStream();
            }
          }}
        />
      ) : null}
    </SmartFeedFullViewOverlayContext.Provider>
  );
}

function SmartFeedFullViewVideoOverlayHost({
  overlay,
  onBeforeFinishClose,
  onLandedOnCard,
  onImmediateDismiss,
}: {
  overlay: OverlayState;
  onBeforeFinishClose: () => void;
  onLandedOnCard: () => void;
  onImmediateDismiss: () => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isMainFocused = useIsFocused();

  const handleOpenUserProfile = useCallback(
    (userId: string) => {
      navigation.push('UserProfile', { userId });
    },
    [navigation],
  );

  return (
    <SmartFeedFullViewVideoSheet
      post={overlay.post}
      initialPositionMs={overlay.initialPositionMs}
      isFocused={isMainFocused}
      keepPlayingOnClose={overlay.keepPlayingOnClose}
      onBeforeFinishClose={onBeforeFinishClose}
      onFinishClose={onLandedOnCard}
      onOpenUserProfile={handleOpenUserProfile}
      onPostDeleted={onImmediateDismiss}
      onAuthorBlocked={onImmediateDismiss}
    />
  );
}
