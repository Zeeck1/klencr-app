import React, { memo, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { SmartFeedAuthorRow } from './SmartFeedAuthorRow';
import { SurprisedPostTab } from './SurprisedPostTab';
import { ExpandableTextSection } from './ExpandableTextSection';
import { QuestionBodyWithHashtags } from './QuestionBodyWithHashtags';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit, textLikelyOverflows } from '../lib/textOverflow';
import type { QuestionWithAnswers } from '../types/database';
import { FontSize, Spacing } from '../constants/theme';

const SMART_FEED_VIDEO_QUESTION_LINES = 3;

function isMediaPlaceholderText(text: string): boolean {
  return text === '(Image analysis)' || text === '(Video analysis)';
}

type SmartFeedVideoMetaProps = {
  post: QuestionWithAnswers;
  onUserPress: (userId: string) => void;
  viewerUserId?: string | null;
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  /** Shown when question/caption text is empty; omit to hide the fallback line. */
  fallbackCaption?: string | null;
  /** Hide avatar + name row (e.g. Advices panel is open). */
  hideAuthor?: boolean;
  /** Hide question/caption text (e.g. Advices panel is open on media cards). */
  hideQuestion?: boolean;
};

function SmartFeedVideoMetaComponent({
  post,
  onUserPress,
  viewerUserId,
  blockSiblingPressRef,
  fallbackCaption = 'Video question',
  hideAuthor = false,
  hideQuestion = false,
}: SmartFeedVideoMetaProps) {
  const { colors } = useTheme();
  const question = useMemo(
    () => normalizeTextContent(decodeHtmlEntities(post.question_text)),
    [post.question_text],
  );
  const showQuestion = !isMediaPlaceholderText(post.question_text) && question.length > 0;
  const [questionExpanded, setQuestionExpanded] = useState(false);
  const [questionHasOverflow, setQuestionHasOverflow] = useState(false);

  useEffect(() => {
    setQuestionExpanded(false);
    setQuestionHasOverflow(textLikelyOverflows(question, SMART_FEED_VIDEO_QUESTION_LINES));
  }, [post.id, question]);

  if (hideAuthor && hideQuestion) {
    return null;
  }

  return (
    <View style={[styles.wrap, hideAuthor && styles.wrapAuthorHidden, { backgroundColor: colors.surface }]}>
      {!hideAuthor ? (
        <View style={styles.titleRow}>
          <SmartFeedAuthorRow
            post={post}
            viewerUserId={viewerUserId}
            onUserPress={onUserPress}
            avatarVariant="primary"
          />
        </View>
      ) : null}

      {!hideQuestion && post.is_surprised ? (
        <View style={styles.surprisedWrap}>
          <SurprisedPostTab noOuterMargin />
        </View>
      ) : null}

      {!hideQuestion && showQuestion ? (
        <ExpandableTextSection
          expandable={
            questionHasOverflow ||
            questionExpanded ||
            textLikelyOverflows(question, SMART_FEED_VIDEO_QUESTION_LINES)
          }
          expanded={questionExpanded}
          onToggle={() => setQuestionExpanded((v) => !v)}
          blockSiblingPressRef={blockSiblingPressRef}
          pressTarget="text"
          linkStyle={{ fontSize: FontSize.sm, fontWeight: '700', color: colors.primary, marginTop: Spacing.sm }}
        >
          <QuestionBodyWithHashtags
            text={questionExpanded ? question : question.replace(/\n{2,}/g, '\n')}
            style={[styles.subtitle, { color: colors.textSecondary, marginBottom: 0 }]}
            numberOfLines={questionExpanded ? undefined : SMART_FEED_VIDEO_QUESTION_LINES}
            disableCollapsedMinHeight
            onTextLayout={(e) => {
              if (questionExpanded) return;
              if (
                textExceedsLineLimit(
                  e,
                  question.replace(/\n{2,}/g, '\n'),
                  SMART_FEED_VIDEO_QUESTION_LINES,
                )
              ) {
                setQuestionHasOverflow(true);
              }
            }}
          />
        </ExpandableTextSection>
      ) : !hideQuestion && fallbackCaption ? (
        <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={2}>
          {fallbackCaption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: Spacing.xs,
    paddingBottom: 0,
  },
  wrapAuthorHidden: {
    paddingTop: 0,
  },
  titleRow: {
    marginBottom: 2,
  },
  surprisedWrap: {
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  subtitle: {
    fontSize: FontSize.md,
    fontWeight: '500',
  },
});

export const SmartFeedVideoMeta = memo(SmartFeedVideoMetaComponent);
