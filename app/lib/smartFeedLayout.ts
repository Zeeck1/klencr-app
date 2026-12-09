import { Spacing } from '../constants/theme';
import {
  computeSmartFeedMediaLayout,
  computeSmartFeedVideoMediaLayout,
  type SmartFeedMediaLayout,
} from './smartFeedMediaFrame';

/** iPad / tablet portrait and most landscape phones in landscape. */
export const SMART_FEED_TABLET_BREAKPOINT = 768;

/** Large iPad / desktop-class width. */
export const SMART_FEED_TABLET_WIDE_BREAKPOINT = 1024;

export const SMART_FEED_COMPACT_BREAKPOINT = 380;

/** Max card width on tablet so photo/video do not stretch edge-to-edge. */
export const SMART_FEED_TABLET_CARD_MAX_WIDTH = 600;

export const SMART_FEED_TABLET_CARD_MAX_WIDTH_WIDE = 680;

export const SMART_FEED_CARD_HORIZONTAL_INSET = Spacing.lg;

export type SmartFeedCardFrameLayout = {
  pageWidth: number;
  cardContentWidth: number;
  cardHorizontalInset: number;
  isTablet: boolean;
};

export function isSmartFeedTabletWidth(screenWidth: number): boolean {
  return screenWidth >= SMART_FEED_TABLET_BREAKPOINT;
}

/** Card width + side insets for Smart Feed carousel slides (phones vs tablets). */
export function resolveSmartFeedCardFrameLayout(screenWidth: number): SmartFeedCardFrameLayout {
  const pageWidth = screenWidth;

  if (!isSmartFeedTabletWidth(screenWidth)) {
    const cardHorizontalInset =
      screenWidth < SMART_FEED_COMPACT_BREAKPOINT ? Spacing.md : SMART_FEED_CARD_HORIZONTAL_INSET;
    return {
      pageWidth,
      cardContentWidth: screenWidth - cardHorizontalInset * 2,
      cardHorizontalInset,
      isTablet: false,
    };
  }

  const maxCardWidth =
    screenWidth >= SMART_FEED_TABLET_WIDE_BREAKPOINT
      ? SMART_FEED_TABLET_CARD_MAX_WIDTH_WIDE
      : SMART_FEED_TABLET_CARD_MAX_WIDTH;
  const minInset = SMART_FEED_CARD_HORIZONTAL_INSET;
  const cardContentWidth = Math.min(maxCardWidth, screenWidth - minInset * 2);
  const cardHorizontalInset = Math.max(minInset, Math.round((screenWidth - cardContentWidth) / 2));

  return {
    pageWidth,
    cardContentWidth,
    cardHorizontalInset,
    isTablet: true,
  };
}

/** Media frame inside a card — uses full card width on tablet (card is already capped). */
export function computeSmartFeedCardMediaLayout(
  cardContentWidth: number,
  variant: 'photo' | 'video' | 'default' = 'default',
): SmartFeedMediaLayout {
  if (variant === 'video') {
    return computeSmartFeedVideoMediaLayout(cardContentWidth);
  }
  const widthPercent = variant === 'photo' && isSmartFeedTabletWidth(cardContentWidth) ? 1 : 0.9;
  return computeSmartFeedMediaLayout(cardContentWidth, widthPercent);
}
