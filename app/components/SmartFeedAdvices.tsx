import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Pressable,
  Platform,
  ActivityIndicator,
  Keyboard,
  Alert,
  ScrollView,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePostComments } from '../hooks/usePostComments';
import { fetchPostById, getReactionCounts } from '../lib/api';
import { prepareAiResponseText } from '../lib/decodeHtmlEntities';
import { registerImageViewerSplitSheet } from '../lib/imageViewerSplitRegistry';
import { supabase } from '../lib/supabase';
import { subscribePostReactionChanged, promptReportAdvice } from '../lib/postActions';
import { triggerSelectionHaptic } from '../lib/haptics';
import { SmartFeedSectionDivider } from './SmartFeedAiResponses';
import { SmartFeedAiResponses } from './SmartFeedAiResponses';
import { AiResponseContent } from './AiResponseContent';
import { AiModelLogo } from './AiModelLogo';
import { PremiumBlueMark } from './PremiumBlueMark';
import type { AiAnswer, Comment, ReactionCounts } from '../types/database';
import {
  AI_MODEL_ORDER,
  MODEL_BRAND,
  REACTIONS,
  getAnswerModelLabel,
  getModelAccent,
  type AiModelName,
} from '../types/models';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import {
  AI_MODEL_TIER_META,
  AI_MODEL_TIER_ORDER,
  getModelTierDisplayName,
  type AiModelTier,
} from '../constants/aiModelTier';
import {
  composeQuestionTextPadding,
  withMultilingualTextStyle,
} from '../lib/multilingualText';

type CommentWithReplies = Comment & { replies: CommentWithReplies[] };

function buildCommentTree(comments: Comment[]): CommentWithReplies[] {
  const idSet = new Set(comments.map((c) => c.id));
  const byParent = new Map<string | null, Comment[]>();

  for (const c of comments) {
    const parentKey = c.parent_id && idSet.has(c.parent_id) ? c.parent_id : null;
    if (!byParent.has(parentKey)) byParent.set(parentKey, []);
    byParent.get(parentKey)!.push(c);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  function toNode(c: Comment): CommentWithReplies {
    return { ...c, replies: (byParent.get(c.id) ?? []).map(toNode) };
  }

  return (byParent.get(null) ?? []).map(toNode);
}

function countThreadReplies(node: CommentWithReplies): number {
  let n = node.replies.length;
  for (const r of node.replies) n += countThreadReplies(r);
  return n;
}

type SmartFeedAdviceCardProps = {
  comment: Comment;
  depth: number;
  onReply?: (c: Comment) => void;
  onToggleLike?: (commentId: string) => void;
  onUserPress?: (userId: string) => void;
  canReply: boolean;
  canLike: boolean;
  viewerUserId?: string | null;
};

function formatShortAdviceTime(isoDate: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const secs = Math.floor(diffMs / 1000);
  if (secs < 60) return 'now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (days < 30) return `${weeks}w`;
  const months = Math.floor(days / 30);
  if (days < 365) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}

const MAX_ADVICE_WORDS = 40;
const MAX_ADVICE_CHARS = 224;

function truncateAdviceByWords(raw: string, maxWords = MAX_ADVICE_WORDS): {
  text: string;
  truncated: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { text: trimmed, truncated: false };
  const tokens = trimmed.match(/\S+|\s+/g) ?? [];
  let wordCount = 0;
  let cutIndex = trimmed.length;
  let didTruncate = false;

  let offset = 0;
  for (const tok of tokens) {
    const nextOffset = offset + tok.length;
    if (!/^\s+$/.test(tok)) {
      wordCount += 1;
      if (wordCount > maxWords || nextOffset > MAX_ADVICE_CHARS) {
        cutIndex = offset;
        didTruncate = true;
        break;
      }
    }
    offset = nextOffset;
  }

  if (!didTruncate) {
    return { text: trimmed, truncated: false };
  }

  let sliced = trimmed.slice(0, cutIndex).trimEnd();
  const fenceMatches = sliced.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    sliced = `${sliced}\n\`\`\``;
  }
  return { text: `${sliced}…`, truncated: true };
}

const MENTION_MAX_WORDS = 500;

function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function SmartFeedAdviceCard({
  comment,
  depth,
  onReply,
  onToggleLike,
  onUserPress,
  canReply,
  canLike,
  viewerUserId,
}: SmartFeedAdviceCardProps) {
  const { colors, isDark } = useTheme();
  const authorUserId = comment.user_id || comment.user?.id;
  const isNested = depth > 0;
  const aiMention = comment.ai_mention ?? null;
  const canReport = Boolean(viewerUserId);
  const [expanded, setExpanded] = useState(false);
  const [promptVisible, setPromptVisible] = useState(false);
  const preparedBody = useMemo(
    () => (aiMention ? prepareAiResponseText(comment.comment_text) : comment.comment_text),
    [aiMention, comment.comment_text],
  );
  const wordPreview = useMemo(() => truncateAdviceByWords(preparedBody), [preparedBody]);
  const displayBody = expanded || !wordPreview.truncated ? preparedBody : wordPreview.text;
  const liked = Boolean(comment.liked_by_me);
  const likesCount = comment.likes_count ?? 0;
  const heartColor = liked
    ? colors.primary
    : isDark
      ? 'rgba(255,255,255,0.45)'
      : colors.textTertiary;
  const actionMutedColor = isDark ? 'rgba(255,255,255,0.58)' : colors.textSecondary;
  const timeText = formatShortAdviceTime(comment.created_at);

  return (
    <View style={[styles.adviceRow, isNested ? styles.adviceRowNested : null]}>
      <TouchableOpacity
        style={styles.adviceAvatarTap}
        onPress={() => authorUserId && onUserPress?.(authorUserId)}
        activeOpacity={0.78}
        disabled={!authorUserId || !onUserPress}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        accessibilityRole="button"
        accessibilityLabel={`View ${comment.user?.display_name ?? 'user'} profile`}
      >
        <View
          style={[
            styles.adviceAvatar,
            isNested && styles.adviceAvatarNested,
            { backgroundColor: colors.primary },
          ]}
        >
          {comment.user?.avatar_url ? (
            <Image
              source={{ uri: comment.user.avatar_url }}
              style={styles.adviceAvatarImage}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Text
              style={[
                styles.adviceAvatarText,
                isNested && styles.adviceAvatarTextNested,
                { color: colors.white },
              ]}
            >
              {(comment.user?.display_name ?? 'U')[0].toUpperCase()}
            </Text>
          )}
        </View>
      </TouchableOpacity>

      <View style={styles.adviceContent}>
        <View style={styles.adviceHeader}>
          <TouchableOpacity
            style={styles.adviceNameTap}
            onPress={() => authorUserId && onUserPress?.(authorUserId)}
            activeOpacity={0.78}
            disabled={!authorUserId || !onUserPress}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`View ${comment.user?.display_name ?? 'user'} profile`}
          >
            <Text style={[styles.adviceName, { color: colors.text }]} numberOfLines={1}>
              {comment.user?.display_name ?? 'User'}
            </Text>
            {comment.user?.is_premium ? <PremiumBlueMark size={13} /> : null}
            {aiMention ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text
                  style={[
                    styles.mentionByUser,
                    {
                      color: isDark ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.58)',
                      fontWeight: '600',
                    },
                  ]}
                >
                  ·
                </Text>
                <AiModelLogo model={aiMention.model_name} size={13} isDark={isDark} />
                <Text
                  style={[
                    styles.mentionByUser,
                    {
                      color: isDark ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.58)',
                      fontWeight: '600',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {getAnswerModelLabel(aiMention.model_name)}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
          <Text style={[styles.adviceTime, { color: colors.textTertiary }]}>
            {timeText}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => wordPreview.truncated && setExpanded((v) => !v)}
          disabled={!wordPreview.truncated}
          activeOpacity={0.82}
          accessibilityRole={wordPreview.truncated ? 'button' : undefined}
          accessibilityLabel={
            wordPreview.truncated ? (expanded ? 'See less' : 'See more') : undefined
          }
        >
          {aiMention ? (
            <AiResponseContent
              text={displayBody}
              textStyle={[styles.aiMentionBody, { color: colors.text }]}
            />
          ) : (
            <Text
              style={[styles.adviceBody, { color: colors.text }]}
              {...(Platform.OS === 'android' ? ({ textBreakStrategy: 'highQuality' } as const) : {})}
            >
              {displayBody}
            </Text>
          )}
        </TouchableOpacity>
        {wordPreview.truncated ? (
          <TouchableOpacity
            onPress={() => setExpanded((v) => !v)}
            style={styles.seeMoreBtn}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 10 }}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'See less' : 'See more'}
          >
            <Text style={[styles.seeMoreText, { color: colors.primary }]}>
              {expanded ? 'See less' : 'See more'}
            </Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.adviceActionsRow}>
          <View style={styles.adviceActionsLeft}>
            <TouchableOpacity
              onPress={() => {
                if (!canLike) return;
                triggerSelectionHaptic();
                onToggleLike?.(comment.id);
              }}
              disabled={!canLike}
              style={styles.adviceActionBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={liked ? `Unlike advice, ${likesCount} likes` : `Like advice, ${likesCount} likes`}
            >
              <Ionicons name="heart" size={16} color={heartColor} />
              <Text
                style={[
                  styles.adviceActionText,
                  { color: liked ? colors.primary : actionMutedColor },
                ]}
              >
                {likesCount}
              </Text>
            </TouchableOpacity>

            {canReply && onReply ? (
              <TouchableOpacity
                onPress={() => onReply(comment)}
                style={styles.adviceActionBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Reply to this advice"
              >
                <Ionicons name="arrow-undo-outline" size={15} color={actionMutedColor} />
                <Text style={[styles.adviceActionText, { color: actionMutedColor }]}>Reply</Text>
              </TouchableOpacity>
            ) : null}

            {aiMention && aiMention.prompt_text ? (
              <TouchableOpacity
                onPress={() => setPromptVisible((v) => !v)}
                style={styles.adviceActionBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ expanded: promptVisible }}
                accessibilityLabel={promptVisible ? 'Hide user prompt' : 'Show user prompt'}
              >
                <Ionicons
                  name={promptVisible ? 'text' : 'text-outline'}
                  size={14}
                  color={promptVisible ? colors.primary : actionMutedColor}
                />
                <Text
                  style={[
                    styles.adviceActionText,
                    { color: promptVisible ? colors.primary : actionMutedColor },
                  ]}
                >
                  Prompt
                </Text>
              </TouchableOpacity>
            ) : null}

            {canReport ? (
              <TouchableOpacity
                onPress={() => promptReportAdvice(comment.id)}
                style={styles.adviceActionBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Report this advice"
              >
                <Ionicons name="flag-outline" size={14} color={actionMutedColor} />
                <Text style={[styles.adviceActionText, { color: actionMutedColor }]}>Report</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {aiMention && aiMention.prompt_text && promptVisible ? (
          <View
            style={[
              styles.promptPreviewCard,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.borderLight,
                borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
              },
            ]}
          >
            <View style={styles.promptPreviewHeader}>
              <Ionicons name="sparkles" size={12} color={colors.primary} />
              <Text style={[styles.promptPreviewLabel, { color: colors.textSecondary }]}>
                {comment.user?.display_name ?? 'User'}'s prompt to {getAnswerModelLabel(aiMention.model_name)}
              </Text>
            </View>
            <Text style={[styles.promptPreviewText, { color: colors.text }]}>
              {aiMention.prompt_text}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function SmartFeedAdviceThread({
  node,
  depth,
  onReply,
  onToggleLike,
  onUserPress,
  canReply,
  canLike,
  viewerUserId,
  showDivider = false,
}: {
  node: CommentWithReplies;
  depth: number;
  onReply?: (c: Comment) => void;
  onToggleLike?: (commentId: string) => void;
  onUserPress?: (userId: string) => void;
  canReply: boolean;
  canLike: boolean;
  viewerUserId?: string | null;
  showDivider?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const [visibleReplyCount, setVisibleReplyCount] = useState(0);
  const replyCount = countThreadReplies(node);
  const hasReplies = node.replies.length > 0;
  const visibleReplies = node.replies.slice(0, visibleReplyCount);
  const remainingDirectReplies = Math.max(0, node.replies.length - visibleReplyCount);
  const nextBatchSize = Math.min(3, remainingDirectReplies);
  const dividerColor = isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight;

  return (
    <View
      style={[
        depth > 0 ? styles.threadNested : styles.threadItem,
        showDivider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: dividerColor },
      ]}
    >
      <SmartFeedAdviceCard
        comment={node}
        depth={depth}
        onReply={onReply}
        onToggleLike={onToggleLike}
        onUserPress={onUserPress}
        canReply={canReply}
        canLike={canLike}
        viewerUserId={viewerUserId}
      />
      {hasReplies ? (
        <>
          {visibleReplyCount > 0 ? (
            <View style={styles.repliesStack}>
              {visibleReplies.map((reply) => (
                <SmartFeedAdviceThread
                  key={reply.id}
                  node={reply}
                  depth={depth + 1}
                  onReply={onReply}
                  onToggleLike={onToggleLike}
                  onUserPress={onUserPress}
                  canReply={canReply}
                  canLike={canLike}
                  viewerUserId={viewerUserId}
                />
              ))}
            </View>
          ) : null}
          <View style={styles.repliesControlsRow}>
            {remainingDirectReplies > 0 ? (
              <TouchableOpacity
                onPress={() => setVisibleReplyCount((v) => Math.min(node.replies.length, v + 3))}
                style={styles.repliesToggle}
                accessibilityRole="button"
                accessibilityState={{ expanded: visibleReplyCount > 0 }}
                accessibilityLabel={
                  visibleReplyCount === 0
                    ? `Show ${replyCount} replies`
                    : `Show ${nextBatchSize} more replies`
                }
              >
                <View style={[styles.repliesLine, { backgroundColor: colors.primaryLight }]} />
                <Text style={[styles.repliesToggleText, { color: colors.primary }]}>
                  {visibleReplyCount === 0
                    ? `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`
                    : `View ${nextBatchSize} more ${nextBatchSize === 1 ? 'reply' : 'replies'}`}
                </Text>
                <Ionicons name="chevron-down" size={14} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
            {visibleReplyCount > 0 ? (
              <TouchableOpacity
                onPress={() => setVisibleReplyCount(0)}
                style={[
                  styles.repliesToggle,
                  remainingDirectReplies > 0 && { marginLeft: Spacing.sm },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Hide replies"
              >
                {remainingDirectReplies === 0 ? (
                  <View style={[styles.repliesLine, { backgroundColor: colors.primaryLight }]} />
                ) : null}
                <Text style={[styles.repliesToggleText, { color: colors.primary }]}>
                  Hide replies
                </Text>
                <Ionicons name="chevron-up" size={14} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

type AdviceSectionTab = 'advice' | 'ai_responses';
type AdviceFilter = 'all' | 'viral' | 'recent';

const ADVICE_FILTER_OPTIONS: { key: AdviceFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'viral', label: 'Viral' },
  { key: 'recent', label: 'Recent' },
];

function countAiResponses(answers: AiAnswer[]): number {
  return AI_MODEL_ORDER.filter((model) => answers.some((answer) => answer.model_name === model)).length;
}

type SmartFeedAdvicesProps = {
  postId: string;
  adviceCount: number;
  aiAnswers?: AiAnswer[];
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  onUserPress?: (userId: string) => void;
  /** Fills the author row slot (no section divider, tighter top spacing). */
  replacesAuthorSlot?: boolean;
  /** Bottom sheet card vs inline section in the feed card. */
  presentation?: 'inline' | 'sheet';
  /** Close control for sheet presentation. */
  onClose?: () => void;
  /** Passed from sheet wrapper — affects keyboard dock offset on Android. */
  sheetHost?: 'modal' | 'overlay';
  /** Shared UI-thread scroll Y value used by the sheet wrapper for scroll-down-to-close. */
  sheetScrollOffsetY?: SharedValue<number>;
  /** Pan gesture for dragging the sheet tab header downward to close. */
  sheetHeaderPanGesture?: ReturnType<typeof Gesture.Pan>;
  /** Pan gesture composed simultaneously with the inner ScrollView for pull-down-at-top dismiss. */
  sheetScrollDismissGesture?: ReturnType<typeof Gesture.Pan>;
  /** Scroll the advice composer into view when the input is focused (keyboard). */
  onComposerFocus?: () => void;
  composerAnchorRef?: React.RefObject<View | null>;
  initialTab?: AdviceSectionTab;
  initialModel?: AiModelName | null;
};

function SmartFeedAdvicesComponent({
  postId,
  adviceCount,
  aiAnswers,
  blockSiblingPressRef,
  onUserPress,
  replacesAuthorSlot = false,
  presentation = 'inline',
  onClose,
  onComposerFocus,
  composerAnchorRef,
  sheetHost = 'modal',
  sheetScrollOffsetY,
  sheetHeaderPanGesture,
  sheetScrollDismissGesture,
  initialTab = 'advice',
  initialModel = null,
}: SmartFeedAdvicesProps) {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { comments, text, setText, sending, handleSend, replyTo, setReplyTo, toggleLike } =
    usePostComments(postId);
  const tree = useMemo(() => buildCommentTree(comments), [comments]);
  const [adviceFilter, setAdviceFilter] = useState<AdviceFilter>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [postReactionCounts, setPostReactionCounts] = useState<ReactionCounts>({
    funny: 0,
    smart: 0,
    god: 0,
  });
  const filteredTree = useMemo(() => {
    const uid = user?.id ?? null;
    const ownNodes = uid ? tree.filter((n) => n.user_id === uid) : [];
    const otherNodes = uid ? tree.filter((n) => n.user_id !== uid) : tree;

    const sortedOwn = [...ownNodes].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    let sortedOthers = otherNodes;
    if (adviceFilter === 'viral') {
      sortedOthers = [...otherNodes].sort(
        (a, b) =>
          (b.likes_count ?? 0) - (a.likes_count ?? 0) ||
          countThreadReplies(b) - countThreadReplies(a) ||
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    } else if (adviceFilter === 'recent') {
      sortedOthers = [...otherNodes].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    }

    return [...sortedOwn, ...sortedOthers];
  }, [adviceFilter, tree, user?.id]);
  const canReply = Boolean(user);
  const displayCount = Math.max(adviceCount, comments.length);
  const isSheet = presentation === 'sheet';
  const [activeTab, setActiveTab] = useState<AdviceSectionTab>(initialTab);
  const [aiModelExpanded, setAiModelExpanded] = useState(false);
  const [resolvedAiAnswers, setResolvedAiAnswers] = useState<AiAnswer[]>(aiAnswers ?? []);
  const [aiAnswersLoading, setAiAnswersLoading] = useState(false);
  const aiResponseCount = useMemo(() => countAiResponses(resolvedAiAnswers), [resolvedAiAnswers]);
  const scrollYShared = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);

  useEffect(() => {
    setActiveTab(initialTab);
    setAiAnswersLoading(false);
    setFilterMenuOpen(false);
    scrollYShared.value = 0;
    if (sheetScrollOffsetY) sheetScrollOffsetY.value = 0;
  }, [initialTab, postId, scrollYShared, sheetScrollOffsetY]);

  useEffect(() => {
    scrollYShared.value = 0;
    setFilterMenuOpen(false);
    if (sheetScrollOffsetY) sheetScrollOffsetY.value = 0;
  }, [activeTab, scrollYShared, sheetScrollOffsetY]);

  const handleSheetScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const y = Math.max(0, e.contentOffset.y);
      scrollYShared.value = y;
      if (sheetScrollOffsetY) {
        sheetScrollOffsetY.value = y;
      }
    },
  });

  const smallScrollThumbStyle = useAnimatedStyle(() => {
    const vh = viewportHeight.value;
    const ch = contentHeight.value;
    if (vh <= 0 || ch <= vh + 4) {
      return { opacity: 0, height: 0, transform: [{ translateY: 0 }] };
    }
    const thumbH = Math.max(18, Math.min(40, (vh / ch) * vh * 0.38));
    const maxScroll = Math.max(1, ch - vh);
    const maxTravel = Math.max(0, vh - thumbH - 8);
    const y = 4 + Math.min(maxTravel, Math.max(0, (scrollYShared.value / maxScroll) * maxTravel));
    return {
      opacity: 0.45,
      height: thumbH,
      transform: [{ translateY: y }],
    };
  });

  useEffect(() => {
    setResolvedAiAnswers(aiAnswers ?? []);
  }, [postId, aiAnswers]);

  useEffect(() => {
    let cancelled = false;
    const refreshCounts = () => {
      getReactionCounts(postId)
        .then((counts) => {
          if (!cancelled) setPostReactionCounts(counts);
        })
        .catch(() => {
          /* ignore */
        });
    };
    refreshCounts();
    const unsub = subscribePostReactionChanged((detail) => {
      if (detail.postId === postId) {
        setPostReactionCounts(detail.reaction_counts);
      }
    });
    const channel = supabase
      .channel(`post-reactions-status-${postId}-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reactions', filter: `post_id=eq.${postId}` },
        () => {
          refreshCounts();
        },
      )
      .subscribe();
    return () => {
      cancelled = true;
      unsub();
      supabase.removeChannel(channel);
    };
  }, [postId]);

  const insets = useSafeAreaInsets();
  const composerInputRef = useRef<TextInput>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const isProUser = Boolean(user?.is_premium);
  const [mentionModel, setMentionModel] = useState<AiModelName | null>(null);
  const [mentionTier, setMentionTier] = useState<AiModelTier>('normal');
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
  const [pickerBrand, setPickerBrand] = useState<AiModelName>('claude');
  const [mentionQuery, setMentionQuery] = useState('');

  useEffect(() => {
    if (!isSheet) return;
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const subHide = Keyboard.addListener(hideEvt, () => setKeyboardHeight(0));
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [isSheet]);

  useEffect(() => {
    if (!composerFocused) return;
    const frame = requestAnimationFrame(() => {
      composerInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [composerFocused]);

  const openComposer = useCallback(() => {
    onComposerFocus?.();
    setComposerFocused(true);
  }, [onComposerFocus]);

  const closeComposer = useCallback(() => {
    setComposerFocused(false);
    Keyboard.dismiss();
  }, []);

  const onCancelReply = useCallback(() => setReplyTo(null), [setReplyTo]);

  const onReplyToAdvice = useCallback(
    (c: Comment) => {
      setReplyTo(c);
      openComposer();
    },
    [setReplyTo, openComposer],
  );

  const onSendAdvice = useCallback(async () => {
    if ((!text.trim() && !mentionModel) || sending) return;
    const activeMention = isProUser ? mentionModel : null;
    if (activeMention && countWords(text) > MENTION_MAX_WORDS) {
      Alert.alert(
        'Word limit reached',
        `AI mention prompts can be at most ${MENTION_MAX_WORDS} words.`,
      );
      return;
    }
    await handleSend(activeMention, undefined, activeMention ? mentionTier : undefined);
    setMentionModel(null);
    setMentionPickerOpen(false);
    closeComposer();
  }, [text, mentionModel, mentionTier, isProUser, sending, handleSend, closeComposer]);

  const handleComposerTextChange = useCallback(
    (next: string) => {
      setText(next);
      if (!isProUser) return;
      const match = next.match(/(?:^|\s)@([a-zA-Z]*)$/);
      if (match) {
        setMentionQuery(match[1].toLowerCase());
        setMentionPickerOpen(true);
      } else if (mentionPickerOpen) {
        setMentionPickerOpen(false);
      }
    },
    [isProUser, mentionPickerOpen, setText],
  );

  const handleSelectMentionModel = useCallback(
    (model: AiModelName) => {
      setMentionModel(model);
      setMentionPickerOpen(false);
      setMentionQuery('');
      setText((prev) => prev.replace(/(?:^|\s)@[a-zA-Z]*$/, (m) => (m.startsWith(' ') ? ' ' : '')).trimStart());
      composerInputRef.current?.focus();
    },
    [setText],
  );

  const filteredMentionModels = useMemo(() => {
    if (!mentionQuery) return AI_MODEL_ORDER;
    const matching = AI_MODEL_ORDER.filter(
      (m) =>
        m.toLowerCase().includes(mentionQuery) ||
        MODEL_BRAND[m].toLowerCase().includes(mentionQuery),
    );
    return matching.length > 0 ? matching : AI_MODEL_ORDER;
  }, [mentionQuery]);

  const selectTab = useCallback(
    async (tab: AdviceSectionTab) => {
      if (tab === activeTab) return;
      if (tab === 'advice') {
        setActiveTab('advice');
        return;
      }
      closeComposer();
      setActiveTab('ai_responses');
      if (resolvedAiAnswers.length > 0 || aiAnswersLoading) return;
      setAiAnswersLoading(true);
      try {
        const fresh = await fetchPostById(postId);
        setResolvedAiAnswers(fresh?.ai_answers ?? []);
      } finally {
        setAiAnswersLoading(false);
      }
    },
    [activeTab, aiAnswersLoading, closeComposer, postId, resolvedAiAnswers.length],
  );

  const handleSwipeBackToAdvices = useCallback(() => {
    void selectTab('advice');
  }, [selectTab]);

  const tabSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(activeTab === 'advice' || !aiModelExpanded)
        .activeOffsetX([-28, 28])
        .failOffsetY([-14, 14])
        .onEnd((e) => {
          const goRightToAi = e.translationX < -45 || e.velocityX < -450;
          const goLeftToAdvice = e.translationX > 45 || e.velocityX > 450;
          if (goRightToAi && activeTab === 'advice') {
            runOnJS(selectTab)('ai_responses');
          } else if (goLeftToAdvice && activeTab === 'ai_responses') {
            runOnJS(selectTab)('advice');
          }
        }),
    [activeTab, aiModelExpanded, selectTab],
  );

  const composedSheetScrollGesture = useMemo(() => {
    const nativeScroll = Gesture.Native();
    if (!sheetScrollDismissGesture) {
      return Gesture.Simultaneous(nativeScroll, tabSwipeGesture);
    }
    return Gesture.Simultaneous(nativeScroll, sheetScrollDismissGesture, tabSwipeGesture);
  }, [sheetScrollDismissGesture, tabSwipeGesture]);

  const shellBackground = isDark ? colors.surfaceElevated : colors.surface;
  const shellBorder = isDark ? colors.border : colors.borderLight;
  const composerInputBackground = isDark ? colors.inputBackground : colors.white;
  const composerInputBorder = colors.border;
  const composerPlaceholder = 'Leave your advice';
  const keyboardOpen = keyboardHeight > 0;
  const sheetComposerBottom =
    keyboardOpen && (Platform.OS === 'ios' || sheetHost === 'overlay') ? keyboardHeight : 0;
  const sheetScrollBottomPad =
    activeTab === 'advice' ? (keyboardOpen ? Spacing.md : 88) : Spacing.md;

  const renderComposerFields = (inputRef: React.RefObject<TextInput | null>) => (
    <>
      {isProUser && mentionPickerOpen ? (
        <View
          style={[
            styles.mentionPickerBar,
            {
              backgroundColor: isDark ? 'rgba(24, 24, 30, 0.98)' : colors.surface,
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.border,
              shadowColor: colors.black,
            },
          ]}
        >
          {(() => {
            const activeBrand = filteredMentionModels.includes(pickerBrand)
              ? pickerBrand
              : filteredMentionModels[0] ?? 'claude';
            const sameName =
              getModelTierDisplayName(activeBrand, 'normal') ===
              getModelTierDisplayName(activeBrand, 'latest');
            const tiersToShow = sameName ? (['normal'] as const) : AI_MODEL_TIER_ORDER;
            return (
              <>
                <View
                  style={[
                    styles.mentionBrandTabBar,
                    {
                      borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
                    },
                  ]}
                >
                  {filteredMentionModels.map((model) => {
                    const isTabActive = model === activeBrand;
                    const accent = getModelAccent(model, colors);
                    return (
                      <TouchableOpacity
                        key={model}
                        onPress={() => setPickerBrand(model)}
                        activeOpacity={0.78}
                        style={[
                          styles.mentionBrandTab,
                          isTabActive
                            ? {
                                backgroundColor: isDark
                                  ? 'rgba(255,255,255,0.12)'
                                  : 'rgba(15,23,42,0.07)',
                                borderColor: accent + '55',
                              }
                            : null,
                        ]}
                      >
                        <AiModelLogo model={model} size={13} isDark={isDark} />
                        <Text
                          style={[
                            styles.mentionBrandTabText,
                            { color: isTabActive ? colors.text : colors.textTertiary },
                          ]}
                          numberOfLines={1}
                        >
                          {MODEL_BRAND[model]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <ScrollView
                  style={styles.mentionPickerScroll}
                  contentContainerStyle={styles.mentionPickerScrollContent}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  {tiersToShow.map((tier) => {
                    const isSelected = mentionModel === activeBrand && mentionTier === tier;
                    const modelLabel = getModelTierDisplayName(activeBrand, tier);
                    const subtitle =
                      tier === 'latest'
                        ? 'Deep thinking for complex advice'
                        : 'Quick answers without the wait';
                    return (
                      <TouchableOpacity
                        key={`${activeBrand}-${tier}`}
                        onPress={() => {
                          setMentionTier(tier);
                          handleSelectMentionModel(activeBrand);
                        }}
                        activeOpacity={0.78}
                        style={[
                          styles.mentionOptionRow,
                          isSelected
                            ? {
                                backgroundColor: isDark
                                  ? 'rgba(255,255,255,0.09)'
                                  : 'rgba(15,23,42,0.06)',
                              }
                            : null,
                        ]}
                      >
                        <View style={styles.mentionOptionTextCol}>
                          <View style={styles.mentionOptionTitleRow}>
                            <Text style={[styles.mentionOptionTitle, { color: colors.text }]}>
                              {modelLabel}
                            </Text>
                            {tier === 'latest' ? (
                              <View
                                style={[
                                  styles.mentionNewBadge,
                                  {
                                    backgroundColor: isDark
                                      ? 'rgba(255,255,255,0.12)'
                                      : 'rgba(15,23,42,0.08)',
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.mentionNewBadgeText,
                                    { color: colors.textSecondary },
                                  ]}
                                >
                                  LATEST
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text
                            style={[styles.mentionOptionSub, { color: colors.textTertiary }]}
                            numberOfLines={1}
                          >
                            {subtitle}
                          </Text>
                        </View>
                        {isSelected ? (
                          <Ionicons name="checkmark" size={18} color={colors.text} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            );
          })()}
        </View>
      ) : null}

      {isProUser && mentionModel ? (
        <View style={[styles.selectedMentionRow, { justifyContent: 'space-between', alignItems: 'center' }]}>
          <View
            style={[
              styles.selectedMentionChip,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.border,
              },
            ]}
          >
            <TouchableOpacity
              onPress={() => {
                setPickerBrand(mentionModel);
                setMentionPickerOpen((v) => !v);
              }}
              activeOpacity={0.78}
              style={styles.selectedMentionTrigger}
              accessibilityRole="button"
              accessibilityLabel="Change AI model"
            >
              <AiModelLogo model={mentionModel} size={14} isDark={isDark} />
              <Text style={[styles.selectedMentionText, { color: colors.text }]}>
                {MODEL_BRAND[mentionModel]}{' '}
                <Text style={{ color: colors.textSecondary, fontWeight: '500' }}>
                  {getModelTierDisplayName(mentionModel, mentionTier)}
                </Text>
              </Text>
              <Ionicons
                name={mentionPickerOpen ? 'chevron-down' : 'chevron-up'}
                size={13}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMentionModel(null);
                setMentionPickerOpen(false);
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel="Remove AI mention"
            >
              <Ionicons name="close-circle" size={15} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>
          <Text
            style={[
              styles.selectedMentionText,
              {
                color:
                  countWords(text) > MENTION_MAX_WORDS
                    ? colors.error
                    : colors.textTertiary,
                fontWeight: countWords(text) > MENTION_MAX_WORDS ? '600' : '400',
              },
            ]}
          >
            {countWords(text)}/{MENTION_MAX_WORDS} words
          </Text>
        </View>
      ) : null}

      {replyTo ? (
        <View style={[styles.replyBanner, { backgroundColor: colors.borderLight, borderColor: shellBorder }]}>
          <Ionicons name="return-down-forward" size={15} color={colors.primary} />
          <View style={styles.replyBannerText}>
            <Text style={[styles.replyBannerLabel, { color: colors.textSecondary }]} numberOfLines={1}>
              Replying to {replyTo.user?.display_name ?? 'User'}
              {replyTo.ai_mention ? ` · ${getAnswerModelLabel(replyTo.ai_mention.model_name)}` : ''}
            </Text>
            <View style={styles.replyBannerRichWrap}>
              <AiResponseContent
                text={truncateAdviceByWords(prepareAiResponseText(replyTo.comment_text), 20).text}
                textStyle={[styles.replyBannerPreview, { color: colors.textTertiary }]}
              />
            </View>
          </View>
          <TouchableOpacity
            onPress={onCancelReply}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Cancel reply"
          >
            <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      ) : null}

      <View
        style={[
          styles.composerPill,
          {
            backgroundColor: isDark ? 'rgba(30, 30, 42, 0.88)' : 'rgba(255, 255, 255, 0.94)',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.1)',
            shadowColor: colors.black,
          },
        ]}
      >
        <View style={[styles.composerAvatar, { backgroundColor: colors.primary }]}>
          {user?.avatar_url ? (
            <Image
              source={{ uri: user.avatar_url }}
              style={styles.adviceAvatarImage}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Text style={[styles.composerAvatarText, { color: colors.white }]}>
              {(user?.display_name ?? 'U')[0].toUpperCase()}
            </Text>
          )}
        </View>
        <TextInput
          ref={inputRef}
          style={[
            styles.composerInput,
            {
              color: colors.text,
            },
          ]}
          value={text}
          onChangeText={handleComposerTextChange}
          placeholder={composerPlaceholder}
          placeholderTextColor={colors.textTertiary}
          multiline
          maxLength={500}
          selectionColor={colors.primary}
          onFocus={openComposer}
          onBlur={() => setComposerFocused(false)}
          {...(Platform.OS === 'android'
            ? { textAlignVertical: 'center' as const, includeFontPadding: false }
            : {})}
        />
        {isProUser ? (
          <TouchableOpacity
            onPress={() => {
              setMentionQuery('');
              setMentionPickerOpen((v) => !v);
            }}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            style={[
              styles.mentionTriggerBtn,
              mentionPickerOpen && { backgroundColor: colors.primary + '22' },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Mention AI model"
          >
            <Text style={[styles.mentionTriggerText, { color: colors.primary }]}>@</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={onSendAdvice}
          disabled={(!text.trim() && !mentionModel) || sending}
          style={[
            styles.sendButton,
            {
              backgroundColor: colors.primary,
              opacity: (!text.trim() && !mentionModel) || sending ? 0.45 : 1,
            },
          ]}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={replyTo ? 'Send reply' : 'Send advice'}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Ionicons name="arrow-up" size={18} color={colors.white} />
          )}
        </TouchableOpacity>
      </View>
    </>
  );

  const composerBlock = user && activeTab === 'advice' ? (
    <View
      ref={composerAnchorRef}
      collapsable={false}
      style={[
        styles.composerWrap,
        isSheet && styles.composerWrapSheet,
        isSheet && keyboardOpen && styles.composerWrapSheetKeyboard,
        !isSheet && { borderTopColor: shellBorder, backgroundColor: shellBackground },
      ]}
    >
      {renderComposerFields(composerInputRef)}
    </View>
  ) : null;

  const threadContent =
    filteredTree.length === 0 ? (
      <View style={[styles.emptyState, isSheet && styles.emptyStateSheet]}>
        <View style={[styles.emptyIconRing, { backgroundColor: colors.borderLight }]}>
          <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.textTertiary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>No advices yet</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
          Share your perspective — be the first to leave advice.
        </Text>
      </View>
    ) : (
      <View style={styles.threadList}>
        {filteredTree.map((node, idx) => (
          <SmartFeedAdviceThread
            key={node.id}
            node={node}
            depth={0}
            onReply={onReplyToAdvice}
            onToggleLike={toggleLike}
            onUserPress={onUserPress}
            canReply={canReply}
            canLike={canReply}
            viewerUserId={user?.id}
            showDivider={idx < filteredTree.length - 1}
          />
        ))}
      </View>
    );

  const aiResponsesContent =
    aiAnswersLoading ? (
      <View style={[styles.emptyState, isSheet && styles.emptyStateSheet]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[styles.emptyBody, { color: colors.textSecondary, marginTop: Spacing.sm }]}>
          Loading AI responses…
        </Text>
      </View>
    ) : aiResponseCount === 0 ? (
      <View style={[styles.emptyState, isSheet && styles.emptyStateSheet]}>
        <View style={[styles.emptyIconRing, { backgroundColor: colors.borderLight }]}>
          <Ionicons name="sparkles-outline" size={22} color={colors.textTertiary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>No AI responses yet</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
          AI model answers will appear here once they are ready.
        </Text>
      </View>
    ) : (
      <View style={styles.aiResponsesWrap}>
        <SmartFeedAiResponses
          postId={postId}
          answers={resolvedAiAnswers}
          blockSiblingPressRef={blockSiblingPressRef}
          embedded
          initialModel={initialModel}
          onAnswerToggle={setAiModelExpanded}
          onSwipeBackToAdvices={handleSwipeBackToAdvices}
        />
      </View>
    );

  const panelContent = activeTab === 'advice' ? threadContent : aiResponsesContent;

  const Root = isSheet ? View : Pressable;

  const activeFilterLabel =
    ADVICE_FILTER_OPTIONS.find((opt) => opt.key === adviceFilter)?.label ?? 'All';

  const headerTabs = (
    <View style={styles.tabBar}>
      <View
        style={[
          styles.tabDivider,
          { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : colors.borderLight },
        ]}
      />

      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => {
          setFilterMenuOpen(false);
          void selectTab('advice');
        }}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'advice' }}
        accessibilityLabel={`${displayCount} Advices`}
      >
        <Text
          style={[
            styles.tabLabel,
            {
              color: activeTab === 'advice' ? colors.text : colors.textTertiary,
              fontWeight: activeTab === 'advice' ? '700' : '600',
            },
          ]}
          numberOfLines={1}
        >
          {`${displayCount} Advices`}
        </Text>
        <View
          style={[
            styles.tabIndicator,
            {
              backgroundColor: activeTab === 'advice' ? colors.primary : 'transparent',
            },
          ]}
        />
      </TouchableOpacity>

      <View
        style={[
          styles.tabDivider,
          { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : colors.borderLight },
        ]}
      />

      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => {
          setFilterMenuOpen(false);
          void selectTab('ai_responses');
        }}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'ai_responses' }}
        accessibilityLabel={`${aiResponseCount} AI Responses`}
      >
        <Text
          style={[
            styles.tabLabel,
            {
              color: activeTab === 'ai_responses' ? colors.text : colors.textTertiary,
              fontWeight: activeTab === 'ai_responses' ? '700' : '600',
            },
          ]}
          numberOfLines={1}
        >
          {`${aiResponseCount} AI Responses`}
        </Text>
        <View
          style={[
            styles.tabIndicator,
            {
              backgroundColor: activeTab === 'ai_responses' ? colors.primary : 'transparent',
            },
          ]}
        />
      </TouchableOpacity>
    </View>
  );

  return (
    <Root
      style={[
        styles.wrap,
        replacesAuthorSlot && styles.wrapAuthorSlot,
        isSheet && styles.wrapSheet,
      ]}
      {...(isSheet
        ? {}
        : {
          collapsable: false,
          android_ripple: null,
          onPressIn: () => {
            if (blockSiblingPressRef) blockSiblingPressRef.current = true;
          },
          onPressOut: () => {
            setTimeout(() => {
              if (blockSiblingPressRef) blockSiblingPressRef.current = false;
            }, 120);
          },
          onPress: () => {
            /* absorb taps so the card does not open post detail */
          },
        })}
    >
      {replacesAuthorSlot || isSheet ? null : <SmartFeedSectionDivider dividerId={`${postId}-advices`} />}

      {isSheet && sheetHeaderPanGesture ? (
        <GestureDetector gesture={sheetHeaderPanGesture}>
          <View
            style={[
              styles.sectionHeader,
              styles.sectionHeaderSheet,
              { borderBottomColor: colors.borderLight },
            ]}
          >
            {headerTabs}
          </View>
        </GestureDetector>
      ) : (
        <View
          style={[
            styles.sectionHeader,
            isSheet && styles.sectionHeaderSheet,
            { borderBottomColor: colors.borderLight },
          ]}
        >
          {headerTabs}
        </View>
      )}

      {activeTab === 'advice' ? (
        <View style={[styles.subHeaderRow, { borderBottomColor: colors.borderLight }]}>
          <TouchableOpacity
            style={[
              styles.filterPill,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
                borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
              },
            ]}
            onPress={() => setFilterMenuOpen((v) => !v)}
            activeOpacity={0.75}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={`Filter advices: ${activeFilterLabel}`}
          >
            <Text style={[styles.filterPillText, { color: colors.text }]}>{activeFilterLabel}</Text>
            <Ionicons
              name={filterMenuOpen ? 'chevron-up' : 'chevron-down'}
              size={12}
              color={colors.textSecondary}
            />
          </TouchableOpacity>

          <View style={styles.reactionsStatusRow}>
            {REACTIONS.map((r) => (
              <View
                key={r.type}
                style={[
                  styles.reactionStatusChip,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.borderLight,
                  },
                ]}
              >
                <Text style={styles.reactionStatusEmoji}>{r.emoji}</Text>
                <Text style={[styles.reactionStatusCount, { color: colors.textSecondary }]}>
                  {postReactionCounts[r.type] ?? 0}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {filterMenuOpen && activeTab === 'advice' ? (
        <>
          <Pressable
            style={styles.filterBackdrop}
            onPress={() => setFilterMenuOpen(false)}
          />
          <View
            style={[
              styles.filterDropdown,
              {
                backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.border,
              },
            ]}
          >
            {ADVICE_FILTER_OPTIONS.map((opt) => {
              const selected = adviceFilter === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={styles.filterDropdownItem}
                  onPress={() => {
                    setAdviceFilter(opt.key);
                    setFilterMenuOpen(false);
                  }}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.filterDropdownText,
                      {
                        color: selected ? colors.primary : colors.text,
                        fontWeight: selected ? '700' : '500',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {selected ? <Ionicons name="checkmark" size={14} color={colors.primary} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      ) : null}

      {isSheet ? (
        <>
          <View
            style={[
              styles.sheetCard,
              {
                marginBottom: sheetScrollBottomPad,
              },
            ]}
          >
            {composedSheetScrollGesture ? (
              <GestureDetector gesture={composedSheetScrollGesture}>
                <Animated.ScrollView
                  key={activeTab}
                  style={styles.sheetScroll}
                  contentContainerStyle={[
                    styles.sheetScrollContent,
                    { paddingBottom: Spacing.md },
                  ]}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                  bounces={false}
                  overScrollMode="never"
                  scrollEventThrottle={16}
                  onScroll={handleSheetScroll}
                  onLayout={(e) => {
                    viewportHeight.value = e.nativeEvent.layout.height;
                  }}
                  onContentSizeChange={(_w, h) => {
                    contentHeight.value = h;
                  }}
                >
                  {panelContent}
                </Animated.ScrollView>
              </GestureDetector>
            ) : (
              <Animated.ScrollView
                key={activeTab}
                style={styles.sheetScroll}
                contentContainerStyle={[
                  styles.sheetScrollContent,
                  { paddingBottom: Spacing.md },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
                bounces={false}
                overScrollMode="never"
                scrollEventThrottle={16}
                onScroll={handleSheetScroll}
                onLayout={(e) => {
                  viewportHeight.value = e.nativeEvent.layout.height;
                }}
                onContentSizeChange={(_w, h) => {
                  contentHeight.value = h;
                }}
              >
                {panelContent}
              </Animated.ScrollView>
            )}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.smallScrollThumb,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.5)' : colors.textTertiary },
                smallScrollThumbStyle,
              ]}
            />
          </View>
          <View
            style={[
              styles.sheetComposerDock,
              {
                bottom: sheetComposerBottom,
                paddingBottom: keyboardOpen ? Spacing.xs : Math.max(insets.bottom, Spacing.sm),
              },
            ]}
            pointerEvents="box-none"
          >
            {composerBlock}
          </View>
        </>
      ) : (
        <GestureDetector gesture={tabSwipeGesture}>
          <View
            style={[
              styles.shell,
              {
                backgroundColor: shellBackground,
                borderColor: shellBorder,
                shadowColor: colors.black,
                shadowOpacity: isDark ? 0 : 0.08,
                elevation: isDark ? 0 : 3,
              },
            ]}
          >
            {panelContent}
            {composerBlock}
          </View>
        </GestureDetector>
      )}
    </Root>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: '1%',
    paddingBottom: Spacing.lg,
  },
  wrapAuthorSlot: {
    paddingTop: 0,
    marginBottom: Spacing.md,
  },
  wrapSheet: {
    flex: 1,
    paddingHorizontal: '1%',
    paddingBottom: 0,
    minHeight: 0,
    position: 'relative',
  },
  sectionHeaderSheet: {
    marginBottom: Spacing.xs,
    flexShrink: 0,
  },
  tabBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
  },
  tabDivider: {
    width: StyleSheet.hairlineWidth,
    height: 18,
    marginBottom: 4,
  },
  subHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  reactionsStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  reactionStatusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  reactionStatusEmoji: {
    fontSize: 12,
  },
  reactionStatusCount: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterPillText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  filterBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
  },
  filterDropdown: {
    position: 'absolute',
    top: 78,
    left: Spacing.sm,
    minWidth: 120,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
    zIndex: 50,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  filterDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
  },
  filterDropdownText: {
    fontSize: FontSize.sm,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    minWidth: 0,
  },
  tabLabel: {
    fontSize: FontSize.md + 1,
    letterSpacing: -0.3,
    paddingBottom: Spacing.sm,
  },
  tabIndicator: {
    width: '64%',
    height: 2.5,
    borderRadius: 2,
  },
  aiResponsesWrap: {
    padding: Spacing.xs,
  },
  sheetCard: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    position: 'relative',
  },
  smallScrollThumb: {
    position: 'absolute',
    right: 2,
    top: 0,
    width: 3,
    borderRadius: 1.5,
  },
  sheetScroll: {
    flex: 1,
  },
  sheetScrollContent: {
    paddingBottom: Spacing.md,
    flexGrow: 1,
  },
  emptyStateSheet: {
    paddingVertical: Spacing.lg,
  },
  composerWrapSheet: {
    flexShrink: 0,
    borderTopWidth: 0,
    paddingTop: Spacing.sm,
  },
  composerWrapSheetKeyboard: {
    paddingBottom: 0,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
  },
  sheetComposerDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.xs,
    zIndex: 2,
    elevation: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.md,
  },
  sectionIconRing: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.3,
    flex: 1,
  },
  sectionCountPill: {
    minWidth: 28,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCountText: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  shell: {
    borderRadius: BorderRadius.lg + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xl,
  },
  emptyIconRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  emptyTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    marginBottom: 4,
  },
  emptyBody: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '500',
  },
  threadList: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  threadItem: {
    paddingVertical: Spacing.md,
  },
  threadNested: {
    marginTop: Spacing.md,
  },
  adviceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm + 2,
  },
  adviceRowNested: {
    paddingLeft: 36 + Spacing.sm + 2,
  },
  adviceAvatarTap: {
    flexShrink: 0,
  },
  adviceAvatarOuter: {
    position: 'relative',
  },
  mentionUserBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mentionUserBadgeText: {
    fontSize: 8,
    fontWeight: '800',
  },
  mentionByUser: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    flexShrink: 1,
  },
  adviceAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  adviceAvatarNested: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  adviceAvatarImage: {
    width: '100%',
    height: '100%',
  },
  adviceAvatarText: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  adviceAvatarTextNested: {
    fontSize: FontSize.xs,
  },
  adviceContent: {
    flex: 1,
    minWidth: 0,
  },
  adviceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: 4,
  },
  adviceNameTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
  },
  adviceName: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    fontWeight: '700',
    flexShrink: 1,
  },
  adviceTime: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    flexShrink: 0,
  },
  adviceBody: withMultilingualTextStyle({
    fontSize: FontSize.md,
    fontWeight: '400',
    ...composeQuestionTextPadding(),
  }),
  aiMentionBody: {
    fontSize: FontSize.md,
    lineHeight: 24,
    fontWeight: '400',
  },
  seeMoreBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  seeMoreText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  promptPreviewCard: {
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.sm + 4,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  promptPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  promptPreviewLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  promptPreviewText: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    fontWeight: '400',
  },
  adviceActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  adviceActionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md + 2,
  },
  adviceActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  adviceActionText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  repliesControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  repliesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginLeft: 36 + Spacing.sm + 2,
  },
  repliesLine: {
    width: 18,
    height: 2,
    borderRadius: 1,
  },
  repliesToggleText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  repliesStack: {
    marginTop: Spacing.sm,
    gap: Spacing.sm,
  },
  composerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  composerTapTarget: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  composerTapText: {
    flex: 1,
    fontSize: FontSize.md,
    lineHeight: 22,
    fontWeight: '500',
    paddingVertical: Platform.OS === 'ios' ? 8 : Spacing.sm,
  },
  composerTapSendHint: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dockComposer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    gap: Spacing.sm,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  replyBannerText: {
    flex: 1,
    minWidth: 0,
  },
  replyBannerLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  replyBannerPreview: withMultilingualTextStyle({
    fontSize: FontSize.xs,
    lineHeight: 16,
  }),
  replyBannerRichWrap: {
    marginTop: 2,
    maxHeight: 54,
    overflow: 'hidden',
  },
  composerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 50,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingLeft: 9,
    paddingRight: 7,
    paddingVertical: 6,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 6,
  },
  composerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  composerAvatarText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  composerInput: {
    flex: 1,
    minHeight: 34,
    maxHeight: 110,
    paddingHorizontal: Spacing.xs,
    paddingTop: Platform.OS === 'ios' ? 7 : 6,
    paddingBottom: Platform.OS === 'ios' ? 7 : 6,
    fontSize: FontSize.md,
    ...(Platform.OS === 'android' ? { lineHeight: 24, includeFontPadding: true } : {}),
    fontWeight: '400',
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mentionPickerBar: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 150,
    maxHeight: 230,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 16,
    elevation: 10,
  },
  mentionBrandTabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  mentionBrandTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  mentionBrandTabText: {
    fontSize: 11,
    fontWeight: '700',
  },
  mentionPickerScroll: {
    minHeight: 108,
    maxHeight: 184,
  },
  mentionPickerScrollContent: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs + 2,
    gap: 4,
  },
  mentionOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  mentionOptionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  mentionOptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  mentionOptionTitle: {
    fontSize: FontSize.sm + 1,
    fontWeight: '600',
  },
  mentionNewBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  mentionNewBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  mentionOptionSub: {
    fontSize: FontSize.xs,
    fontWeight: '400',
  },
  selectedMentionTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectedMentionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  selectedMentionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  selectedMentionText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  mentionTriggerBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mentionTriggerText: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
});

export const SmartFeedAdvices = memo(SmartFeedAdvicesComponent);
registerImageViewerSplitSheet(SmartFeedAdvices);
