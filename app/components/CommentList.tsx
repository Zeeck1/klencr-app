import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePostComments } from '../hooks/usePostComments';
import type { Comment } from '../types/database';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { PremiumBlueMark } from './PremiumBlueMark';
import { formatDistanceToNow } from 'date-fns';

interface CommentListProps {
  postId: string;
}

type CommentWithReplies = Comment & { replies: CommentWithReplies[] };

/** Group flat API rows into a tree (orphan parent_id → treated as root). */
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

const THREAD_LINE_WIDTH = 2;

function AdviceRowContent({ item }: { item: Comment }) {
  const { colors } = useTheme();
  return (
    <>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          backgroundColor: colors.primaryLight,
          alignItems: 'center',
          justifyContent: 'center',
          marginRight: Spacing.sm,
          overflow: 'hidden',
        }}
      >
        {item.user?.avatar_url ? (
          <Image source={{ uri: item.user.avatar_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <Text style={{ color: colors.white, fontWeight: '700', fontSize: FontSize.sm }}>
            {(item.user?.display_name ?? 'U')[0].toUpperCase()}
          </Text>
        )}
      </View>
      <View style={{ flex: 1, paddingVertical: Spacing.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1, minWidth: 0, marginRight: Spacing.sm }}>
            <Text style={{ fontSize: FontSize.sm, fontWeight: '600', color: colors.text, flexShrink: 1 }} numberOfLines={1}>
              {item.user?.display_name ?? 'User'}
            </Text>
            {item.user?.is_premium ? <PremiumBlueMark size={14} style={{ flexShrink: 0 }} /> : null}
          </View>
          <Text style={{ fontSize: FontSize.xs, color: colors.textTertiary }}>
            {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
          </Text>
        </View>
        <Text
          style={{
            fontSize: FontSize.md,
            color: colors.text,
            lineHeight: 24,
            letterSpacing: 0,
            ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
          }}
          {...(Platform.OS === 'android' ? ({ textBreakStrategy: 'highQuality' } as const) : {})}
        >
          {item.comment_text}
        </Text>
      </View>
    </>
  );
}

function ThreadedAdviceNode({
  node,
  depth,
  onReply,
  canReply,
}: {
  node: CommentWithReplies;
  depth: number;
  onReply?: (c: Comment) => void;
  canReply: boolean;
}) {
  const { colors } = useTheme();
  const hasReplies = node.replies.length > 0;
  const nestedReplyCount = countThreadReplies(node);
  const [repliesOpen, setRepliesOpen] = useState(false);

  const actionInsetLeft = depth > 0 ? Spacing.md + THREAD_LINE_WIDTH : 36 + Spacing.sm;

  return (
    <View style={{ marginBottom: Spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {depth > 0 ? (
          <View
            style={{
              width: THREAD_LINE_WIDTH,
              marginRight: Spacing.sm,
              marginTop: Spacing.xs,
              alignSelf: 'stretch',
              minHeight: 28,
              borderRadius: THREAD_LINE_WIDTH / 2,
              backgroundColor: colors.border,
            }}
          />
        ) : null}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row' }}>
            <AdviceRowContent item={node} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.xs, marginLeft: actionInsetLeft }}>
            {canReply && onReply ? (
              <TouchableOpacity
                onPress={() => onReply(node)}
                hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Reply to this advice"
              >
                <Text style={{ fontSize: FontSize.xs, fontWeight: '600', color: colors.primary }}>Reply</Text>
              </TouchableOpacity>
            ) : null}
            {hasReplies ? (
              <TouchableOpacity
                onPress={() => setRepliesOpen((o) => !o)}
                hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityState={{ expanded: repliesOpen }}
                accessibilityLabel={
                  repliesOpen
                    ? 'Hide replies'
                    : `See ${nestedReplyCount} ${nestedReplyCount === 1 ? 'reply' : 'replies'}`
                }
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Text
                  style={{
                    fontSize: FontSize.xs,
                    fontWeight: '600',
                    color: repliesOpen ? colors.textSecondary : colors.primary,
                  }}
                >
                  {repliesOpen
                    ? 'Hide replies'
                    : `See ${nestedReplyCount} ${nestedReplyCount === 1 ? 'reply' : 'replies'}`}
                </Text>
                <Ionicons
                  name={repliesOpen ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={repliesOpen ? colors.textSecondary : colors.primary}
                />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
      {hasReplies && repliesOpen ? (
        <View style={{ marginTop: Spacing.sm, paddingLeft: depth > 0 ? Spacing.md + THREAD_LINE_WIDTH : Spacing.lg }}>
          {node.replies.map((r) => (
            <ThreadedAdviceNode key={r.id} node={r} depth={depth + 1} onReply={onReply} canReply={canReply} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

interface CommentThreadProps {
  comments: Comment[];
  onReply?: (c: Comment) => void;
}

export function CommentThread({ comments, onReply }: CommentThreadProps) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const tree = useMemo(() => buildCommentTree(comments), [comments]);
  const canReply = Boolean(user);

  if (tree.length === 0) {
    return (
      <Text style={{ fontSize: FontSize.sm, color: colors.textTertiary, textAlign: 'center', paddingVertical: Spacing.xl }}>
        No advices yet. Be the first!
      </Text>
    );
  }

  return (
    <View>
      {tree.map((node) => (
        <ThreadedAdviceNode key={node.id} node={node} depth={0} onReply={onReply} canReply={canReply} />
      ))}
    </View>
  );
}

export type AdvicesLayoutMode = 'grid' | 'full';

function CommentGridTile({
  comment,
  cellWidth,
  rowGap,
  threadReplyCount,
  onReply,
}: {
  comment: Comment;
  cellWidth: number;
  rowGap: number;
  threadReplyCount: number;
  onReply?: (c: Comment) => void;
}) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(false);

  return (
    <TouchableOpacity
      style={{ width: cellWidth, marginBottom: rowGap }}
      onPress={() => setExpanded((v) => !v)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Advice from ${comment.user?.display_name ?? 'user'}, ${expanded ? 'expanded' : 'collapsed'}`}
    >
      <View
        style={{
          borderRadius: BorderRadius.md,
          backgroundColor: colors.borderLight,
          padding: Spacing.md,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.xs }}>
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: colors.primaryLight,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.xs,
              overflow: 'hidden',
            }}
          >
            {comment.user?.avatar_url ? (
              <Image source={{ uri: comment.user.avatar_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
            ) : (
              <Text style={{ color: colors.white, fontWeight: '700', fontSize: 10 }}>
                {(comment.user?.display_name ?? 'U')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 3, minWidth: 0 }}>
            <Text style={{ fontSize: FontSize.xs, fontWeight: '700', color: colors.text, flexShrink: 1 }} numberOfLines={1}>
              {comment.user?.display_name ?? 'User'}
            </Text>
            {comment.user?.is_premium ? <PremiumBlueMark size={13} style={{ flexShrink: 0 }} /> : null}
          </View>
        </View>
        <Text
          style={{
            fontSize: FontSize.sm,
            color: colors.text,
            lineHeight: 22,
            fontWeight: '400',
            letterSpacing: 0,
            ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
          }}
          numberOfLines={expanded ? undefined : 5}
          {...(Platform.OS === 'android' ? ({ textBreakStrategy: 'highQuality' } as const) : {})}
        >
          {comment.comment_text}
        </Text>
        {threadReplyCount > 0 ? (
          <Text style={{ marginTop: Spacing.xs, fontSize: 10, fontWeight: '600', color: colors.textTertiary }}>
            {threadReplyCount} {threadReplyCount === 1 ? 'reply' : 'replies'}
          </Text>
        ) : null}
        {expanded && user && onReply ? (
          <TouchableOpacity
            onPress={() => onReply(comment)}
            accessibilityRole="button"
            accessibilityLabel="Reply to this advice"
            style={{ marginTop: Spacing.sm, alignSelf: 'flex-start' }}
          >
            <Text style={{ fontSize: FontSize.xs, fontWeight: '700', color: colors.primary }}>Reply</Text>
          </TouchableOpacity>
        ) : null}
        <Text style={{ marginTop: Spacing.xs, fontSize: 10, fontWeight: '700', color: colors.primary }}>
          {expanded ? 'Show less' : 'Tap to expand'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

/** Advices (comments): full list or compact grid — for post detail tabs. */
export function AdvicesThread({
  comments,
  layout,
  gridCellWidth,
  rowGap,
  onReply,
}: {
  comments: Comment[];
  layout: AdvicesLayoutMode;
  gridCellWidth: number;
  rowGap: number;
  onReply?: (c: Comment) => void;
}) {
  const { colors } = useTheme();

  const treeRoots = useMemo(() => buildCommentTree(comments), [comments]);

  if (comments.length === 0) {
    return (
      <Text style={{ fontSize: FontSize.sm, color: colors.textTertiary, textAlign: 'center', paddingVertical: Spacing.xl }}>
        No advices yet. Be the first!
      </Text>
    );
  }

  if (layout === 'full') {
    return <CommentThread comments={comments} onReply={onReply} />;
  }

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
      {treeRoots.map((root) => (
        <CommentGridTile
          key={root.id}
          comment={root}
          cellWidth={gridCellWidth}
          rowGap={rowGap}
          threadReplyCount={countThreadReplies(root)}
          onReply={onReply}
        />
      ))}
    </View>
  );
}

export interface CommentReplyContext {
  displayName: string;
  preview: string;
}

interface CommentComposerProps {
  text: string;
  setText: (t: string) => void;
  sending: boolean;
  onSend: () => void;
  /** e.g. switch post detail tab to Advices when user focuses the field */
  onComposerFocus?: () => void;
  replyingTo?: CommentReplyContext | null;
  onCancelReply?: () => void;
}

export function CommentComposer({
  text,
  setText,
  sending,
  onSend,
  onComposerFocus,
  replyingTo,
  onCancelReply,
}: CommentComposerProps) {
  const { colors } = useTheme();

  const replying = Boolean(replyingTo);

  return (
    <View>
      {replyingTo ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: Spacing.sm,
            paddingHorizontal: Spacing.md,
            paddingVertical: Spacing.sm,
            borderRadius: BorderRadius.md,
            backgroundColor: colors.borderLight,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Ionicons name="return-down-forward" size={16} color={colors.primary} style={{ marginRight: Spacing.sm }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: FontSize.xs, fontWeight: '700', color: colors.textSecondary }}>
              Replying to {replyingTo.displayName}
            </Text>
            <Text style={{ fontSize: FontSize.xs, color: colors.textTertiary, marginTop: 2 }} numberOfLines={2}>
              {replyingTo.preview}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onCancelReply}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Cancel reply"
          >
            <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
        <TextInput
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: BorderRadius.md,
            paddingHorizontal: Spacing.md,
            paddingVertical: Spacing.sm,
            minHeight: 44,
            fontSize: FontSize.md,
            lineHeight: 22,
            color: colors.text,
            maxHeight: 100,
            backgroundColor: colors.inputBackground,
            ...(Platform.OS === 'android' ? { textAlignVertical: 'top' as const } : {}),
          }}
          value={text}
          onChangeText={setText}
          onFocus={onComposerFocus}
          placeholder={replying ? 'Write your reply…' : 'Write your advice'}
          placeholderTextColor={colors.textTertiary}
          multiline
          maxLength={500}
        />
        <TouchableOpacity
          onPress={onSend}
          disabled={!text.trim() || sending}
          accessibilityRole="button"
          accessibilityLabel={replying ? 'Send reply' : 'Send advice'}
          style={{
            backgroundColor: colors.primary,
            borderRadius: BorderRadius.full,
            width: 42,
            height: 42,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !text.trim() || sending ? 0.5 : 1,
          }}
        >
          <Ionicons name="send" size={18} color={colors.white} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Inline list + composer (e.g. legacy single-scroll layouts). */
export function CommentList({ postId }: CommentListProps) {
  const { comments, text, setText, sending, handleSend, replyTo, setReplyTo } = usePostComments(postId);
  const { colors } = useTheme();

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ marginTop: Spacing.lg }}>
      <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md }}>
        Advices ({comments.length})
      </Text>
      <CommentThread comments={comments} onReply={setReplyTo} />
      <View style={{ marginTop: Spacing.md }}>
        <CommentComposer
          text={text}
          setText={setText}
          sending={sending}
          onSend={handleSend}
          replyingTo={
            replyTo
              ? {
                  displayName: replyTo.user?.display_name ?? 'User',
                  preview: replyTo.comment_text,
                }
              : null
          }
          onCancelReply={() => setReplyTo(null)}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
