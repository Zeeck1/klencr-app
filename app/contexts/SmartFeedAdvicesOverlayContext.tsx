import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { AiAnswer } from '../types/database';
import type { AiModelName } from '../types/models';

export type SmartFeedAdvicesOverlayProps = {
  id: string;
  postId: string;
  adviceCount: number;
  aiAnswers?: AiAnswer[];
  initialTab?: 'advice' | 'ai_responses';
  initialModel?: AiModelName | null;
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  onUserPress?: (userId: string) => void;
  onClose: () => void;
  maxHeightRatio?: number;
};

type SmartFeedAdvicesOverlayContextValue = {
  mountOverlay: (props: SmartFeedAdvicesOverlayProps) => void;
  unmountOverlay: (id: string) => void;
};

const SmartFeedAdvicesOverlayContext = createContext<SmartFeedAdvicesOverlayContextValue | null>(
  null,
);

export function useSmartFeedAdvicesOverlayHost(): SmartFeedAdvicesOverlayContextValue | null {
  return useContext(SmartFeedAdvicesOverlayContext);
}

export function SmartFeedAdvicesOverlayProvider({
  children,
  renderOverlay,
}: {
  children: React.ReactNode;
  renderOverlay: (props: SmartFeedAdvicesOverlayProps) => React.ReactNode;
}) {
  const [active, setActive] = useState<SmartFeedAdvicesOverlayProps | null>(null);

  const mountOverlay = useCallback((next: SmartFeedAdvicesOverlayProps) => {
    setActive((prev) => {
      if (
        prev &&
        prev.id === next.id &&
        prev.postId === next.postId &&
        prev.adviceCount === next.adviceCount &&
        prev.aiAnswers === next.aiAnswers &&
        prev.initialTab === next.initialTab &&
        prev.initialModel === next.initialModel &&
        prev.blockSiblingPressRef === next.blockSiblingPressRef &&
        prev.onUserPress === next.onUserPress &&
        prev.onClose === next.onClose &&
        prev.maxHeightRatio === next.maxHeightRatio
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const unmountOverlay = useCallback((id: string) => {
    setActive((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const ctx = useMemo(
    () => ({ mountOverlay, unmountOverlay }),
    [mountOverlay, unmountOverlay],
  );

  return (
    <SmartFeedAdvicesOverlayContext.Provider value={ctx}>
      {children}
      {active ? renderOverlay(active) : null}
    </SmartFeedAdvicesOverlayContext.Provider>
  );
}
