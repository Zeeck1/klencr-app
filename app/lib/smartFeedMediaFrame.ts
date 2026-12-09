import { BorderRadius } from '../constants/theme';

export const SMART_FEED_MEDIA_BEZEL = 5;

/** Bottom corner radius for Smart Feed photo/video heroes (matches card shell). */
export const SMART_FEED_MEDIA_HERO_BOTTOM_RADIUS = BorderRadius.xl + 8;

const VIDEO_DEFAULT_ASPECT = 16 / 9;
const VIDEO_MIN_HEIGHT = 200;
const VIDEO_MAX_HEIGHT_RATIO = 0.72;

export const SMART_FEED_FRAME_WIDTH_PERCENT = 0.9;
export const SMART_FEED_VIDEO_FRAME_WIDTH_PERCENT = 0.95;

/** Minimum collapsed inner height when scrolling Smart Feed media. */
export const SMART_FEED_STICKY_MEDIA_MIN_INNER_PX = 108;
export const SMART_FEED_STICKY_MEDIA_MIN_INNER_RATIO = 0.32;

/** Max photo height in Smart Feed so caption and author stay visible below the image. */
export const SMART_FEED_PHOTO_MAX_HEIGHT_RATIO = 0.44;
export const SMART_FEED_PHOTO_MAX_HEIGHT_PX = 360;

/** Tablet photo cap — scales with card width when card is constrained. */
export const SMART_FEED_PHOTO_TABLET_MAX_HEIGHT_PX = 420;

export type SmartFeedPostMediaMetrics = {
  isVideo: boolean;
  innerWidth: number;
  maxInnerHeight: number;
  minInnerHeight: number;
  collapseDistance: number;
  maxOuterWidth: number;
  maxOuterHeight: number;
  minOuterHeight: number;
};

export function computeSmartFeedStickyHeights(maxInnerHeight: number): Pick<
  SmartFeedPostMediaMetrics,
  'minInnerHeight' | 'collapseDistance' | 'maxOuterHeight' | 'minOuterHeight'
> {
  const minInnerHeight = Math.max(
    SMART_FEED_STICKY_MEDIA_MIN_INNER_PX,
    Math.round(maxInnerHeight * SMART_FEED_STICKY_MEDIA_MIN_INNER_RATIO),
  );
  const collapseDistance = Math.max(0, maxInnerHeight - minInnerHeight);
  return {
    minInnerHeight,
    collapseDistance,
    maxOuterHeight: maxInnerHeight + SMART_FEED_MEDIA_BEZEL * 2,
    minOuterHeight: minInnerHeight + SMART_FEED_MEDIA_BEZEL * 2,
  };
}

/** Portrait hero height for Smart Feed video cards (full-bleed, no bezel). */
export function computeSmartFeedVideoHeroHeight(cardWidth: number, screenHeight?: number): number {
  const portraitCap = Math.round(Math.min(cardWidth * 1.14, cardWidth / 0.71));
  if (screenHeight == null || screenHeight < 768) return portraitCap;
  const tallScreenCap = Math.round(Math.min(screenHeight * 0.48, cardWidth * 1.22));
  return Math.min(portraitCap, tallScreenCap);
}

export function computeSmartFeedVideoHeroMetrics(
  cardWidth: number,
  screenHeight?: number,
): SmartFeedPostMediaMetrics {
  const maxInnerHeight = computeSmartFeedVideoHeroHeight(cardWidth, screenHeight);
  const minInnerHeight = Math.max(
    SMART_FEED_STICKY_MEDIA_MIN_INNER_PX,
    Math.round(maxInnerHeight * SMART_FEED_STICKY_MEDIA_MIN_INNER_RATIO),
  );
  const collapseDistance = Math.max(0, maxInnerHeight - minInnerHeight);
  return {
    isVideo: true,
    innerWidth: cardWidth,
    maxInnerHeight,
    minInnerHeight,
    collapseDistance,
    maxOuterWidth: cardWidth,
    maxOuterHeight: maxInnerHeight,
    minOuterHeight: minInnerHeight,
  };
}

/** Full-bleed photo hero — same viewport as video, no frame bezel. */
export function computeSmartFeedPhotoHeroMetrics(
  cardWidth: number,
  screenHeight?: number,
): SmartFeedPostMediaMetrics {
  return { ...computeSmartFeedVideoHeroMetrics(cardWidth, screenHeight), isVideo: false };
}

export function computeSmartFeedPostMediaMetrics(
  post: { video_url?: string | null; image_url?: string | null },
  screenWidth: number,
  screenHeight: number,
  imageNatural: { w: number; h: number } | null,
): SmartFeedPostMediaMetrics | null {
  const isVideo = Boolean(post.video_url);
  const hasImage = Boolean(post.image_url && !post.video_url);
  if (!isVideo && !hasImage) return null;

  const layout = isVideo
    ? computeSmartFeedVideoMediaLayout(screenWidth)
    : computeSmartFeedMediaLayout(screenWidth);

  const maxInnerHeight = isVideo
    ? computeSmartFeedVideoFrameHeight(screenHeight, layout.innerWidth)
    : computeFeedImageHeight(layout.innerWidth, screenHeight, imageNatural, true);

  if (maxInnerHeight <= 0) return null;

  const sticky = computeSmartFeedStickyHeights(maxInnerHeight);

  return {
    isVideo,
    innerWidth: layout.innerWidth,
    maxInnerHeight,
    ...sticky,
    maxOuterWidth: layout.outerWidth,
  };
}

export type SmartFeedMediaLayout = {
  outerWidth: number;
  innerWidth: number;
};

/** Smart Feed frame width; defaults to 90% for images, 95% for video via separate helper. */
export function computeSmartFeedMediaLayout(
  screenWidth: number,
  widthPercent: number = SMART_FEED_FRAME_WIDTH_PERCENT,
): SmartFeedMediaLayout {
  const outerWidth = Math.round(screenWidth * widthPercent);
  const innerWidth = Math.max(1, outerWidth - SMART_FEED_MEDIA_BEZEL * 2);
  return { outerWidth, innerWidth };
}

export function computeSmartFeedVideoMediaLayout(screenWidth: number): SmartFeedMediaLayout {
  return computeSmartFeedMediaLayout(screenWidth, SMART_FEED_VIDEO_FRAME_WIDTH_PERCENT);
}

/** Tall fixed viewport for Smart Feed video — filled edge-to-edge with cover. */
export function computeSmartFeedVideoFrameHeight(screenHeight: number, cardWidth?: number): number {
  const base = Math.round(Math.min(580, Math.max(340, screenHeight * 0.52)));
  if (cardWidth == null || cardWidth <= 0) return base;
  const tabletCap = Math.round(Math.min(cardWidth * 1.08, 520));
  return screenHeight >= 768 ? Math.min(base, tabletCap) : base;
}

/** Same height rule as `PostVideoPlayer` on the home feed. */
export function computeFeedVideoPlayerHeight(containerWidth: number): number {
  if (containerWidth <= 0) return VIDEO_MIN_HEIGHT;
  return Math.min(
    Math.max(containerWidth / VIDEO_DEFAULT_ASPECT, VIDEO_MIN_HEIGHT),
    containerWidth * VIDEO_MAX_HEIGHT_RATIO,
  );
}

/** Same height rule as home-feed images in `PostCard`. */
export function computeFeedImageHeight(
  containerWidth: number,
  windowHeight: number,
  imageNatural: { w: number; h: number } | null,
  hasImage: boolean,
): number {
  if (!hasImage) return 0;
  const maxH = windowHeight * 0.85;

  if (containerWidth > 0 && (!imageNatural || imageNatural.w <= 0)) {
    const est = containerWidth * 0.75;
    return Math.min(Math.max(est, 120), windowHeight * 0.5);
  }
  if (!imageNatural || imageNatural.w <= 0) {
    return Math.min(260, windowHeight * 0.35) || 200;
  }
  if (containerWidth <= 0) {
    return Math.min(260, windowHeight * 0.35) || 200;
  }
  const naturalH = (containerWidth / imageNatural.w) * imageNatural.h;
  return Math.min(Math.max(naturalH, 96), maxH);
}

/** Photo height for inline Smart Feed cards — capped so text content is never pushed off-screen. */
export function computeSmartFeedPhotoHeight(
  containerWidth: number,
  windowHeight: number,
  imageNatural: { w: number; h: number } | null,
): number {
  const uncapped = computeFeedImageHeight(containerWidth, windowHeight, imageNatural, true);
  if (uncapped <= 0) return 0;
  const isTablet = windowHeight >= 768 || containerWidth >= 520;
  const cap = Math.min(
    Math.round(windowHeight * SMART_FEED_PHOTO_MAX_HEIGHT_RATIO),
    isTablet
      ? Math.min(
        SMART_FEED_PHOTO_TABLET_MAX_HEIGHT_PX,
        Math.round(containerWidth * 0.72),
      )
      : SMART_FEED_PHOTO_MAX_HEIGHT_PX,
  );
  return Math.min(uncapped, cap);
}
