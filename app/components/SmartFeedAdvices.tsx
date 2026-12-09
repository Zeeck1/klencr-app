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
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedScrollHandler,
  type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePostComments } from '../hooks/usePostComments';
import { fetchPostById } from '../lib/api';
import { SmartFeedSectionDivider } from './SmartFeedAiResponses';
import { SmartFeedAiResponses } from './SmartFeedAiResponses';
import { PremiumBlueMark } from './PremiumBlueMark';
import type { AiAnswer, Comment } from '../types/database';
import { AI_MODEL_ORDER } from '../types/models';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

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
  onUserPress?: (userId: string) => void;
  canReply: boolean;
};

function SmartFeedAdviceCard({
  comment,
  depth,
  onReply,
  onUserPress,
  canReply,
}: SmartFeedAdviceCardProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.adviceRow, depth > 0 ? styles.adviceRowNested : null]}>
      <TouchableOpacity
        style={styles.adviceAvatarTap}
        onPress={() => comment.user?.id && onUserPress?.(comment.user.id)}
        activeOpacity={0.78}
        disabled={!comment.user?.id || !onUserPress}
      >
        <View style={[styles.adviceAvatar, { backgroundColor: colors.primary }]}>
          {comment.user?.avatar_url ? (
            <Image
              source={{ uri: comment.user.avatar_url }}
              style={styles.adviceAvatarImage}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Text style={[styles.adviceAvatarText, { color: colors.white }]}>
              {(comment.user?.display_name ?? 'U')[0].toUpperCase()}
            </Text>
          )}
        </View>
      </TouchableOpacity>

      <View style={styles.adviceContent}>
        <View style={styles.adviceHeader}>
          <TouchableOpacity
            style={styles.adviceNameTap}
            onPress={() => comment.user?.id && onUserPress?.(comment.user.id)}
            activeOpacity={0.78}
            disabled={!comment.user?.id || !onUserPress}
          >
            <Text style={[styles.adviceName, { color: colors.text }]} numberOfLines={1}>
              {comment.user?.display_name ?? 'User'}
            </Text>
            {comment.user?.is_premium ? <PremiumBlueMark size={13} /> : null}
          </TouchableOpacity>
          <Text style={[styles.adviceTime, { color: colors.textTertiary }]}>
            {formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}
          </Text>
        </View>
        <Text
          style={[styles.adviceBody, { color: colors.text }]}
          {...(Platform.OS === 'android' ? ({ textBreakStrategy: 'highQuality' } as const) : {})}
        >
          {comment.comment_text}
        </Text>
        {canReply && onReply ? (
          <TouchableOpacity
            onPress={() => onReply(comment)}
            style={styles.replyButton}
            accessibilityRole="button"
            accessibilityLabel="Reply to this advice"
          >
            <Ionicons name="return-down-forward-outline" size={14} color={colors.primary} />
            <Text style={[styles.replyLabel, { color: colors.primary }]}>Reply</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function SmartFeedAdviceThread({
  node,
  depth,
  onReply,
  onUserPress,
  canReply,
}: {
  node: CommentWithReplies;
  depth: number;
  onReply?: (c: Comment) => void;
  onUserPress?: (userId: string) => void;
  canReply: boolean;
}) {
  const { colors } = useTheme();
  const [repliesOpen, setRepliesOpen] = useState(false);
  const replyCount = countThreadReplies(node);
  const hasReplies = node.replies.length > 0;

  return (
    <View style={depth > 0 ? styles.threadNested : undefined}>
      <SmartFeedAdviceCard
        comment={node}
        depth={depth}
        onReply={onReply}
        onUserPress={onUserPress}
        canReply={canReply}
      />
      {hasReplies ? (
        <>
          <TouchableOpacity
            onPress={() => setRepliesOpen((v) => !v)}
            style={styles.repliesToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: repliesOpen }}
            accessibilityLabel={repliesOpen ? 'Hide replies' : `Show ${replyCount} replies`}
          >
            <View style={[styles.repliesLine, { backgroundColor: colors.primaryLight }]} />
            <Text style={[styles.repliesToggleText, { color: colors.primary }]}>
              {repliesOpen ? 'Hide replies' : `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
            </Text>
            <Ionicons
              name={repliesOpen ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={colors.primary}
            />
          </TouchableOpacity>
          {repliesOpen ? (
            <View style={styles.repliesStack}>
              {node.replies.map((reply) => (
                <SmartFeedAdviceThread
                  key={reply.id}
                  node={reply}
                  depth={depth + 1}
                  onReply={onReply}
                  onUserPress={onUserPress}
                  canReply={canReply}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

type AdviceSectionTab = 'advice' | 'ai_responses';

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
}: SmartFeedAdvicesProps) {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { comments, text, setText, sending, handleSend, replyTo, setReplyTo } = usePostComments(postId);
  const tree = useMemo(() => buildCommentTree(comments), [comments]);
  const canReply = Boolean(user);
  const displayCount = Math.max(adviceCount, comments.length);
  const isSheet = presentation === 'sheet';
  const [activeTab, setActiveTab] = useState<AdviceSectionTab>('advice');
  const [resolvedAiAnswers, setResolvedAiAnswers] = useState<AiAnswer[]>(aiAnswers ?? []);
  const [aiAnswersLoading, setAiAnswersLoading] = useState(false);
  const aiResponseCount = useMemo(() => countAiResponses(resolvedAiAnswers), [resolvedAiAnswers]);

  useEffect(() => {
    setActiveTab('advice');
    setAiAnswersLoading(false);
    if (sheetScrollOffsetY) sheetScrollOffsetY.value = 0;
  }, [postId, sheetScrollOffsetY]);

  useEffect(() => {
    if (sheetScrollOffsetY) sheetScrollOffsetY.value = 0;
  }, [activeTab, sheetScrollOffsetY]);

  const handleSheetScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      if (sheetScrollOffsetY) {
        sheetScrollOffsetY.value = Math.max(0, e.contentOffset.y);
      }
    },
  });

  const composedSheetScrollGesture = useMemo(() => {
    if (!sheetScrollDismissGesture) return null;
    const nativeScroll = Gesture.Native();
    return Gesture.Simultaneous(nativeScroll, sheetScrollDismissGesture);
  }, [sheetScrollDismissGesture]);

  useEffect(() => {
    setResolvedAiAnswers(aiAnswers ?? []);
  }, [postId, aiAnswers]);

  const insets = useSafeAreaInsets();
  const composerInputRef = useRef<TextInput>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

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
    if (!text.trim() || sending) return;
    await handleSend();
    closeComposer();
  }, [text, sending, handleSend, closeComposer]);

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

  const shellBackground = isDark ? colors.surfaceElevated : colors.surface;
  const shellBorder = isDark ? colors.border : colors.borderLight;
  const composerInputBackground = isDark ? colors.inputBackground : colors.white;
  const composerInputBorder = colors.border;
  const composerPlaceholder = replyTo ? 'Write your reply…' : 'Leave your advice…';
  const keyboardOpen = keyboardHeight > 0;
  const sheetComposerBottom =
    keyboardOpen && (Platform.OS === 'ios' || sheetHost === 'overlay') ? keyboardHeight : 0;
  const sheetScrollBottomPad =
    activeTab === 'advice' ? (keyboardOpen ? Spacing.md : 88) : Spacing.md;

  const renderComposerFields = (inputRef: React.RefObject<TextInput | null>) => (
    <>
      {replyTo ? (
        <View style={[styles.replyBanner, { backgroundColor: colors.borderLight, borderColor: shellBorder }]}>
          <Ionicons name="return-down-forward" size={15} color={colors.primary} />
          <View style={styles.replyBannerText}>
            <Text style={[styles.replyBannerLabel, { color: colors.textSecondary }]}>
              Replying to {replyTo.user?.display_name ?? 'User'}
            </Text>
            <Text style={[styles.replyBannerPreview, { color: colors.textTertiary }]} numberOfLines={1}>
              {replyTo.comment_text}
            </Text>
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

      <View style={styles.composerRow}>
        <TextInput
          ref={inputRef}
          style={[
            styles.composerInput,
            {
              color: colors.text,
              backgroundColor: composerInputBackground,
              borderColor: composerInputBorder,
            },
          ]}
          value={text}
          onChangeText={setText}
          placeholder={composerPlaceholder}
          placeholderTextColor={colors.textTertiary}
          multiline
          maxLength={500}
          selectionColor={colors.primary}
          onFocus={openComposer}
          onBlur={() => setComposerFocused(false)}
          {...(Platform.OS === 'android'
            ? { textAlignVertical: 'top' as const, includeFontPadding: false }
            : {})}
        />
        <TouchableOpacity
          onPress={onSendAdvice}
          disabled={!text.trim() || sending}
          style={[
            styles.sendButton,
            {
              backgroundColor: colors.primary,
              opacity: !text.trim() || sending ? 0.45 : 1,
            },
          ]}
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
        { borderTopColor: shellBorder, backgroundColor: shellBackground },
      ]}
    >
      {renderComposerFields(composerInputRef)}
    </View>
  ) : null;

  const threadContent =
    tree.length === 0 ? (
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
        {tree.map((node) => (
          <SmartFeedAdviceThread
            key={node.id}
            node={node}
            depth={0}
            onReply={onReplyToAdvice}
            onUserPress={onUserPress}
            canReply={canReply}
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
        />
      </View>
    );

  const panelContent = activeTab === 'advice' ? threadContent : aiResponsesContent;

  const Root = isSheet ? View : Pressable;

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
            <View style={styles.tabBar}>
              <TouchableOpacity
                style={styles.tabItem}
                onPress={() => void selectTab('advice')}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'advice' }}
                accessibilityLabel={`Advice, ${displayCount}`}
              >
                <View style={styles.tabLabelRow}>
                  <Text
                    style={[
                      styles.tabCount,
                      {
                        color: activeTab === 'advice' ? colors.primary : colors.textTertiary,
                      },
                    ]}
                  >
                    {displayCount}
                  </Text>
                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        color: activeTab === 'advice' ? colors.text : colors.textSecondary,
                        fontWeight: activeTab === 'advice' ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    Advice
                  </Text>
                </View>
                <View
                  style={[
                    styles.tabIndicator,
                    {
                      backgroundColor: activeTab === 'advice' ? colors.primary : 'transparent',
                    },
                  ]}
                />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.tabItem}
                onPress={() => void selectTab('ai_responses')}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'ai_responses' }}
                accessibilityLabel={`AI Responses, ${aiResponseCount}`}
              >
                <View style={styles.tabLabelRow}>
                  <Text
                    style={[
                      styles.tabCount,
                      {
                        color: activeTab === 'ai_responses' ? colors.primary : colors.textTertiary,
                      },
                    ]}
                  >
                    {aiResponseCount}
                  </Text>
                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        color: activeTab === 'ai_responses' ? colors.text : colors.textSecondary,
                        fontWeight: activeTab === 'ai_responses' ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    AI Responses
                  </Text>
                </View>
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
          <View style={styles.tabBar}>
            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => void selectTab('advice')}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'advice' }}
              accessibilityLabel={`Advice, ${displayCount}`}
            >
              <View style={styles.tabLabelRow}>
                <Text
                  style={[
                    styles.tabCount,
                    {
                      color: activeTab === 'advice' ? colors.primary : colors.textTertiary,
                    },
                  ]}
                >
                  {displayCount}
                </Text>
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      color: activeTab === 'advice' ? colors.text : colors.textSecondary,
                      fontWeight: activeTab === 'advice' ? '700' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  Advice
                </Text>
              </View>
              <View
                style={[
                  styles.tabIndicator,
                  {
                    backgroundColor: activeTab === 'advice' ? colors.primary : 'transparent',
                  },
                ]}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => void selectTab('ai_responses')}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'ai_responses' }}
              accessibilityLabel={`AI Responses, ${aiResponseCount}`}
            >
              <View style={styles.tabLabelRow}>
                <Text
                  style={[
                    styles.tabCount,
                    {
                      color: activeTab === 'ai_responses' ? colors.primary : colors.textTertiary,
                    },
                  ]}
                >
                  {aiResponseCount}
                </Text>
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      color: activeTab === 'ai_responses' ? colors.text : colors.textSecondary,
                      fontWeight: activeTab === 'ai_responses' ? '700' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  AI Responses
                </Text>
              </View>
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
        </View>
      )}

      {isSheet ? (
        <>
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: shellBackground,
                borderColor: shellBorder,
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
                  showsVerticalScrollIndicator
                  nestedScrollEnabled
                  bounces={false}
                  overScrollMode="never"
                  scrollEventThrottle={16}
                  onScroll={handleSheetScroll}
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
                showsVerticalScrollIndicator
                nestedScrollEnabled
                bounces={false}
                overScrollMode="never"
                scrollEventThrottle={16}
                onScroll={handleSheetScroll}
              >
                {panelContent}
              </Animated.ScrollView>
            )}
          </View>
          <View
            style={[
              styles.sheetComposerDock,
              {
                bottom: sheetComposerBottom,
                backgroundColor: shellBackground,
                borderTopColor: shellBorder,
                paddingBottom: keyboardOpen ? 0 : Math.max(insets.bottom, Spacing.xs),
              },
            ]}
          >
            {composerBlock}
          </View>
        </>
      ) : (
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
      )}
    </Root>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  wrapAuthorSlot: {
    paddingTop: 0,
    marginBottom: Spacing.md,
  },
  wrapSheet: {
    flex: 1,
    paddingHorizontal: Spacing.lg,
    paddingBottom: 0,
    minHeight: 0,
    position: 'relative',
  },
  sectionHeaderSheet: {
    marginBottom: Spacing.sm,
    flexShrink: 0,
  },
  tabBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    minWidth: 0,
  },
  tabLabelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 5,
    paddingBottom: Spacing.sm + 2,
  },
  tabLabel: {
    fontSize: FontSize.md,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  tabCount: {
    fontSize: FontSize.md,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tabIndicator: {
    width: '62%',
    height: 2.5,
    borderRadius: 2,
  },
  aiResponsesWrap: {
    padding: Spacing.md,
  },
  sheetCard: {
    flex: 1,
    minHeight: 0,
    borderRadius: BorderRadius.lg + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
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
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    zIndex: 2,
    elevation: 2,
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
    padding: Spacing.md,
    gap: Spacing.md,
  },
  threadNested: {
    marginTop: Spacing.sm,
  },
  adviceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  adviceRowNested: {
    paddingLeft: Spacing.md,
  },
  adviceAvatarTap: {
    flexShrink: 0,
  },
  adviceAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  adviceAvatarImage: {
    width: '100%',
    height: '100%',
  },
  adviceAvatarText: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  adviceContent: {
    flex: 1,
    minWidth: 0,
  },
  adviceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  adviceNameTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  adviceName: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    flexShrink: 1,
  },
  adviceTime: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  adviceBody: {
    fontSize: FontSize.md,
    lineHeight: 22,
    fontWeight: '500',
    ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
  },
  replyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: Spacing.sm,
    alignSelf: 'flex-start',
  },
  replyLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  repliesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginLeft: 34 + Spacing.sm,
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
  replyBannerPreview: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'ios' ? 10 : Spacing.sm,
    paddingBottom: Platform.OS === 'ios' ? 10 : Spacing.sm,
    fontSize: FontSize.md,
    lineHeight: 22,
    fontWeight: '500',
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const SmartFeedAdvices = memo(SmartFeedAdvicesComponent);
