import React, { memo, useMemo } from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { SmartFeedAuthorRow } from './SmartFeedAuthorRow';
import { ReactorStack } from './ReactorStack';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { composeQuestionTextStyle } from '../lib/multilingualText';
import type { QuestionWithAnswers } from '../types/database';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

/** Grid tiles — question gets most of the cell; footer stays compact. */
const MINI_QUESTION_LINES = 6;

function isMediaPlaceholderText(text: string): boolean {
  return text === '(Image analysis)' || text === '(Video analysis)';
}

type SmartFeedTextMiniCardProps = {
  post: QuestionWithAnswers;
  width: number;
  height: number;
  viewerUserId?: string;
  onOpenPost: () => void;
  onUserPress: (userId: string) => void;
};

function SmartFeedTextMiniCardComponent({
  post,
  width,
  height,
  viewerUserId,
  onOpenPost,
  onUserPress,
}: SmartFeedTextMiniCardProps) {
  const { colors, isDark } = useTheme();
  const isOwnPost = Boolean(viewerUserId && post.user_id === viewerUserId);
  const question = useMemo(
    () => normalizeTextContent(decodeHtmlEntities(post.question_text)),
    [post.question_text],
  );
  const showQuestion = !isMediaPlaceholderText(post.question_text) && question.length > 0;
  const questionStyle = useMemo(
    () => composeQuestionTextStyle({ color: colors.text, fontSize: FontSize.sm, lineHeight: 20 }),
    [colors.text],
  );

  const reactorTotal =
    post.reaction_counts.funny + post.reaction_counts.smart + post.reaction_counts.god;
  const shouldShowReactors =
    reactorTotal > 0 && (!post.reactions_hidden || isOwnPost);

  return (
    <Pressable
      onPress={onOpenPost}
      style={[
        styles.card,
        {
          width,
          height,
          backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.primary + '0a',
          borderColor: isDark ? 'rgba(255,255,255,0.1)' : colors.primary + '22',
        },
      ]}
    >
      <View style={styles.contentArea}>
        {showQuestion ? (
          <QuestionBodyWithHashtags
            text={question}
            style={questionStyle}
            numberOfLines={MINI_QUESTION_LINES}
          />
        ) : (
          <Text style={[styles.questionFallback, { color: colors.textTertiary }]} numberOfLines={MINI_QUESTION_LINES}>
            No question text
          </Text>
        )}
      </View>

      <View style={[styles.footer, { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight }]}>
        <View style={styles.footerRow}>
          <View style={styles.authorSlot}>
            <SmartFeedAuthorRow
              post={post}
              viewerUserId={viewerUserId}
              onUserPress={onUserPress}
              layout="grid"
            />
          </View>
          {shouldShowReactors ? (
            <View style={styles.reactorSlot}>
              <ReactorStack
                postId={post.id}
                totalCount={reactorTotal}
                onUserPress={onUserPress}
                variant="grid"
              />
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg + 2,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.sm + 2,
    paddingBottom: Spacing.sm,
    overflow: 'hidden',
    flexDirection: 'column',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  contentArea: {
    flex: 1,
    minHeight: 0,
    justifyContent: 'flex-start',
    paddingBottom: Spacing.xs,
  },
  questionFallback: {
    fontSize: FontSize.sm,
    fontWeight: '400',
    lineHeight: 20,
  },
  footer: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.xs + 2,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  authorSlot: {
    flex: 1,
    minWidth: 0,
  },
  reactorSlot: {
    flexShrink: 0,
    alignSelf: 'flex-end',
    paddingBottom: 1,
  },
});

export const SmartFeedTextMiniCard = memo(SmartFeedTextMiniCardComponent);
