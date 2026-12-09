import React, { memo } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { ReactionBar } from './ReactionBar';
import { ReactorStack } from './ReactorStack';
import { SmartFeedAdviceToggle } from './SmartFeedAdviceToggle';
import { SavePostButton } from './SavePostButton';
import type { ReactionCounts } from '../types/database';
import { BorderRadius, Spacing } from '../constants/theme';

type SmartFeedMediaEngagementProps = {
  postId: string;
  reactionCounts: ReactionCounts;
  userReaction?: string | null;
  onReactionChange?: () => void;
  showReactors: boolean;
  reactorTotal: number;
  reactorRefreshKey?: number | string;
  onUserPress?: (userId: string) => void;
  adviceCount: number;
  advicesOpen: boolean;
  onToggleAdvices: () => void;
  userSaved?: boolean;
  canSave?: boolean;
  onSavedChange?: (saved: boolean) => void;
};

function SmartFeedMediaEngagementComponent({
  postId,
  reactionCounts,
  userReaction,
  onReactionChange,
  showReactors,
  reactorTotal,
  reactorRefreshKey,
  onUserPress,
  adviceCount,
  advicesOpen,
  onToggleAdvices,
  userSaved = false,
  canSave = true,
  onSavedChange,
}: SmartFeedMediaEngagementProps) {
  const { colors, isDark } = useTheme();

  return (
    <View style={styles.strip}>
      <View style={styles.row}>
        <View style={styles.reactionsColumn}>
          <ReactionBar
            postId={postId}
            counts={reactionCounts}
            userReaction={userReaction}
            onReactionChange={onReactionChange}
            variant="media"
          />
          {showReactors ? (
            <ReactorStack
              postId={postId}
              totalCount={reactorTotal}
              refreshKey={reactorRefreshKey}
              onUserPress={onUserPress}
              variant="compact"
              showReactionBadge
              style={styles.reactorStack}
            />
          ) : null}
        </View>
        <View style={styles.actionsRight}>
          <SavePostButton postId={postId} saved={userSaved} disabled={!canSave} onSavedChange={onSavedChange} size="sm" showAddedToast />
          <SmartFeedAdviceToggle
            adviceCount={adviceCount}
            active={advicesOpen}
            onPress={onToggleAdvices}
            compact
          />
        </View>
      </View>
    </View>
  );
}

const ACTION_SIZE = 36;

const styles = StyleSheet.create({
  strip: {
    marginHorizontal: -Spacing.lg,
    marginTop: -2,
    paddingHorizontal: Spacing.lg,
    paddingTop: 0,
    paddingBottom: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  reactionsColumn: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  reactorStack: {
    marginTop: Spacing.xs,
  },
  actionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  iconButton: {
    width: ACTION_SIZE,
    height: ACTION_SIZE,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.72,
  },
});

export const SmartFeedMediaEngagement = memo(SmartFeedMediaEngagementComponent);
