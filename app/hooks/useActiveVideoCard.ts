import { useEffect, useRef, useState } from 'react';
import { AppState, Dimensions, type View } from 'react-native';
import {
  getActiveVideoId,
  reportVideoVisibility,
  subscribeActiveVideo,
  unregisterVideo,
} from '../lib/activeVideoCoordinator';

type Options = {
  enabled?: boolean;
  /** Poll interval in ms. Default 80. */
  intervalMs?: number;
};

/**
 * Viewport-based autoplay for a video card inside a scrolling list.
 *
 * Measures how visible the card is, reports it to the shared coordinator, and
 * returns `true` only when this card is the single active (most-visible,
 * most-centered) video — so just one clip plays at a time
 */
export function useActiveVideoCard(
  ref: React.RefObject<View | null>,
  id: string,
  { enabled = true, intervalMs = 320 }: Options = {},
) {
  const [isActive, setIsActive] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    if (!enabled) {
      unregisterVideo(id);
      setIsActive(false);
      return () => {
        mountedRef.current = false;
      };
    }

    const measure = () => {
      if (AppState.currentState !== 'active') return;
      const node = ref.current;
      if (!node) return;
      node.measureInWindow((x, y, width, height) => {
        if (!mountedRef.current) return;
        if (width <= 0 || height <= 0) {
          reportVideoVisibility(id, { ratio: 0, centerDistance: Number.MAX_SAFE_INTEGER });
          return;
        }

        const { height: windowHeight } = Dimensions.get('window');
        const visibleTop = Math.max(0, y);
        const visibleBottom = Math.min(windowHeight, y + height);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);
        const ratio = height > 0 ? visibleHeight / height : 0;

        const cardCenter = y + height / 2;
        const centerDistance = Math.abs(cardCenter - windowHeight / 2);

        reportVideoVisibility(id, { ratio, centerDistance });
      });
    };

    const sync = () => setIsActive(getActiveVideoId() === id);
    const unsub = subscribeActiveVideo(() => {
      if (mountedRef.current) sync();
    });

    measure();
    sync();
    const raf = requestAnimationFrame(measure);
    const interval = setInterval(measure, intervalMs);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') measure();
      else reportVideoVisibility(id, { ratio: 0, centerDistance: Number.MAX_SAFE_INTEGER });
    });

    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(raf);
      clearInterval(interval);
      appStateSub.remove();
      unsub();
      unregisterVideo(id);
    };
  }, [enabled, id, intervalMs, ref]);

  return isActive;
}
