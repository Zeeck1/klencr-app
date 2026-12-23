import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import type { MainTabParamList } from '../navigation/types';
import {
  CachedImageViewer,
  makeImageViewerHeader,
  makeImageViewerReactionFooter,
} from './ImageViewerSafeHeader';
import { SMART_FEED_GRID_TOGGLE_INSET } from './SmartFeedGridToggleButton';
import { LeaderboardRankPill } from './LeaderboardRankPill';
import { PremiumBlueMark } from './PremiumBlueMark';
import { YouMark } from './YouMark';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import { SurprisedPostTab } from './SurprisedPostTab';
import { SmartFeedFollowLabel } from './SmartFeedFollowLabel';
import { ExpandableTextSection } from './ExpandableTextSection';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { ReactionBar } from './ReactionBar';
import { AiModelLogo } from './AiModelLogo';
import { SmartFeedAdvicesSheet } from './SmartFeedAdvicesSheet';
import { useTheme } from '../contexts/ThemeContext';
import {
  getSmartFeedHeroAspect,
  getSmartFeedHeroRect,
  setSmartFeedHeroAspect,
  setSmartFeedHeroRect,
  toggleSmartFeedPhotoCleanMode,
  useSmartFeedPhotoCleanMode,
} from '../contexts/SmartFeedVideoActiveContext';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import { useSavePost } from '../hooks/useSavePost';
import { useSmartFeedAuthorFollow } from '../hooks/useSmartFeedAuthorFollow';
import { usePostModerationActions } from '../hooks/usePostModerationActions';
import {
  fetchAiAnswerReactions,
  getReactionCounts,
  setPostReactionsHidden,
} from '../lib/api';
import { confirmDeleteOwnPost, getPostShareUrl, subscribePostReactionChanged } from '../lib/postActions';
import { showAddedToCollectionsToast } from '../lib/collectionToast';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit } from '../lib/textOverflow';
import { triggerLightHaptic, triggerSelectionHaptic } from '../lib/haptics';
import { SocialLabels } from '../constants/socialLabels';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { AI_MODEL_ORDER, MODEL_BRAND, type AiModelName } from '../types/models';
import type { AiAnswer, QuestionWithAnswers, ReactionCounts } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';

const PHOTO_CARD_RADIUS = 28;
const CAPTION_COLLAPSED_LINES = 2;
const RAIL_BTN_SIZE = 40;
const BELOW_ACTION_BTN_SIZE = 40;
const BELOW_ACTION_ICON_SIZE = 20;
const AI_LOGO_SIZE = 23;
const AUTHOR_AVATAR_SIZE = 36;

function sortAiAnswers(answers?: AiAnswer[]): AiAnswer[] {
  if (!answers || answers.length === 0) return [];
  return [...answers].sort(
    (a, b) => AI_MODEL_ORDER.indexOf(a.model_name) - AI_MODEL_ORDER.indexOf(b.model_name),
  );
}

type SmartFeedPhotoHeroProps = {
  post: QuestionWithAnswers;
  width: number;
  viewerUserId?: string;
  onUserPress?: (userId: string) => void;
  onDeleted?: (postId: string) => void;
  onAuthorBlocked?: (authorId: string) => void;
  onOpenInsights?: (postId: string) => void;
  onToggleGrid?: () => void;
  gridActive?: boolean;
  leaderboardRank?: LeaderboardRank;
  onViewerVisibleChange?: (visible: boolean) => void;
  onCaptionScrollLockChange?: (locked: boolean) => void;
  openAdvicesRef?: React.MutableRefObject<(() => void) | null>;
};

function SmartFeedPhotoHeroComponent({
  post,
  width: _width,
  viewerUserId,
  onUserPress,
  onDeleted,
  onAuthorBlocked,
  onOpenInsights,
  onToggleGrid,
  gridActive = false,
  leaderboardRank,
  onViewerVisibleChange,
  onCaptionScrollLockChange,
  openAdvicesRef,
}: SmartFeedPhotoHeroProps) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const { colors, isDark } = useTheme();
  const [imageViewerVisible, setImageViewerVisible] = useState(false);
  const [hideCardPhoto, setHideCardPhoto] = useState(false);
  const [naturalAspect, setNaturalAspect] = useState<number | undefined>(() =>
    getSmartFeedHeroAspect(post.image_url),
  );
  const [localReactionCounts, setLocalReactionCounts] = useState<ReactionCounts>(
    post.reaction_counts,
  );
  const [localUserReaction, setLocalUserReaction] = useState(post.user_reaction ?? null);

  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [captionHasOverflow, setCaptionHasOverflow] = useState(false);

  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetTab, setSheetTab] = useState<'advice' | 'ai_responses'>('advice');
  const [sheetModel, setSheetModel] = useState<AiModelName | null>(null);
  const [aiReactionTotals, setAiReactionTotals] = useState<Record<string, number>>({});

  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [reactionsHidden, setReactionsHidden] = useState(Boolean(post.reactions_hidden));
  const [menuBusy, setMenuBusy] = useState(false);
  const cleanMode = useSmartFeedPhotoCleanMode();

  const heroBoxRef = useRef<React.ComponentRef<typeof View>>(null);
  const captionLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lockCaptionScroll = useCallback(() => {
    if (captionLockTimerRef.current) {
      clearTimeout(captionLockTimerRef.current);
      captionLockTimerRef.current = null;
    }
    onCaptionScrollLockChange?.(true);
  }, [onCaptionScrollLockChange]);

  const unlockCaptionScrollSoon = useCallback(() => {
    if (captionLockTimerRef.current) {
      clearTimeout(captionLockTimerRef.current);
    }
    captionLockTimerRef.current = setTimeout(() => {
      captionLockTimerRef.current = null;
      onCaptionScrollLockChange?.(false);
    }, 280);
  }, [onCaptionScrollLockChange]);

  useEffect(() => {
    return () => {
      if (captionLockTimerRef.current) {
        clearTimeout(captionLockTimerRef.current);
        captionLockTimerRef.current = null;
      }
      if (shareDelayTimerRef.current) {
        clearTimeout(shareDelayTimerRef.current);
        shareDelayTimerRef.current = null;
      }
      onCaptionScrollLockChange?.(false);
    };
  }, [onCaptionScrollLockChange]);

  useEffect(() => {
    if (captionExpanded) {
      lockCaptionScroll();
    } else {
      unlockCaptionScrollSoon();
    }
  }, [captionExpanded, lockCaptionScroll, unlockCaptionScrollSoon]);

  useEffect(() => {
    setCaptionExpanded(false);
    setCaptionHasOverflow(false);
    setReactionsHidden(Boolean(post.reactions_hidden));
  }, [post.id, post.reactions_hidden]);

  useEffect(() => {
    setLocalReactionCounts(post.reaction_counts);
    setLocalUserReaction(post.user_reaction ?? null);
  }, [post.reaction_counts, post.user_reaction]);

  useEffect(() => {
    return subscribePostReactionChanged((patch) => {
      if (patch.postId !== post.id) return;
      setLocalReactionCounts(patch.reaction_counts);
      setLocalUserReaction(patch.user_reaction);
    });
  }, [post.id]);

  const sortedAnswers = useMemo(() => sortAiAnswers(post.ai_answers), [post.ai_answers]);

  useEffect(() => {
    const ids = sortedAnswers.map((a) => a.id).filter(Boolean);
    if (ids.length === 0) {
      setAiReactionTotals({});
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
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
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [post.id, sortedAnswers]);

  const handleReactionChanged = useCallback(async () => {
    try {
      const next = await getReactionCounts(post.id);
      setLocalReactionCounts(next);
    } catch {
      /* ReactionBar already updates optimistically */
    }
  }, [post.id]);

  const liveCommentCount = useLiveCommentCount(post.id, post.comment_count);
  const { saved: userSaved, busy: saveBusy, toggle: toggleSave } = useSavePost(
    post.id,
    Boolean(post.user_saved),
  );

  const handleSavePress = useCallback(async () => {
    if (saveBusy) return;
    triggerLightHaptic();
    const wasSaved = userSaved;
    if (!wasSaved) showAddedToCollectionsToast();
    try {
      await toggleSave();
    } catch {
      /* hook reverts optimistic state */
    }
  }, [saveBusy, toggleSave, userSaved]);

  const openAdviceSheet = useCallback(() => {
    setSheetTab('advice');
    setSheetModel(null);
    setSheetVisible(true);
  }, []);

  const openAiResponseSheet = useCallback((model: AiModelName) => {
    triggerSelectionHaptic();
    setSheetTab('ai_responses');
    setSheetModel(model);
    setSheetVisible(true);
  }, []);

  useEffect(() => {
    if (!openAdvicesRef) return;
    openAdvicesRef.current = openAdviceSheet;
    return () => {
      openAdvicesRef.current = null;
    };
  }, [openAdviceSheet, openAdvicesRef]);

  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const { following, followBusy, canToggleFollow, onToggleFollow } = useSmartFeedAuthorFollow(
    post,
    viewerUserId,
  );
  const closePostMenu = useCallback(() => setPostMenuVisible(false), []);
  const { handleCopyLink, handleReport, handleBlock, canBlock } = usePostModerationActions({
    postId: post.id,
    authorId: post.user_id,
    authorDisplayName: post.user?.display_name,
    onMenuClose: closePostMenu,
    onAuthorBlocked,
  });

  const handleDeletePost = useCallback(() => {
    confirmDeleteOwnPost(post.id, {
      onCloseMenu: closePostMenu,
      onDeleted: onDeleted ?? (() => { }),
    });
  }, [closePostMenu, onDeleted, post.id]);

  const handleToggleReactorsHidden = useCallback(async () => {
    const next = !reactionsHidden;
    closePostMenu();
    setReactionsHidden(next);
    setMenuBusy(true);
    try {
      await setPostReactionsHidden(post.id, next);
    } catch {
      setReactionsHidden(!next);
      Alert.alert('Could not update', 'Please try again.');
    } finally {
      setMenuBusy(false);
    }
  }, [closePostMenu, post.id, reactionsHidden]);

  const closeViewer = useCallback(() => {
    setHideCardPhoto(false);
    setImageViewerVisible(false);
    onViewerVisibleChange?.(false);
  }, [onViewerVisibleChange]);

  const handleBeforeClose = useCallback(() => {
    setHideCardPhoto(false);
  }, []);

  const handleViewerShown = useCallback(() => {
    setHideCardPhoto(true);
  }, []);

  const measureHeroRect = useCallback(() => {
    if (!heroBoxRef.current?.measureInWindow) return;
    heroBoxRef.current.measureInWindow((x, y, w, h) => {
      if (w > 20 && h > 20) {
        setSmartFeedHeroRect(post.id, {
          x,
          y,
          width: w,
          height: h,
          borderRadius: PHOTO_CARD_RADIUS,
        });
      }
    });
  }, [post.id]);

  const handleCardImageLoad = useCallback(
    (ev: { source?: { width?: number; height?: number } }) => {
      const w = ev.source?.width;
      const h = ev.source?.height;
      if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
        const next = w / h;
        if (post.image_url) setSmartFeedHeroAspect(post.image_url, next);
        setNaturalAspect((prev) => (prev && Math.abs(prev - next) < 0.001 ? prev : next));
      }
    },
    [post.image_url],
  );

  const ImageViewerHeader = useMemo(() => makeImageViewerHeader(closeViewer), [closeViewer]);

  const ImageViewerFooter = useMemo(
    () =>
      makeImageViewerReactionFooter({
        postId: post.id,
        counts: localReactionCounts,
        userReaction: localUserReaction,
        aiAnswers: post.ai_answers,
        adviceCount: liveCommentCount,
        onUserPress,
        onReactionChange: () => {
          void handleReactionChanged();
        },
      }),
    [
      handleReactionChanged,
      liveCommentCount,
      localReactionCounts,
      localUserReaction,
      onUserPress,
      post.ai_answers,
      post.id,
    ],
  );

  const openViewer = useCallback(() => {
    if (!post.image_url) return;
    const commitOpen = () => {
      onViewerVisibleChange?.(true);
      setImageViewerVisible(true);
    };
    if (getSmartFeedHeroRect(post.id)) {
      measureHeroRect();
      commitOpen();
      return;
    }
    if (heroBoxRef.current?.measureInWindow) {
      heroBoxRef.current.measureInWindow((x, y, w, h) => {
        if (w > 20 && h > 20) {
          setSmartFeedHeroRect(post.id, {
            x,
            y,
            width: w,
            height: h,
            borderRadius: PHOTO_CARD_RADIUS,
          });
        }
        commitOpen();
      });
      return;
    }
    commitOpen();
  }, [measureHeroRect, onViewerVisibleChange, post.id, post.image_url]);

  const caption = useMemo(
    () => decodeHtmlEntities(normalizeTextContent(post.question_text ?? '')).trim(),
    [post.question_text],
  );

  const handleSharePost = useCallback(async () => {
    const url = getPostShareUrl(post.id);
    const message = caption ? `${caption}\n\n${url}` : url;
    try {
      await Share.share(Platform.OS === 'ios' ? { message, url } : { message });
    } catch {
      /* user cancelled or share unavailable */
    }
  }, [caption, post.id]);

  const handleMenuSharePress = useCallback(() => {
    triggerLightHaptic();
    closePostMenu();
    if (shareDelayTimerRef.current) {
      clearTimeout(shareDelayTimerRef.current);
    }
    // Wait for the RN <Modal> UIViewController to finish dismissing on iOS before presenting UIActivityViewController.
    shareDelayTimerRef.current = setTimeout(() => {
      shareDelayTimerRef.current = null;
      void handleSharePost();
    }, Platform.OS === 'ios' ? 320 : 50);
  }, [closePostMenu, handleSharePost]);

  const handleSendToAiStudio = useCallback(() => {
    triggerLightHaptic();
    navigation.navigate('AIStudio', {
      prefillImageUrl: post.image_url ?? undefined,
      prefillText: caption || undefined,
      sourceAuthorName: post.user?.display_name ?? 'User',
      sourceAuthorAvatarUrl: post.user?.avatar_url ?? null,
      sourcePost: post,
      prefillNonce: Date.now(),
    });
  }, [caption, navigation, post]);

  if (!post.image_url) return null;

  const topGradId = `photo-card-top-scrim-${post.id}`;
  const bottomGradId = `photo-card-bottom-scrim-${post.id}`;
  const displayName = post.user?.display_name ?? 'User';
  const collapsedCaption = caption.replace(/\n{2,}/g, '\n');

  return (
    <View style={styles.outerWrap}>
      <View
        ref={heroBoxRef}
        onLayout={measureHeroRect}
        onTouchStart={measureHeroRect}
        collapsable={false}
        style={[
          styles.cardShadowWrap,
          {
            shadowOpacity: isDark ? 0.45 : 0.24,
            opacity: hideCardPhoto ? 0 : 1,
          },
        ]}
      >
        <View
          style={[
            styles.cardRoot,
            {
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.92)',
            },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPressIn={measureHeroRect}
            onPress={openViewer}
            accessibilityRole="button"
            accessibilityLabel="View full image"
          >
            <Image
              source={{ uri: post.image_url }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition="center"
              cachePolicy="memory-disk"
              priority="high"
              transition={0}
              recyclingKey={post.id}
              accessibilityIgnoresInvertColors
              onLoad={handleCardImageLoad}
            />

            {!cleanMode ? (
              <>
                {/* Subtle top vignette for header controls */}
                <View style={styles.topScrim} pointerEvents="none">
                  <Svg width="100%" height="100%" preserveAspectRatio="none">
                    <Defs>
                      <LinearGradient id={topGradId} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#000000" stopOpacity="0.22" />
                        <Stop offset="1" stopColor="#000000" stopOpacity="0" />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${topGradId})`} />
                  </Svg>
                </View>

                {/* Gentle bottom vignette so the photo stays clear while text remains readable */}
                <View style={styles.bottomScrim} pointerEvents="none">
                  <Svg width="100%" height="100%" preserveAspectRatio="none">
                    <Defs>
                      <LinearGradient id={bottomGradId} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                        <Stop offset="0.38" stopColor="#000000" stopOpacity="0.1" />
                        <Stop offset="0.72" stopColor="#000000" stopOpacity="0.34" />
                        <Stop offset="1" stopColor="#000000" stopOpacity="0.54" />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${bottomGradId})`} />
                  </Svg>
                </View>
              </>
            ) : null}
          </Pressable>

          {/* Top controls: Full-view toggle + Leaderboard rank on left, Post menu on right */}
          <View style={styles.topBar} pointerEvents="box-none">
            <View style={styles.topBarLeft} pointerEvents="box-none">
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => {
                  triggerLightHaptic();
                  toggleSmartFeedPhotoCleanMode();
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={cleanMode ? 'Show card details' : 'Hide card details'}
                accessibilityState={{ selected: cleanMode }}
              >
                <Ionicons
                  name={cleanMode ? 'contract-outline' : 'expand-outline'}
                  size={20}
                  color="#FFFFFF"
                  style={styles.topIconGlyph}
                />
              </TouchableOpacity>
              {!cleanMode && leaderboardRank ? (
                <LeaderboardRankPill rank={leaderboardRank} variant="badge" />
              ) : null}
            </View>

            {!cleanMode ? (
              <TouchableOpacity
                style={styles.topMenuBtn}
                onPress={() => setPostMenuVisible(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Post options"
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={20}
                  color="#FFFFFF"
                  style={styles.topIconGlyph}
                />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Right vertical rail: AI model icons only */}
          {!cleanMode && sortedAnswers.length > 0 ? (
            <View style={styles.rightRail} pointerEvents="box-none">
              {sortedAnswers.map((ans) => {
                const totalReacts = aiReactionTotals[ans.id] ?? 0;
                const isAiActive =
                  sheetVisible && sheetTab === 'ai_responses' && sheetModel === ans.model_name;
                return (
                  <TouchableOpacity
                    key={ans.id || ans.model_name}
                    style={styles.railHit}
                    onPress={() => openAiResponseSheet(ans.model_name)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${MODEL_BRAND[ans.model_name]} AI response, ${totalReacts} reactions`}
                  >
                    <View style={[styles.aiRailBtn, isAiActive ? styles.railGlassBtnActive : null]}>
                      <AiModelLogo model={ans.model_name} size={AI_LOGO_SIZE} isDark />
                      <View style={styles.aiPlainCountBadge}>
                        <Text style={styles.aiPlainCountBadgeText}>
                          {totalReacts > 99 ? '99+' : totalReacts}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {/* Bottom-left stack: Author avatar + name/time -> Surprised tag -> Caption */}
          {!cleanMode ? (
            <View style={styles.bottomLeftStack} pointerEvents="box-none">
              <View style={styles.authorRow}>
                <TouchableOpacity
                  onPress={() => {
                    const targetId = post.user?.id ?? post.user_id;
                    if (targetId && onUserPress) onUserPress(targetId);
                  }}
                  activeOpacity={0.85}
                  disabled={!onUserPress}
                >
                  <View style={styles.authorAvatar}>
                    {post.user?.avatar_url ? (
                      <Image
                        source={{ uri: post.user.avatar_url }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={styles.authorAvatarInitial}>
                        {displayName[0]?.toUpperCase() ?? 'U'}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>

                <View style={styles.authorMeta}>
                  <View style={styles.authorNameRow}>
                    <TouchableOpacity
                      style={styles.authorNameTap}
                      onPress={() => {
                        const targetId = post.user?.id ?? post.user_id;
                        if (targetId && onUserPress) onUserPress(targetId);
                      }}
                      activeOpacity={0.85}
                      disabled={!onUserPress}
                    >
                      <Text style={styles.authorName} numberOfLines={1}>
                        {displayName}
                      </Text>
                      {post.user?.is_premium ? <PremiumBlueMark size={13} /> : null}
                      {isOwnPost ? <YouMark /> : null}
                    </TouchableOpacity>
                    {canToggleFollow && !isOwnPost ? (
                      <SmartFeedFollowLabel
                        following={following}
                        busy={followBusy}
                        onPress={() => void onToggleFollow()}
                        compact
                        borderless
                      />
                    ) : null}
                  </View>
                  <View style={styles.timeRow}>
                    <PostVisibilityIcon
                      visibility={post.visibility}
                      color="rgba(255,255,255,0.52)"
                      size={11}
                    />
                    <Text style={styles.timeText} numberOfLines={1}>
                      {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
                    </Text>
                  </View>
                </View>
              </View>

              {post.is_surprised ? (
                <View style={styles.surprisedWrap}>
                  <SurprisedPostTab noOuterMargin />
                </View>
              ) : null}

              {caption.length > 0 ? (
                captionExpanded ? (
                  <ScrollView
                    style={styles.captionExpandedScroll}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    bounces={false}
                    onTouchStart={lockCaptionScroll}
                    onScrollBeginDrag={lockCaptionScroll}
                    onStartShouldSetResponder={() => true}
                    onMoveShouldSetResponder={() => true}
                    onStartShouldSetResponderCapture={() => {
                      lockCaptionScroll();
                      return false;
                    }}
                    onMoveShouldSetResponderCapture={() => {
                      lockCaptionScroll();
                      return false;
                    }}
                    onResponderTerminationRequest={() => false}
                  >
                    <View style={styles.captionExpandedBackdrop}>
                      <ExpandableTextSection
                        expandable={captionHasOverflow || captionExpanded}
                        expanded={captionExpanded}
                        onToggle={() => setCaptionExpanded((v) => !v)}
                        captureTouches
                        pressTarget="all"
                        linkStyle={styles.captionMoreLink}
                        linkContainerStyle={styles.captionMoreHit}
                      >
                        <QuestionBodyWithHashtags
                          text={caption}
                          style={styles.captionText}
                          disableCollapsedMinHeight
                        />
                      </ExpandableTextSection>
                    </View>
                  </ScrollView>
                ) : (
                  <View style={styles.captionCollapsedWrap}>
                    <ExpandableTextSection
                      expandable={captionHasOverflow || captionExpanded}
                      expanded={captionExpanded}
                      onToggle={() => setCaptionExpanded((v) => !v)}
                      captureTouches
                      pressTarget="text"
                      linkStyle={styles.captionMoreLink}
                      linkContainerStyle={styles.captionMoreHit}
                    >
                      <QuestionBodyWithHashtags
                        text={collapsedCaption}
                        style={styles.captionText}
                        numberOfLines={CAPTION_COLLAPSED_LINES}
                        disableCollapsedMinHeight
                        onTextLayout={(e) => {
                          if (textExceedsLineLimit(e, collapsedCaption, CAPTION_COLLAPSED_LINES)) {
                            setCaptionHasOverflow(true);
                          }
                        }}
                      />
                    </ExpandableTextSection>
                  </View>
                )
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      {/* Below-card row (outside card frame): Reactions on left, AI Studio + Advice + Save + Share on right */}
      <View
        style={[
          styles.belowCardRow,
          cleanMode ? styles.belowCardRowHidden : null,
        ]}
        pointerEvents={cleanMode ? 'none' : 'auto'}
      >
        <View style={styles.belowReactionWrap}>
          <ReactionBar
            postId={post.id}
            counts={localReactionCounts}
            userReaction={localUserReaction}
            onReactionChange={() => {
              void handleReactionChanged();
            }}
            variant="circle"
          />
        </View>

        <View style={styles.belowActionGroup}>
          <TouchableOpacity
            style={styles.railHit}
            onPress={handleSendToAiStudio}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Send to AI Studio"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
              ]}
            >
              <Ionicons
                name="sparkles-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={colors.text}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => {
              triggerLightHaptic();
              openAdviceSheet();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Advice"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
                sheetVisible && sheetTab === 'advice'
                  ? {
                    backgroundColor: colors.primary + '22',
                    borderColor: colors.primary + '66',
                  }
                  : null,
              ]}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={sheetVisible && sheetTab === 'advice' ? colors.primary : colors.text}
              />
              {liveCommentCount > 0 ? (
                <View style={[styles.railCountBadge, { backgroundColor: colors.primary }]}>
                  <Text style={styles.railCountBadgeText}>
                    {liveCommentCount > 99 ? '99+' : liveCommentCount}
                  </Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => void handleSavePress()}
            disabled={saveBusy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={
              userSaved ? SocialLabels.removeFromCollection : SocialLabels.collectPost
            }
            accessibilityState={{ selected: userSaved, disabled: saveBusy }}
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
                userSaved
                  ? {
                    backgroundColor: colors.primary + '22',
                    borderColor: colors.primary + '66',
                  }
                  : null,
              ]}
            >
              <Ionicons
                name={userSaved ? 'bookmark' : 'bookmark-outline'}
                size={BELOW_ACTION_ICON_SIZE}
                color={userSaved ? colors.primary : colors.text}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.railHit}
            onPress={() => {
              triggerLightHaptic();
              void handleSharePost();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Share post"
          >
            <View
              style={[
                styles.belowActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : colors.borderLight,
                },
              ]}
            >
              <Ionicons
                name="arrow-redo-outline"
                size={BELOW_ACTION_ICON_SIZE}
                color={colors.text}
              />
            </View>
          </TouchableOpacity>
        </View>
      </View>

      <CachedImageViewer
        visible={imageViewerVisible}
        uri={post.image_url}
        postId={post.id}
        initialAspectRatio={naturalAspect ?? getSmartFeedHeroAspect(post.image_url)}
        onViewerShown={handleViewerShown}
        onBeforeClose={handleBeforeClose}
        onRequestClose={closeViewer}
        HeaderComponent={ImageViewerHeader}
        FooterComponent={ImageViewerFooter}
      />

      <SmartFeedAdvicesSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        postId={post.id}
        adviceCount={liveCommentCount}
        aiAnswers={post.ai_answers}
        initialTab={sheetTab}
        initialModel={sheetModel}
        onUserPress={onUserPress}
      />

      <Modal
        visible={postMenuVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closePostMenu}
      >
        <View style={styles.menuRoot}>
          <Pressable
            style={[styles.menuBackdrop, { backgroundColor: colors.overlay }]}
            onPress={closePostMenu}
          />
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
                      <Ionicons
                        name="analytics-outline"
                        size={22}
                        color={colors.primary}
                        style={styles.menuRowIcon}
                      />
                      <Text style={[styles.menuRowLabel, { color: colors.text }]}>Insights</Text>
                    </TouchableOpacity>
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                  </>
                ) : null}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => void handleToggleReactorsHidden()}
                  disabled={menuBusy}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel={
                    reactionsHidden ? 'Show reactors to others' : 'Hide reactors from others'
                  }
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
                  onPress={handleMenuSharePress}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Share"
                >
                  <Ionicons
                    name="share-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Share</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons
                    name="link-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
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
                  <Ionicons
                    name="trash-outline"
                    size={22}
                    color={colors.error}
                    style={styles.menuRowIcon}
                  />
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
                  <Ionicons
                    name="flag-outline"
                    size={22}
                    color={colors.warning}
                    style={styles.menuRowIcon}
                  />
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
                  <Ionicons
                    name="ban-outline"
                    size={22}
                    color={colors.error}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.error }]}>Block</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleMenuSharePress}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Share"
                >
                  <Ionicons
                    name="share-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
                  <Text style={[styles.menuRowLabel, { color: colors.text }]}>Share</Text>
                </TouchableOpacity>
                <View style={[styles.menuDivider, { backgroundColor: colors.borderLight }]} />
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={handleCopyLink}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                >
                  <Ionicons
                    name="link-outline"
                    size={22}
                    color={colors.primary}
                    style={styles.menuRowIcon}
                  />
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
              <Text style={[styles.menuCancelLabel, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    flex: 1,
    width: '100%',
    flexDirection: 'column',
  },
  cardShadowWrap: {
    flex: 1,
    width: '100%',
    borderRadius: PHOTO_CARD_RADIUS,
    borderCurve: 'continuous',
    backgroundColor: '#12121A',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 22,
    elevation: 12,
  },
  cardRoot: {
    flex: 1,
    width: '100%',
    borderRadius: PHOTO_CARD_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    backgroundColor: '#12121A',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 82,
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '40%',
  },
  topBar: {
    position: 'absolute',
    top: SMART_FEED_GRID_TOGGLE_INSET,
    left: SMART_FEED_GRID_TOGGLE_INSET,
    right: SMART_FEED_GRID_TOGGLE_INSET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 7,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  topIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topIconGlyph: {
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  topMenuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightRail: {
    position: 'absolute',
    right: 12,
    bottom: 14,
    alignItems: 'center',
    gap: 10,
    zIndex: 8,
  },
  railHit: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  aiRailBtn: {
    width: RAIL_BTN_SIZE,
    height: RAIL_BTN_SIZE,
    borderRadius: RAIL_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  railGlassBtn: {
    width: RAIL_BTN_SIZE,
    height: RAIL_BTN_SIZE,
    borderRadius: RAIL_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 4,
    overflow: 'visible',
  },
  railGlassBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.38)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.72)',
  },
  railSaveBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.54)',
    borderColor: 'rgba(196,181,253,0.82)',
  },
  aiPlainCountBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiPlainCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  railCountBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#6C5CE7',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  bottomLeftStack: {
    position: 'absolute',
    left: 14,
    right: RAIL_BTN_SIZE + 24,
    bottom: 14,
    flexDirection: 'column',
    zIndex: 7,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  authorAvatar: {
    width: AUTHOR_AVATAR_SIZE,
    height: AUTHOR_AVATAR_SIZE,
    borderRadius: AUTHOR_AVATAR_SIZE / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6C5CE7',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    flexShrink: 0,
  },
  authorAvatarInitial: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  authorNameTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minWidth: 0,
  },
  authorName: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    color: 'rgba(255,255,255,0.56)',
    fontSize: 11,
    fontWeight: '500',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  surprisedWrap: {
    marginTop: 5,
    marginBottom: 1,
    alignSelf: 'flex-start',
  },
  captionCollapsedWrap: {
    marginTop: 6,
  },
  captionExpandedScroll: {
    marginTop: 6,
    maxHeight: 140,
  },
  captionExpandedBackdrop: {},
  captionText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  captionMoreLink: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  captionMoreHit: {
    paddingVertical: 2,
  },
  belowCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    height: BELOW_ACTION_BTN_SIZE,
    marginTop: 10,
    paddingHorizontal: 2,
  },
  belowCardRowHidden: {
    opacity: 0,
  },
  belowReactionWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  belowActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  belowActionBtn: {
    width: BELOW_ACTION_BTN_SIZE,
    height: BELOW_ACTION_BTN_SIZE,
    borderRadius: BELOW_ACTION_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
    overflow: 'visible',
  },
  menuRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  menuSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  menuHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: Spacing.sm,
  },
  menuRowIcon: {
    marginRight: 12,
  },
  menuRowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
  },
  menuCancel: {
    marginTop: Spacing.sm,
    paddingVertical: 13,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuCancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});

export const SmartFeedPhotoHero = memo(SmartFeedPhotoHeroComponent);
