import React, { useCallback, useEffect, useMemo, useState, useRef, memo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Pressable,
  useWindowDimensions,
  Alert,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CachedImageViewer,
  makeImageViewerHeader,
  makeImageViewerReactionFooter,
} from './ImageViewerSafeHeader';
import { AnswerCard } from './AnswerCard';
import { ReactionBar } from './ReactionBar';
import { ReactorStack } from './ReactorStack';
import { useTheme } from '../contexts/ThemeContext';
import { useVideoAutoPlay } from '../contexts/VideoAutoPlayContext';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import type { QuestionWithAnswers, ReactionCounts } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import { AI_MODEL_ORDER } from '../types/models';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { formatDistanceToNow } from 'date-fns';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  setPostReactionsHidden,
  getReactionCounts,
} from '../lib/api';
import { confirmDeleteOwnPost } from '../lib/postActions';
import { useSmartFeedAuthorFollow } from '../hooks/useSmartFeedAuthorFollow';
import { usePostModerationActions } from '../hooks/usePostModerationActions';
import { useIsFocused } from '@react-navigation/native';
import { useActiveVideoCard } from '../hooks/useActiveVideoCard';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit, textLikelyOverflows } from '../lib/textOverflow';
import { composeQuestionTextStyle } from '../lib/multilingualText';
import { SurprisedPostTab } from './SurprisedPostTab';
import { LeaderboardRankPill, PostTagsRow } from './LeaderboardRankPill';
import { PremiumBlueMark } from './PremiumBlueMark';
import { YouMark } from './YouMark';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { PostVideoPlayer } from './PostVideoPlayer';
import { ExpandableTextSection } from './ExpandableTextSection';
import { SmartFeedMediaFrame } from './SmartFeedMediaFrame';
import { SmartFeedAiResponses } from './SmartFeedAiResponses';
import { SmartFeedVideoMeta } from './SmartFeedVideoMeta';
import { SmartFeedMediaEngagement } from './SmartFeedMediaEngagement';
import { SmartFeedAdvicesSheet } from './SmartFeedAdvicesSheet';
import { SmartFeedAdviceToggle } from './SmartFeedAdviceToggle';
import { SmartFeedAuthorRow } from './SmartFeedAuthorRow';
import { SavePostButton } from './SavePostButton';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import Svg, { Defs, Line, LinearGradient, Stop } from 'react-native-svg';
import type { SmartFeedMediaLayout } from '../lib/smartFeedMediaFrame';
import {
  computeFeedImageHeight,
  computeSmartFeedPhotoHeight,
  computeSmartFeedVideoFrameHeight,
  computeSmartFeedVideoMediaLayout,
} from '../lib/smartFeedMediaFrame';

function isMediaPlaceholderText(text: string): boolean {
  return text === '(Image analysis)' || text === '(Video analysis)';
}

interface PostCardProps {
  post: QuestionWithAnswers;
  onPress?: () => void;
  /** Stable handler for list performance (avoids new `onPress` closures per row). */
  onPostPressId?: (postId: string) => void;
  onUserPress?: (userId: string) => void;
  /** When set and it matches `post.user_id`, a “You” label is shown (e.g. home feed). */
  viewerUserId?: string | null;
  /** When set (e.g. 97), card is this % of parent width and centered; omit for default side margins. */
  maxWidthPercent?: number;
  /** Called after the user confirms deletion of their own post (feed can drop it from state). */
  onDeleted?: (postId: string) => void;
  /** Called after blocking the post author (feed can drop their posts). */
  onAuthorBlocked?: (authorId: string) => void;
  /** When false, playback pauses (e.g. scrolled off screen). Smart Feed passes this; default cards detect viewport internally. */
  isVideoActive?: boolean;
  /** Global leaderboard podium rank (public posts), when this post is in the top 3. */
  leaderboardRank?: LeaderboardRank;
  /** Called when any AI answer tile is expanded or collapsed (expanded=true/false). */
  onAnswerToggle?: (postId: string, expanded: boolean) => void;
  /**
   * Called when the user taps the video area (play button or tap-while-playing).
   * positionMs is the current playback position (0 when auto-play is off).
   */
  onVideoTapId?: (postId: string, positionMs: number) => void;
  /** Called when the viewer saves or unsaves this post. */
  onSavedChange?: (postId: string, saved: boolean) => void;
  /** Full-bleed slide layout for Smart Feed (no card chrome). */
  variant?: 'default' | 'smartSlide';
  /** Smart Feed frame width; height is derived from media like the home feed. */
  mediaLayout?: SmartFeedMediaLayout;
  /** Sticky collapsible media is rendered by SmartFeedSlide. */
  smartSlideHideMedia?: boolean;
  /** Video hero layout — author/question live in SmartFeedVideoMeta; card shows AI + user meta. */
  smartSlideVideoContent?: boolean;
  /** Photo hero layout — same scroll content as video (AI + meta + advices). */
  smartSlidePhotoContent?: boolean;
  openPostMenuRef?: React.MutableRefObject<(() => void) | null>;
  /** Smart Feed: allows parent slide gestures (e.g. scrolling down past card bottom) to open advices. */
  openAdvicesRef?: React.MutableRefObject<(() => void) | null>;
  /** Smart Feed scroll content root — used to measure section offsets. */
  smartSlideScrollContentRef?: React.RefObject<View | null>;
  /** Smart Feed: scroll the slide content to a section Y offset within scroll content. */
  onScrollToSection?: (anchorY: number) => void;
  /** Smart Feed: scroll back to the default top position. */
  onResetScroll?: () => void;
  /** Smart Feed text: quad grid view is active for this post's chunk. */
  smartSlideTextQuadActive?: boolean;
  /** Smart Feed text: toggle between single card and 4-up grid. */
  onToggleTextQuad?: () => void;
  /** Smart Feed text card shrink-wraps — show full question body; outer slide scrolls if needed. */
  smartFeedContentSized?: boolean;
  /** Text card: AI panel or advices opened — parent should use top-aligned layout instead of center. */
  onSmartFeedExpandedChange?: (expanded: boolean) => void;
  /** Smart Feed card content width (tablet-capped); used for video frame layout. */
  smartFeedCardWidth?: number;
  /** Own posts: open full insights screen for this post. */
  onOpenInsights?: (postId: string) => void;
}

const FEED_QUESTION_COLLAPSED_LINES = 4;

function PostContentAiDivider({ postId, primary, primaryLight }: { postId: string; primary: string; primaryLight: string }) {
  const gradientId = `post-content-ai-divider-${postId}`;
  return (
    <View style={styles.contentAiDivider} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height={3} viewBox="0 0 100 3" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={primary} stopOpacity="0" />
            <Stop offset="0.18" stopColor={primary} stopOpacity="0.1" />
            <Stop offset="0.5" stopColor={primaryLight} stopOpacity="0.42" />
            <Stop offset="0.82" stopColor={primary} stopOpacity="0.1" />
            <Stop offset="1" stopColor={primary} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Line
          x1="0"
          y1="1.5"
          x2="100"
          y2="1.5"
          stroke={`url(#${gradientId})`}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

function PostCardComponent({
  post,
  onPress,
  onPostPressId,
  onUserPress,
  viewerUserId,
  maxWidthPercent,
  onDeleted,
  onAuthorBlocked,
  onSavedChange,
  isVideoActive = false,
  leaderboardRank,
  onAnswerToggle,
  onVideoTapId,
  variant = 'default',
  mediaLayout,
  smartSlideHideMedia = false,
  smartSlideVideoContent = false,
  smartSlidePhotoContent = false,
  openPostMenuRef,
  openAdvicesRef,
  smartSlideScrollContentRef,
  onScrollToSection,
  onResetScroll,
  smartSlideTextQuadActive = false,
  onToggleTextQuad,
  smartFeedContentSized = false,
  onSmartFeedExpandedChange,
  smartFeedCardWidth,
  onOpenInsights,
}: PostCardProps) {
  const { colors, isDark } = useTheme();
  const { autoPlayVideo } = useVideoAutoPlay();
  const isSmartSlide = variant === 'smartSlide';
  const isScreenFocused = useIsFocused();
  const videoViewportRef = useRef<View>(null);
  const videoInViewport = useActiveVideoCard(videoViewportRef, post.id, {
    enabled: Boolean(post.video_url) && !isSmartSlide && isScreenFocused,
  });
  const resolvedVideoActive = isSmartSlide
    ? isVideoActive
    : isScreenFocused && videoInViewport;
  const smartVideoAutoPlay = isSmartSlide ? true : autoPlayVideo;
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [feedImageWidth, setFeedImageWidth] = useState(0);
  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const [reactionsHidden, setReactionsHidden] = useState<boolean>(!!post.reactions_hidden);
  const [menuBusy, setMenuBusy] = useState(false);
  const [localReactionCounts, setLocalReactionCounts] = useState<ReactionCounts>(post.reaction_counts);
  const liveCommentCount = useLiveCommentCount(post.id, post.comment_count);
  const { following, followBusy, canToggleFollow, onToggleFollow } = useSmartFeedAuthorFollow(
    post,
    viewerUserId,
  );
  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [imageViewerVisible, setImageViewerVisible] = useState(false);
  /** Intrinsic pixel size from the loaded asset. */
  const [imageNatural, setImageNatural] = useState<{ w: number; h: number } | null>(null);
  const [questionExpanded, setQuestionExpanded] = useState(false);
  const [questionHasOverflow, setQuestionHasOverflow] = useState(false);
  const [advicesOpen, setAdvicesOpen] = useState(false);
  const [aiResponseOpen, setAiResponseOpen] = useState(false);
  const feedImageWidthRef = useRef(0);
  const blockCardPressRef = useRef(false);
  const aiPanelAnchorRef = useRef<View>(null);
  const aiScrollDoneRef = useRef(false);
  const aiScrollSessionRef = useRef(0);
  const smartFeedSectionWasOpenRef = useRef(false);

  useEffect(() => {
    setAdvicesOpen(false);
    setAiResponseOpen(false);
    aiScrollDoneRef.current = false;
    aiScrollSessionRef.current = 0;
    smartFeedSectionWasOpenRef.current = false;
  }, [post.id]);

  const measureAndScrollToAnchor = useCallback(
    (
      anchorRef: React.RefObject<View | null>,
      session: number,
      sessionRef: React.MutableRefObject<number>,
      doneRef: React.MutableRefObject<boolean>,
    ) => {
      if (session !== sessionRef.current || doneRef.current) return;

      const anchor = anchorRef.current;
      const content = smartSlideScrollContentRef?.current;
      if (!anchor || !content || !onScrollToSection) return;

      const applyScroll = (y: number) => {
        if (session !== sessionRef.current || doneRef.current) return;
        onScrollToSection(y);
        doneRef.current = true;
      };

      anchor.measureLayout(
        content,
        (_x, y) => applyScroll(y),
        () => {
          anchor.measure((_fx, _fy, _w, _h, _px, anchorPageY) => {
            content.measure((_cfx, _cfy, _cw, _ch, _cpx, contentPageY) => {
              applyScroll(anchorPageY - contentPageY);
            });
          });
        },
      );
    },
    [onScrollToSection, smartSlideScrollContentRef],
  );

  const scheduleScrollToAnchor = useCallback(
    (
      anchorRef: React.RefObject<View | null>,
      sessionRef: React.MutableRefObject<number>,
      doneRef: React.MutableRefObject<boolean>,
    ) => {
      doneRef.current = false;
      const session = ++sessionRef.current;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      let cancelled = false;

      const tryScroll = () => {
        if (cancelled) return;
        measureAndScrollToAnchor(anchorRef, session, sessionRef, doneRef);
      };

      const frame = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          tryScroll();
          if (!doneRef.current) {
            fallbackTimer = setTimeout(tryScroll, 180);
          }
        });
      });

      return () => {
        cancelled = true;
        cancelAnimationFrame(frame);
        if (fallbackTimer) clearTimeout(fallbackTimer);
      };
    },
    [measureAndScrollToAnchor],
  );

  useEffect(() => {
    if (variant !== 'smartSlide' || !onResetScroll) return;

    if (aiResponseOpen) {
      smartFeedSectionWasOpenRef.current = true;
      return;
    }

    if (!smartFeedSectionWasOpenRef.current) return;
    smartFeedSectionWasOpenRef.current = false;

    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        onResetScroll();
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [aiResponseOpen, onResetScroll, variant]);

  const handleAiModelSelected = useCallback(() => {
    if (variant !== 'smartSlide') return;
    scheduleScrollToAnchor(aiPanelAnchorRef, aiScrollSessionRef, aiScrollDoneRef);
  }, [variant, scheduleScrollToAnchor]);

  useEffect(() => {
    if (variant !== 'smartSlide' || !smartFeedContentSized) return;
    onSmartFeedExpandedChange?.(aiResponseOpen);
  }, [variant, smartFeedContentSized, aiResponseOpen, onSmartFeedExpandedChange]);

  useEffect(() => {
    if (!openPostMenuRef) return;
    openPostMenuRef.current = () => setPostMenuVisible(true);
    return () => {
      openPostMenuRef.current = null;
    };
  }, [openPostMenuRef]);

  useEffect(() => {
    if (!openAdvicesRef) return;
    openAdvicesRef.current = () => setAdvicesOpen(true);
    return () => {
      openAdvicesRef.current = null;
    };
  }, [openAdvicesRef]);

  const onFeedImageLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w <= 0) return;
    if (Math.abs(w - feedImageWidthRef.current) < 0.5) return;
    feedImageWidthRef.current = w;
    setFeedImageWidth(w);
  }, []);

  const onFeedImageLoad = useCallback(
    (ev: { source?: { width?: number; height?: number } }) => {
      const w = ev.source?.width;
      const h = ev.source?.height;
      if (typeof w !== 'number' || typeof h !== 'number' || w <= 0 || h <= 0) return;
      setImageNatural((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    },
    [],
  );

  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setImageViewerVisible(false)),
    [],
  );

  /**
   * Reaction bar shown as the footer of the full-screen image viewer so users
   * can react without leaving the image. Mirrors the behaviour on
   * Smart Feed cards are self-contained; parent may ignore card press.
   */
  const ImageViewerFooter = useMemo(
    () =>
      makeImageViewerReactionFooter({
        postId: post.id,
        counts: localReactionCounts,
        userReaction: post.user_reaction,
        aiAnswers: post.ai_answers,
        adviceCount: liveCommentCount,
        onUserPress,
        onReactionChange: () => {
          void (async () => {
            try {
              const fresh = await getReactionCounts(post.id);
              setLocalReactionCounts(fresh);
              setReactorRefreshKey((k) => k + 1);
            } catch {
              // best-effort refresh
            }
          })();
        },
      }),
    [post.id, post.ai_answers, liveCommentCount, post.user_reaction, localReactionCounts, onUserPress],
  );

  useEffect(() => {
    feedImageWidthRef.current = 0;
    setFeedImageWidth(0);
    setImageNatural(null);
    setImageViewerVisible(false);
  }, [post.id, post.image_url]);

  useEffect(() => {
    setPostMenuVisible(false);
  }, [post.id]);

  const followTargetId = post.user?.id;
  const openProfile = useCallback(() => {
    if (followTargetId) onUserPress?.(followTargetId);
  }, [followTargetId, onUserPress]);

  const sortedAnswers = useMemo(
    () => AI_MODEL_ORDER.map((m) => post.ai_answers.find((a) => a.model_name === m)).filter(Boolean),
    [post.ai_answers],
  );
  const decodedQuestion = useMemo(
    () => normalizeTextContent(decodeHtmlEntities(post.question_text)),
    [post.question_text],
  );
  const smartQuestionExpandable = useMemo(
    () =>
      questionHasOverflow ||
      questionExpanded ||
      textLikelyOverflows(decodedQuestion, FEED_QUESTION_COLLAPSED_LINES),
    [questionHasOverflow, questionExpanded, decodedQuestion],
  );
  const smartQuestionTextStyle = useMemo(
    () => composeQuestionTextStyle({ color: colors.text, marginBottom: 0 }),
    [colors.text],
  );
  const showYouMark = Boolean(viewerUserId && post.user_id === viewerUserId);
  const visibility = post.visibility ?? 'public';

  /** Full image in feed: natural aspect ratio, capped so very tall images don’t endless-scroll the feed. */
  const feedImageHeight = useMemo(() => {
    if (!post.image_url) return 0;
    const maxH = windowHeight * 0.85;
    if (feedImageWidth > 0 && (!imageNatural || imageNatural.w <= 0)) {
      // 4:3 estimate while the image decodes — avoids a big jump from a fixed 260px bar
      const est = feedImageWidth * 0.75;
      return Math.min(Math.max(est, 120), windowHeight * 0.5);
    }
    if (!imageNatural || imageNatural.w <= 0) {
      return Math.min(260, windowHeight * 0.35) || 200;
    }
    if (feedImageWidth <= 0) {
      return Math.min(260, windowHeight * 0.35) || 200;
    }
    const naturalH = (feedImageWidth / imageNatural.w) * imageNatural.h;
    return Math.min(Math.max(naturalH, 96), maxH);
  }, [post.image_url, imageNatural, feedImageWidth, windowHeight]);

  const closePostMenu = useCallback(() => setPostMenuVisible(false), []);

  const {
    handleCopyLink,
    handleReport,
    handleBlock,
    canBlock,
  } = usePostModerationActions({
    postId: post.id,
    authorId: post.user_id,
    authorDisplayName: post.user?.display_name,
    onMenuClose: closePostMenu,
    onAuthorBlocked,
  });

  const handleCardPress = useCallback(() => {
    if (blockCardPressRef.current) return;
    if (onPostPressId) onPostPressId(post.id);
    else onPress?.();
  }, [onPostPressId, onPress, post.id]);

  const handleVideoTap = useCallback(
    (positionMs: number) => {
      onVideoTapId?.(post.id, positionMs);
    },
    [onVideoTapId, post.id],
  );

  useEffect(() => {
    setReactionsHidden(!!post.reactions_hidden);
    setLocalReactionCounts(post.reaction_counts);
    setQuestionExpanded(false);
    setQuestionHasOverflow(textLikelyOverflows(decodedQuestion, FEED_QUESTION_COLLAPSED_LINES));
  }, [post.id, post.reactions_hidden, post.reaction_counts, decodedQuestion]);

  const [reactorRefreshKey, setReactorRefreshKey] = useState(0);
  const handleReactionChanged = useCallback(async () => {
    setReactorRefreshKey((k) => k + 1);
    try {
      const next = await getReactionCounts(post.id);
      setLocalReactionCounts(next);
    } catch {
      /* non-fatal — ReactionBar already updates its own counts optimistically */
    }
  }, [post.id]);

  const reactorTotal =
    localReactionCounts.funny + localReactionCounts.smart + localReactionCounts.god;
  const shouldShowReactors = reactorTotal > 0 && (!reactionsHidden || isOwnPost);

  const handleDeletePost = useCallback(() => {
    confirmDeleteOwnPost(post.id, {
      onCloseMenu: closePostMenu,
      onDeleted,
    });
  }, [closePostMenu, post.id, onDeleted]);

  const handleToggleReactorsHidden = useCallback(async () => {
    const next = !reactionsHidden;
    closePostMenu();
    setReactionsHidden(next);
    setMenuBusy(true);
    try {
      await setPostReactionsHidden(post.id, next);
    } catch (err) {
      setReactionsHidden(!next);
      console.error('Toggle reactions visibility error:', err);
      Alert.alert('Could not update', 'Please try again.');
    } finally {
      setMenuBusy(false);
    }
  }, [reactionsHidden, post.id, closePostMenu]);

  const showSurprised =
    post.is_surprised &&
    (!isMediaPlaceholderText(post.question_text) || post.image_url || post.video_url);
  const isSmartSlideVideoContent = isSmartSlide && smartSlideVideoContent;
  const isSmartSlidePhotoContent = isSmartSlide && smartSlidePhotoContent;
  const isSmartSlideMediaScrollContent = isSmartSlideVideoContent || isSmartSlidePhotoContent;
  const mediaBorderRadius = isSmartSlide ? BorderRadius.md : BorderRadius.lg;
  const hasSmartMedia = Boolean(post.video_url || (post.image_url && !post.video_url));
  const isSmartSlideTextOnly =
    isSmartSlide && !isSmartSlideMediaScrollContent && !hasSmartMedia;
  const isSmartSlidePhoto =
    isSmartSlide && !isSmartSlideMediaScrollContent && Boolean(post.image_url && !post.video_url);
  const isSmartSlideFeedContent = isSmartSlideTextOnly || isSmartSlidePhoto;

  const smartVideoLayout = useMemo(
    () => computeSmartFeedVideoMediaLayout(smartFeedCardWidth ?? windowWidth),
    [smartFeedCardWidth, windowWidth],
  );
  const smartFrameLayout = post.video_url ? smartVideoLayout : mediaLayout;

  const smartFeedContentHeight = useMemo(() => {
    if (!isSmartSlide || !smartFrameLayout) return 0;
    if (post.video_url) {
      return computeSmartFeedVideoFrameHeight(windowHeight);
    }
    if (post.image_url) {
      return computeSmartFeedPhotoHeight(
        smartFrameLayout.innerWidth,
        windowHeight,
        imageNatural,
      );
    }
    return 0;
  }, [
    isSmartSlide,
    smartFrameLayout,
    post.video_url,
    post.image_url,
    windowHeight,
    imageNatural,
  ]);

  const smartMediaInner = (
    <>
      {post.video_url ? (
        <PostVideoPlayer
          videoUrl={post.video_url}
          videoThumbnailUrl={post.video_thumbnail_url}
          durationSec={post.video_duration_sec}
          isActive={resolvedVideoActive}
          autoPlayEnabled={smartVideoAutoPlay}
          fixedFrame={
            smartFrameLayout
              ? { width: smartFrameLayout.innerWidth, height: smartFeedContentHeight }
              : undefined
          }
          embeddedInFrame
          fillFrame
          borderRadius={mediaBorderRadius}
          onVideoTap={handleVideoTap}
        />
      ) : null}

      {post.image_url && !post.video_url ? (
        <View
          style={[
            styles.imageWrap,
            styles.smartFeedImageInFrame,
            {
              width: smartFrameLayout?.innerWidth ?? '100%',
              height: smartFeedContentHeight,
            },
          ]}
          collapsable={false}
        >
          <TouchableOpacity
            onPress={() => setImageViewerVisible(true)}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel="View full image"
            style={[
              styles.feedImageTouchable,
              {
                height: '100%',
                backgroundColor: colors.borderLight,
                borderRadius: mediaBorderRadius,
              },
            ]}
          >
            <Image
              source={{ uri: post.image_url }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              contentPosition="center"
              cachePolicy="memory-disk"
              transition={0}
              recyclingKey={post.id}
              accessibilityIgnoresInvertColors
              onLoad={onFeedImageLoad}
            />
          </TouchableOpacity>
          <View style={[styles.visionBadge, styles.smartVisionBadge, {
            backgroundColor: isDark ? 'rgba(16,16,24,0.78)' : 'rgba(255,255,255,0.94)',
            borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.98)',
          }]}>
            <Ionicons name="eye-outline" size={12} color={colors.warning} />
            <Text style={[styles.visionBadgeText, { color: colors.text }]}>AI Vision</Text>
          </View>
        </View>
      ) : null}
    </>
  );

  const mediaBlock = isSmartSlide && smartFrameLayout && hasSmartMedia && smartFeedContentHeight > 0 ? (
    <SmartFeedMediaFrame
      contentWidth={smartFrameLayout.innerWidth}
      contentHeight={smartFeedContentHeight}
      colors={colors}
    >
      {smartMediaInner}
    </SmartFeedMediaFrame>
  ) : (
    <>
      {post.video_url ? (
        <PostVideoPlayer
          videoUrl={post.video_url}
          videoThumbnailUrl={post.video_thumbnail_url}
          durationSec={post.video_duration_sec}
          isActive={resolvedVideoActive}
          autoPlayEnabled={smartVideoAutoPlay}
          borderRadius={mediaBorderRadius}
          onVideoTap={handleVideoTap}
        />
      ) : null}

      {post.image_url && !post.video_url ? (
        <View style={styles.imageWrap} onLayout={onFeedImageLayout} collapsable={false}>
          <TouchableOpacity
            onPress={() => setImageViewerVisible(true)}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel="View full image"
            style={[
              styles.feedImageTouchable,
              {
                height: feedImageHeight,
                backgroundColor: colors.borderLight,
                borderRadius: mediaBorderRadius,
              },
            ]}
          >
            <Image
              source={{ uri: post.image_url }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              contentPosition="center"
              cachePolicy="memory-disk"
              transition={0}
              recyclingKey={post.id}
              accessibilityIgnoresInvertColors
              onLoad={onFeedImageLoad}
            />
          </TouchableOpacity>
          <View style={[styles.visionBadge, { backgroundColor: colors.warning }]}>
            <Ionicons name="eye-outline" size={12} color={colors.white} />
            <Text style={[styles.visionBadgeText, { color: colors.white }]}>AI Vision</Text>
          </View>
        </View>
      ) : null}
    </>
  );

  const showSmartQuestionText = !isMediaPlaceholderText(post.question_text);
  const smartFeedAiBlock =
    isSmartSlide && sortedAnswers.length > 0 ? (
      <SmartFeedAiResponses
        postId={post.id}
        answers={post.ai_answers}
        blockSiblingPressRef={blockCardPressRef}
        panelAnchorRef={aiPanelAnchorRef}
        onModelSelected={handleAiModelSelected}
        onAnswerToggle={(expanded) => {
          setAiResponseOpen(expanded);
          onAnswerToggle?.(post.id, expanded);
        }}
        showBottomDivider={
          isSmartSlideTextOnly ||
          isSmartSlideMediaScrollContent ||
          (hasSmartMedia && !isSmartSlideMediaScrollContent)
        }
      />
    ) : null;

  const toggleAdvices = useCallback(() => {
    setAdvicesOpen((open) => !open);
  }, []);

  const closeAdvices = useCallback(() => {
    setAdvicesOpen(false);
  }, []);

  const handleSavedChange = useCallback(
    (saved: boolean) => {
      onSavedChange?.(post.id, saved);
    },
    [onSavedChange, post.id],
  );

  const showSmartMediaEngagement = isSmartSlide && hasSmartMedia;
  const showDefaultEngagement = !isSmartSlide;

  const postEngagementFooter = (
    <>
      <View
        style={[
          styles.footer,
          showSmartMediaEngagement ? styles.footerSmartBelowMedia : null,
          { borderTopColor: colors.borderLight },
        ]}
      >
        {!isSmartSlide ? (
          <ReactionBar
            postId={post.id}
            counts={localReactionCounts}
            userReaction={post.user_reaction}
            onReactionChange={handleReactionChanged}
          />
        ) : null}
        {viewerUserId ? (
          <SavePostButton
            postId={post.id}
            saved={!!post.user_saved}
            onSavedChange={handleSavedChange}
            size="sm"
          />
        ) : null}
        <View style={styles.commentHint}>
          <Ionicons name="chatbubble-outline" size={17} color={colors.textTertiary} />
          <Text style={[styles.commentCount, { color: colors.textSecondary }]}>{liveCommentCount}</Text>
        </View>
      </View>

      {!isSmartSlide && shouldShowReactors ? (
        <View style={styles.reactorRow}>
          <ReactorStack
            postId={post.id}
            totalCount={reactorTotal}
            refreshKey={reactorRefreshKey}
            onUserPress={onUserPress}
            showReactionBadge
          />
        </View>
      ) : null}
    </>
  );

  return (
    <Pressable
      ref={!isSmartSlide && post.video_url ? videoViewportRef : undefined}
      onPress={handleCardPress}
      style={({ pressed }) => [
        styles.card,
        isSmartSlide ? styles.cardSmartSlide : null,
        !isSmartSlide && maxWidthPercent != null
          ? { width: `${maxWidthPercent}%`, alignSelf: 'center' }
          : !isSmartSlide
            ? styles.cardMarginHorizontal
            : null,
        {
          backgroundColor: colors.surface,
          borderColor: isSmartSlide ? 'transparent' : colors.borderLight,
          shadowColor: colors.black,
        },
        !isSmartSlide && pressed ? { opacity: 0.88 } : null,
      ]}
    >
      {isSmartSlide && !smartSlideHideMedia ? mediaBlock : null}

      {isSmartSlideTextOnly ? (
        <View style={[styles.smartSlideBody, styles.smartSlideTextBody]}>
          {showSmartQuestionText ? (
            <View
              style={[
                styles.smartTextHero,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.primary + '0c',
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : colors.primary + '28',
                },
              ]}
            >
              <View style={styles.smartTextHeroTopRow}>
                <View style={styles.smartTextHeroTopLeft}>
                  {onToggleTextQuad ? (
                    <TouchableOpacity
                      onPress={onToggleTextQuad}
                      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        smartSlideTextQuadActive ? 'Show single post view' : 'Show four posts grid view'
                      }
                      style={[
                        styles.smartTextGridToggle,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.primary + '14',
                        },
                      ]}
                    >
                      <Ionicons
                        name={smartSlideTextQuadActive ? 'albums-outline' : 'grid-outline'}
                        size={16}
                        color={colors.primary}
                      />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <View style={styles.smartTextHeroTopActions}>
                  <TouchableOpacity
                    onPress={() => setPostMenuVisible(true)}
                    hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel="Post options"
                    style={styles.smartTextHeroMenuDot}
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              </View>
              {showSurprised ? (
                <View style={styles.smartTextSurprisedWrap}>
                  <SurprisedPostTab noOuterMargin />
                </View>
              ) : null}
              <ExpandableTextSection
                expandable={smartQuestionExpandable}
                expanded={questionExpanded}
                onToggle={() => setQuestionExpanded((v) => !v)}
                blockSiblingPressRef={blockCardPressRef}
                pressTarget="text"
                linkContainerStyle={styles.smartTextQuestionBody}
                linkStyle={{
                  fontSize: FontSize.sm,
                  fontWeight: '700',
                  color: colors.primary,
                  marginTop: Spacing.sm,
                }}
              >
                <QuestionBodyWithHashtags
                  text={decodedQuestion}
                  style={smartQuestionTextStyle}
                  numberOfLines={questionExpanded ? undefined : FEED_QUESTION_COLLAPSED_LINES}
                  onTextLayout={(e) => {
                    if (questionExpanded) return;
                    if (textExceedsLineLimit(e, decodedQuestion, FEED_QUESTION_COLLAPSED_LINES)) {
                      setQuestionHasOverflow(true);
                    }
                  }}
                />
              </ExpandableTextSection>
              <View style={styles.smartTextPostActions}>
                <View style={styles.smartTextReactionsBlock}>
                  <ReactionBar
                    postId={post.id}
                    counts={localReactionCounts}
                    userReaction={post.user_reaction}
                    onReactionChange={handleReactionChanged}
                    variant="compact"
                  />
                </View>
                <View style={styles.smartTextPostActionsRight}>
                  <SavePostButton
                    postId={post.id}
                    saved={!!post.user_saved}
                    onSavedChange={handleSavedChange}
                    disabled={!viewerUserId}
                    size="md"
                    showAddedToast
                  />
                  <SmartFeedAdviceToggle
                    adviceCount={liveCommentCount}
                    active={advicesOpen}
                    onPress={toggleAdvices}
                  />
                </View>
              </View>
              {shouldShowReactors || leaderboardRank ? (
                <View style={styles.smartTextReactorRankRow}>
                  <View style={styles.smartTextReactorLeft}>
                    {shouldShowReactors ? (
                      <ReactorStack
                        postId={post.id}
                        totalCount={reactorTotal}
                        refreshKey={reactorRefreshKey}
                        onUserPress={onUserPress}
                        variant="compact"
                        showReactionBadge
                      />
                    ) : null}
                  </View>
                  {leaderboardRank ? (
                    <LeaderboardRankPill rank={leaderboardRank} variant="badge" />
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
          {smartFeedAiBlock}
          <View style={[styles.smartAuthorPanel, styles.smartAuthorPanelPlain]}>
            <View style={[styles.authorRow, styles.authorRowSmartSlide, styles.smartAuthorRow]}>
              <SmartFeedAuthorRow
                post={post}
                viewerUserId={viewerUserId}
                onUserPress={onUserPress!}
                avatarVariant="plain"
              />
            </View>
          </View>
        </View>
      ) : isSmartSlideMediaScrollContent ? (
        <View style={styles.smartSlideBody}>
          <SmartFeedMediaEngagement
            postId={post.id}
            reactionCounts={localReactionCounts}
            userReaction={post.user_reaction}
            onReactionChange={handleReactionChanged}
            showReactors={shouldShowReactors}
            reactorTotal={reactorTotal}
            reactorRefreshKey={reactorRefreshKey}
            onUserPress={onUserPress}
            adviceCount={liveCommentCount}
            advicesOpen={advicesOpen}
            onToggleAdvices={toggleAdvices}
            userSaved={!!post.user_saved}
            canSave={Boolean(viewerUserId)}
            onSavedChange={handleSavedChange}
            leaderboardRank={leaderboardRank}
          />
          {smartFeedAiBlock}
          {onUserPress ? (
            <SmartFeedVideoMeta
              post={post}
              onUserPress={onUserPress}
              viewerUserId={viewerUserId}
              blockSiblingPressRef={blockCardPressRef}
              fallbackCaption={isSmartSlidePhotoContent ? null : 'Video question'}
            />
          ) : null}
        </View>
      ) : (
      <View
        style={[
          isSmartSlide ? styles.smartSlideBody : undefined,
          isSmartSlideTextOnly ? styles.smartSlideTextBody : null,
          isSmartSlide && hasSmartMedia ? styles.smartSlideBodyAfterMedia : null,
        ]}
      >
      {isSmartSlide && !isSmartSlideMediaScrollContent && hasSmartMedia ? smartFeedAiBlock : null}

      {isSmartSlide && !isSmartSlideVideoContent && !isSmartSlideTextOnly ? (
        <View
          style={[
            styles.smartAuthorPanel,
            isSmartSlideFeedContent && styles.smartAuthorPanelPlain,
            !isSmartSlideFeedContent
              ? {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(108,92,231,0.06)',
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(108,92,231,0.14)',
                }
              : null,
          ]}
        >
          <View style={[styles.authorRow, styles.authorRowSmartSlide, styles.smartAuthorRow]}>
            <View style={styles.smartAuthorRowMain}>
              <SmartFeedAuthorRow
                post={post}
                viewerUserId={viewerUserId}
                onUserPress={onUserPress!}
                avatarVariant={isSmartSlideFeedContent ? 'plain' : 'primary'}
              />
            </View>
            {!isSmartSlideFeedContent ? (
              <SmartFeedAdviceToggle
                adviceCount={liveCommentCount}
                active={advicesOpen}
                onPress={toggleAdvices}
              />
            ) : null}
            {!isSmartSlideFeedContent ? (
              <TouchableOpacity
                onPress={() => setPostMenuVisible(true)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Post options"
                style={styles.postMenuTrigger}
              >
                <Ionicons name="ellipsis-horizontal" size={22} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : (
      <View style={[styles.authorRow, isSmartSlide ? styles.authorRowSmartSlide : null]}>
        <TouchableOpacity onPress={openProfile} style={styles.authorTap} activeOpacity={0.75}>
          <View style={[styles.avatar, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
            {post.user?.avatar_url ? (
              <Image
                source={{ uri: post.user.avatar_url }}
                style={styles.avatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={0}
                accessibilityIgnoresInvertColors
              />
            ) : (
              <Text style={[styles.avatarText, { color: colors.white }]}>
                {(post.user?.display_name ?? 'U')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.authorMeta}>
            <View style={styles.authorNameRow}>
              <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                {post.user?.display_name ?? 'User'}
              </Text>
              {post.user?.is_premium ? <PremiumBlueMark size={16} /> : null}
              {showYouMark ? <YouMark /> : null}
            </View>
            <View style={styles.authorTimeRow}>
              <PostVisibilityIcon visibility={visibility} color={colors.textTertiary} />
              <Text style={[styles.authorTime, { color: colors.textTertiary }]}>
                {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
              </Text>
            </View>
          </View>
        </TouchableOpacity>
        {canToggleFollow ? (
          <TouchableOpacity
            onPress={onToggleFollow}
            disabled={followBusy}
            style={styles.followIconButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={following ? SocialLabels.hookedTapToUnhook : SocialLabels.hookUser}
          >
            <MaterialCommunityIcons
              name={following ? 'account-check-outline' : 'account-plus-outline'}
              size={22}
              color={following ? colors.primary : colors.textTertiary}
            />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={() => setPostMenuVisible(true)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Post options"
          style={styles.postMenuTrigger}
        >
          <Ionicons name="ellipsis-horizontal" size={22} color={colors.textTertiary} />
        </TouchableOpacity>
      </View>
      )}

      {(showSurprised || (leaderboardRank && !isSmartSlide)) ? (
        <PostTagsRow>
          {showSurprised ? <SurprisedPostTab noOuterMargin /> : null}
          {leaderboardRank && !isSmartSlide ? (
            <LeaderboardRankPill rank={leaderboardRank} />
          ) : null}
        </PostTagsRow>
      ) : null}

      {!isSmartSlide ? mediaBlock : null}

      {showSmartQuestionText && !isSmartSlideFeedContent ? (
        <View
          style={[
            styles.questionBlock,
            post.video_url || post.image_url ? styles.questionBlockAfterMedia : null,
            isSmartSlidePhoto ? styles.smartPhotoCaptionCard : null,
            isSmartSlidePhoto
              ? {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(108,92,231,0.05)',
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(108,92,231,0.12)',
                }
              : null,
          ]}
        >
          {isSmartSlidePhoto ? (
            <Text style={[styles.smartPhotoCaptionLabel, { color: colors.textTertiary }]}>Caption</Text>
          ) : null}
          <ExpandableTextSection
            expandable={
              questionHasOverflow ||
              questionExpanded ||
              textLikelyOverflows(decodedQuestion, FEED_QUESTION_COLLAPSED_LINES)
            }
            expanded={questionExpanded}
            onToggle={() => setQuestionExpanded((v) => !v)}
            blockSiblingPressRef={blockCardPressRef}
            pressTarget="text"
            linkStyle={{ fontSize: FontSize.sm, fontWeight: '700', color: colors.primary, marginTop: Spacing.sm }}
          >
            <QuestionBodyWithHashtags
              text={decodedQuestion}
              style={[
                styles.question,
                isSmartSlidePhoto ? styles.smartPhotoCaption : null,
                { color: colors.text, marginBottom: 0 },
              ]}
              maxFontSizeMultiplier={1.1}
              numberOfLines={questionExpanded ? undefined : FEED_QUESTION_COLLAPSED_LINES}
              disableCollapsedMinHeight={Boolean(post.video_url || post.image_url)}
              onTextLayout={(e) => {
                if (questionExpanded) return;
                if (textExceedsLineLimit(e, decodedQuestion, FEED_QUESTION_COLLAPSED_LINES)) {
                  setQuestionHasOverflow(true);
                }
              }}
            />
          </ExpandableTextSection>
        </View>
      ) : null}

      {!isSmartSlide ? (
        <PostContentAiDivider postId={post.id} primary={colors.primary} primaryLight={colors.primaryLight} />
      ) : null}

      {!isSmartSlide ? (
      <Pressable
        style={styles.answersBlock}
        collapsable={false}
        android_ripple={null}
        onPressIn={() => {
          blockCardPressRef.current = true;
        }}
        onPressOut={() => {
          setTimeout(() => {
            blockCardPressRef.current = false;
          }, 120);
        }}
        onPress={() => {
          /* absorb taps so the card does not open post detail */
        }}
      >
        {sortedAnswers.map(
          (answer) =>
            answer && (
              <AnswerCard
                key={answer.id}
                answer={answer}
                collapsed
                onToggle={(exp) => onAnswerToggle?.(post.id, exp)}
                blockSiblingPressRef={blockCardPressRef}
              />
            ),
        )}
      </Pressable>
      ) : null}

      {showDefaultEngagement ? postEngagementFooter : null}
      </View>
      )}

      {post.image_url ? (
        <CachedImageViewer
          visible={imageViewerVisible}
          uri={post.image_url}
          postId={post.id}
          initialAspectRatio={imageNatural ? imageNatural.w / imageNatural.h : undefined}
          onRequestClose={() => setImageViewerVisible(false)}
          HeaderComponent={ImageViewerHeader}
          FooterComponent={ImageViewerFooter}
        />
      ) : null}

      {isSmartSlide ? (
        <SmartFeedAdvicesSheet
          visible={advicesOpen}
          onClose={closeAdvices}
          postId={post.id}
          adviceCount={liveCommentCount}
          aiAnswers={post.ai_answers}
          blockSiblingPressRef={blockCardPressRef}
          onUserPress={onUserPress}
        />
      ) : null}

      <Modal
        visible={postMenuVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closePostMenu}
      >
        <View style={styles.menuRoot}>
          <Pressable style={[styles.menuBackdrop, { backgroundColor: colors.overlay }]} onPress={closePostMenu} />
          <View
            style={[
              styles.menuSheet,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.borderLight,
                paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.sm,
              },
            ]}
          >
            <View style={[styles.menuHandle, { backgroundColor: colors.border }]} />
            {isOwnPost ? (
              <>
                {onOpenInsights ? (
                  <>
                    <TouchableOpacity
                      style={styles.menuRow}
                      onPress={() => {
                        closePostMenu();
                        onOpenInsights(post.id);
                      }}
                      activeOpacity={0.65}
                      accessibilityRole="button"
                      accessibilityLabel="View post insights"
                    >
                      <Ionicons name="analytics-outline" size={22} color={colors.primary} style={styles.menuRowIcon} />
                      <Text style={[styles.menuRowLabel, { color: colors.text }]}>Insights</Text>
                    </TouchableOpacity>
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                  </>
                ) : null}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleToggleReactorsHidden}
                  disabled={menuBusy}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel={reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'}
                >
                  <Ionicons
                    name={reactionsHidden ? 'eye-outline' : 'eye-off-outline'}
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>
                    {reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'}
                  </Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons name="link-outline" size={22} color={colors.primary} style={styles.menuRowIcon} />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Copy link</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleDeletePost}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Delete post"
                >
                  <Ionicons name="trash-outline" size={22} color={colors.error} style={styles.menuRowIcon} />
                  <Text style={[styles.menuRowLabel, { color: colors.error }]}>Delete post</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleReport}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Report"
                >
                  <Ionicons name="flag-outline" size={22} color={colors.warning} style={styles.menuRowIcon} />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Report</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleBlock}
                  disabled={!canBlock}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Block"
                >
                  <Ionicons name="ban-outline" size={22} color={colors.error} style={styles.menuRowIcon} />
                  <Text style={[styles.menuRowLabel, { color: colors.error }]}>Block</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons name="link-outline" size={22} color={colors.primary} style={styles.menuRowIcon} />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Copy link</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity
              style={[styles.menuCancel, { backgroundColor: colors.borderLight }]}
              onPress={closePostMenu}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={[styles.menuCancelLabel, { color: colors.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: Spacing.md,
    padding: Spacing.lg,
    borderRadius: BorderRadius.xl + 4,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 4,
  },
  cardMarginHorizontal: {
    marginHorizontal: Spacing.lg,
  },
  cardSmartSlide: {
    width: '100%',
    marginBottom: 0,
    borderRadius: 0,
    borderWidth: 0,
    shadowOpacity: 0,
    elevation: 0,
    paddingHorizontal: 0,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  smartSlideBody: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  smartSlideBodyAfterMedia: {
    paddingTop: Spacing.sm,
  },
  smartSlideTextBody: {
    paddingTop: Spacing.lg,
  },
  smartTextHero: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md + 2,
    paddingBottom: Spacing.md + 4,
    marginBottom: Spacing.md,
    overflow: 'visible',
  },
  smartTextQuestionBody: {
    alignSelf: 'stretch',
    width: '100%',
    overflow: 'visible',
  },
  smartTextHeroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  smartTextHeroTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  smartTextHeroTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smartTextSurprisedWrap: {
    marginBottom: Spacing.xs,
  },
  smartTextGridToggle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smartTextHeroMenuDot: {
    paddingVertical: 2,
    paddingHorizontal: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smartTextPostActions: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    gap: Spacing.sm,
  },
  smartTextReactionsBlock: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  smartTextReactorRankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  smartTextReactorLeft: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  smartTextPostActionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 0,
  },
  smartTextSaveButton: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.72,
  },
  smartAuthorPanel: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  smartAuthorPanelPlain: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  avatarSmartTextPlain: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  smartAuthorRow: {
    marginBottom: 0,
  },
  smartAuthorRowMain: {
    flex: 1,
    minWidth: 0,
  },
  avatarSmartSlide: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarTextSmartSlide: {
    fontSize: FontSize.md,
  },
  authorNameSmartSlide: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  smartPhotoCaptionCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  smartPhotoCaptionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.35,
    textTransform: 'uppercase',
    marginBottom: Spacing.xs,
  },
  smartPhotoCaption: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  smartVisionBadge: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
  },
  smartSlideEngagement: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  footerSmartBelowMedia: {
    marginTop: 0,
    paddingTop: 0,
    borderTopWidth: 0,
  },
  smartFeedImageInFrame: {
    marginBottom: 0,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  authorRowSmartSlide: {
    alignItems: 'flex-start',
  },
  authorTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarText: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  authorMeta: {
    flex: 1,
    marginLeft: Spacing.md,
    marginRight: Spacing.xs,
    minWidth: 0,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  authorTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  authorName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    flexShrink: 1,
  },
  followIconButton: {
    marginRight: Spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  postMenuTrigger: {
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: Spacing.xs,
    padding: 2,
  },
  menuRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  menuSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  menuHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.md,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  menuRowIcon: {
    marginRight: Spacing.md,
  },
  menuRowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Spacing.md + 22,
  },
  menuCancel: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
  },
  menuCancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  authorTime: {
    fontSize: FontSize.xs,
    fontWeight: '500',
  },
  questionBlock: {
    marginBottom: 0,
  },
  contentAiDivider: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  questionBlockAfterMedia: {
    marginTop: Spacing.sm,
  },
  question: {
    fontSize: 14,
    fontWeight: '400',
    letterSpacing: 0,
    marginBottom: Spacing.md,
  },
  imageWrap: {
    position: 'relative',
    marginBottom: Spacing.lg,
    width: '100%',
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  feedImageTouchable: {
    width: '100%',
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  visionBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  visionBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  answersBlock: {
    marginBottom: Spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  commentHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  commentCount: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  reactorRow: {
    marginTop: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
});

export const PostCard = memo(PostCardComponent);
