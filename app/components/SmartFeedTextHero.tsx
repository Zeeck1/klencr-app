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
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { SmartFeedGridToggleButton, SMART_FEED_GRID_TOGGLE_INSET } from './SmartFeedGridToggleButton';
import { LeaderboardRankPill } from './LeaderboardRankPill';
import { PremiumBlueMark } from './PremiumBlueMark';
import { YouMark } from './YouMark';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import { SurprisedPostTab } from './SurprisedPostTab';
import { SmartFeedFollowLabel } from './SmartFeedFollowLabel';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { ReactionBar } from './ReactionBar';
import { AiModelLogo } from './AiModelLogo';
import { SmartFeedAdvicesSheet } from './SmartFeedAdvicesSheet';
import { useTheme } from '../contexts/ThemeContext';
import { useLiveCommentCount } from '../hooks/useLiveCommentCount';
import { useSavePost } from '../hooks/useSavePost';
import { useSmartFeedAuthorFollow } from '../hooks/useSmartFeedAuthorFollow';
import { usePostModerationActions } from '../hooks/usePostModerationActions';
import {
  fetchAiAnswerReactions,
  getReactionCounts,
  setPostReactionsHidden,
} from '../lib/api';
import {
  confirmDeleteOwnPost,
  getPostShareUrl,
  subscribePostReactionChanged,
} from '../lib/postActions';
import { showAddedToCollectionsToast } from '../lib/collectionToast';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { composeQuestionTextStyle } from '../lib/multilingualText';
import { triggerLightHaptic, triggerSelectionHaptic } from '../lib/haptics';
import { SocialLabels } from '../constants/socialLabels';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { AI_MODEL_ORDER, MODEL_BRAND, type AiModelName } from '../types/models';
import type { AiAnswer, QuestionWithAnswers, ReactionCounts } from '../types/database';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import type { MainTabParamList } from '../navigation/types';

const TEXT_CARD_RADIUS = 28;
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

type SmartFeedTextHeroProps = {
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
  onBodyScrollLockChange?: (locked: boolean) => void;
  openAdvicesRef?: React.MutableRefObject<(() => void) | null>;
};

function SmartFeedTextHeroComponent({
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
  onBodyScrollLockChange,
  openAdvicesRef,
}: SmartFeedTextHeroProps) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const { colors, isDark } = useTheme();

  const [localReactionCounts, setLocalReactionCounts] = useState<ReactionCounts>(
    post.reaction_counts,
  );
  const [localUserReaction, setLocalUserReaction] = useState(post.user_reaction ?? null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetTab, setSheetTab] = useState<'advice' | 'ai_responses'>('advice');
  const [sheetModel, setSheetModel] = useState<AiModelName | null>(null);
  const [aiReactionTotals, setAiReactionTotals] = useState<Record<string, number>>({});
  const [postMenuVisible, setPostMenuVisible] = useState(false);
  const [reactionsHidden, setReactionsHidden] = useState(Boolean(post.reactions_hidden));
  const [menuBusy, setMenuBusy] = useState(false);

  const bodyLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lockBodyScroll = useCallback(() => {
    if (bodyLockTimerRef.current) {
      clearTimeout(bodyLockTimerRef.current);
      bodyLockTimerRef.current = null;
    }
    onBodyScrollLockChange?.(true);
  }, [onBodyScrollLockChange]);

  const unlockBodyScrollSoon = useCallback(() => {
    if (bodyLockTimerRef.current) {
      clearTimeout(bodyLockTimerRef.current);
    }
    bodyLockTimerRef.current = setTimeout(() => {
      bodyLockTimerRef.current = null;
      onBodyScrollLockChange?.(false);
    }, 240);
  }, [onBodyScrollLockChange]);

  useEffect(() => {
    return () => {
      if (bodyLockTimerRef.current) {
        clearTimeout(bodyLockTimerRef.current);
        bodyLockTimerRef.current = null;
      }
      if (shareDelayTimerRef.current) {
        clearTimeout(shareDelayTimerRef.current);
        shareDelayTimerRef.current = null;
      }
      onBodyScrollLockChange?.(false);
    };
  }, [onBodyScrollLockChange]);

  useEffect(() => {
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
      onDeleted: onDeleted ?? (() => {}),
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

  const questionBody = useMemo(
    () => decodeHtmlEntities(normalizeTextContent(post.question_text ?? '')).trim(),
    [post.question_text],
  );

  const handleSharePost = useCallback(async () => {
    const url = getPostShareUrl(post.id);
    const message = questionBody ? `${questionBody}\n\n${url}` : url;
    try {
      await Share.share(Platform.OS === 'ios' ? { message, url } : { message });
    } catch {
      /* user cancelled or share unavailable */
    }
  }, [post.id, questionBody]);

  const handleMenuSharePress = useCallback(() => {
    triggerLightHaptic();
    closePostMenu();
    if (shareDelayTimerRef.current) {
      clearTimeout(shareDelayTimerRef.current);
    }
    shareDelayTimerRef.current = setTimeout(() => {
      shareDelayTimerRef.current = null;
      void handleSharePost();
    }, Platform.OS === 'ios' ? 320 : 50);
  }, [closePostMenu, handleSharePost]);

  const handleSendToAiStudio = useCallback(() => {
    triggerLightHaptic();
    navigation.navigate('AIStudio', {
      prefillText: questionBody || undefined,
      sourceAuthorName: post.user?.display_name ?? 'User',
      sourceAuthorAvatarUrl: post.user?.avatar_url ?? null,
      sourcePost: post,
      prefillNonce: Date.now(),
    });
  }, [navigation, post, questionBody]);

  const displayName = post.user?.display_name ?? 'User';
  const cardBg = isDark ? '#151521' : colors.surface;
  const cardBorder = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.92)';
  const glowGradId = `text-card-glow-${post.id}`;

  const bodyTextStyle = useMemo(
    () =>
      composeQuestionTextStyle({
        color: colors.text,
        fontSize: questionBody.length > 180 ? 17 : 21,
        lineHeight: questionBody.length > 180 ? 25 : 30,
        fontWeight: '600',
      }),
    [colors.text, questionBody.length],
  );

  return (
    <View style={styles.outerWrap}>
      <View
        style={[
          styles.cardShadowWrap,
          {
            backgroundColor: cardBg,
            shadowColor: isDark ? '#000000' : colors.primary,
            shadowOpacity: isDark ? 0.45 : 0.16,
          },
        ]}
      >
        <View
          style={[
            styles.cardRoot,
            {
              backgroundColor: cardBg,
              borderColor: cardBorder,
            },
          ]}
        >
          {/* Subtle corner ambient glow */}
          <View style={styles.cornerGlow} pointerEvents="none">
            <Svg width="100%" height="100%" preserveAspectRatio="none">
              <Defs>
                <RadialGradient id={glowGradId} cx="15%" cy="10%" rx="65%" ry="50%">
                  <Stop
                    offset="0"
                    stopColor={colors.primaryLight}
                    stopOpacity={isDark ? 0.18 : 0.14}
                  />
                  <Stop offset="1" stopColor={cardBg} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${glowGradId})`} />
            </Svg>
          </View>

          {/* Top controls: Grid toggle + Leaderboard rank on left, ... menu on right */}
          <View style={styles.topBar} pointerEvents="box-none">
            <View style={styles.topBarLeft} pointerEvents="box-none">
              {onToggleGrid ? (
                <SmartFeedGridToggleButton active={gridActive} onPress={onToggleGrid} variant="text" />
              ) : null}
              {leaderboardRank ? (
                <LeaderboardRankPill rank={leaderboardRank} variant="badge" />
              ) : null}
            </View>

            <TouchableOpacity
              style={styles.topMenuBtn}
              onPress={() => setPostMenuVisible(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Post options"
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Scrollable question text body */}
          <ScrollView
            style={[
              styles.bodyScroll,
              sortedAnswers.length > 0 ? { paddingRight: RAIL_BTN_SIZE + 8 } : null,
            ]}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
            bounces={false}
            onTouchStart={lockBodyScroll}
            onScrollBeginDrag={lockBodyScroll}
            onTouchEnd={unlockBodyScrollSoon}
            onTouchCancel={unlockBodyScrollSoon}
            onScrollEndDrag={unlockBodyScrollSoon}
            onMomentumScrollEnd={unlockBodyScrollSoon}
          >
            <QuestionBodyWithHashtags text={questionBody} style={bodyTextStyle} />
          </ScrollView>

          {/* Right vertical rail: AI model icons */}
          {sortedAnswers.length > 0 ? (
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
                      <AiModelLogo model={ans.model_name} size={AI_LOGO_SIZE} isDark={isDark} />
                      <View style={styles.aiPlainCountBadge}>
                        <Text
                          style={[
                            styles.aiPlainCountBadgeText,
                            { color: isDark ? '#FFFFFF' : colors.textSecondary },
                          ]}
                        >
                          {totalReacts > 99 ? '99+' : totalReacts}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {/* Bottom-left stack: Author avatar + name + Hook/Hooked + time + Surprised */}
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
                <View
                  style={[
                    styles.authorAvatar,
                    { borderColor: isDark ? 'rgba(255,255,255,0.45)' : colors.border },
                  ]}
                >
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
                    <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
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
                      borderless={!isDark ? false : true}
                    />
                  ) : null}
                </View>
                <View style={styles.timeRow}>
                  <PostVisibilityIcon
                    visibility={post.visibility}
                    color={colors.textTertiary}
                    size={11}
                  />
                  <Text style={[styles.timeText, { color: colors.textTertiary }]} numberOfLines={1}>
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
          </View>
        </View>
      </View>

      {/* Static below-card social bar */}
      <View style={styles.belowCardRow}>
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
              <Ionicons name="sparkles-outline" size={BELOW_ACTION_ICON_SIZE} color={colors.text} />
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
              <Ionicons name="arrow-redo-outline" size={BELOW_ACTION_ICON_SIZE} color={colors.text} />
            </View>
          </TouchableOpacity>
        </View>
      </View>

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
    borderRadius: TEXT_CARD_RADIUS,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 22,
    elevation: 10,
  },
  cardRoot: {
    flex: 1,
    width: '100%',
    borderRadius: TEXT_CARD_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cornerGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
  topMenuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flex: 1,
    marginTop: 52,
    marginBottom: 72,
    paddingHorizontal: 18,
  },
  bodyScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 12,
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
  railGlassBtnActive: {
    backgroundColor: 'rgba(108,92,231,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.72)',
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
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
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
    left: 16,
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
    flexShrink: 0,
  },
  authorAvatarInitial: {
    color: '#FFFFFF',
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
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  surprisedWrap: {
    marginTop: 5,
    marginBottom: 1,
    alignSelf: 'flex-start',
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

export const SmartFeedTextHero = memo(SmartFeedTextHeroComponent);
