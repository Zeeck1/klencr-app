import React, { memo, useMemo } from 'react';
import { View, Text } from 'react-native';
import { ModelBadge } from './ModelBadge';
import { AnswerCardSkeleton } from './SkeletonLoader';
import { useTheme } from '../contexts/ThemeContext';
import type { AiAnswer } from '../types/database';
import type { AiModelName } from '../types/models';
import { getModelAccent } from '../types/models';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { prepareAiResponseText, resolveAiAnswerDisplay } from '../lib/decodeHtmlEntities';
import { ExpandableAiResponseText } from './ExpandableAiResponseText';

interface AnswerCardProps {
  answer?: AiAnswer;
  loading?: boolean;
  modelName?: AiModelName;
  collapsed?: boolean;
  onToggle?: (expanded: boolean) => void;
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  captureTouches?: boolean;
  collapsedLines?: number;
}

function AnswerCardComponent({
  answer,
  loading = false,
  modelName,
  collapsed = true,
  onToggle,
  blockSiblingPressRef,
  captureTouches = false,
  collapsedLines = 2,
}: AnswerCardProps) {
  const { colors } = useTheme();

  const answerDisplay = useMemo(
    () => resolveAiAnswerDisplay(answer?.answer_text ?? ''),
    [answer?.answer_text],
  );

  const answerBody = useMemo(
    () => (answerDisplay.content ? prepareAiResponseText(answer?.answer_text ?? '') : ''),
    [answer?.answer_text, answerDisplay.content],
  );

  if (loading && modelName) {
    return (
      <View style={{ backgroundColor: colors.surface, borderRadius: BorderRadius.md, borderLeftWidth: 4, borderLeftColor: colors.border, padding: Spacing.md, marginTop: Spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <ModelBadge model={modelName} />
          <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, fontStyle: 'italic' }}>Thinking...</Text>
        </View>
        <AnswerCardSkeleton />
      </View>
    );
  }

  if (!answer) return null;

  const modelAccent = getModelAccent(answer.model_name, colors);

  return (
    <View
      style={{
        backgroundColor: colors.surfaceElevated,
        borderRadius: BorderRadius.md,
        borderLeftWidth: 4,
        borderLeftColor: modelAccent,
        padding: Spacing.md,
        marginTop: Spacing.sm,
      }}
    >
      <ModelBadge model={answer.model_name} />
      {answerDisplay.isServiceError ? (
        <Text style={{ marginTop: Spacing.sm, fontSize: FontSize.sm, color: colors.error }}>
          {answerDisplay.serviceErrorMessage}
        </Text>
      ) : (
        <ExpandableAiResponseText
          text={answerBody}
          resetKey={answer.id}
          defaultExpanded={!collapsed}
          collapsedLines={collapsedLines}
          onToggle={onToggle}
          blockSiblingPressRef={blockSiblingPressRef}
          captureTouches={captureTouches}
        />
      )}
    </View>
  );
}

export const AnswerCard = memo(AnswerCardComponent);
