import React, { memo } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SmartFeedTextMiniCard } from './SmartFeedTextMiniCard';
import { useTheme } from '../contexts/ThemeContext';
import type { QuestionWithAnswers } from '../types/database';
import { BorderRadius, Spacing } from '../constants/theme';

const GRID_GAP = Spacing.sm;
const GRID_PADDING = Spacing.md;

type SmartFeedTextQuadSlideProps = {
  posts: QuestionWithAnswers[];
  screenWidth: number;
  maxCardHeight: number;
  viewerUserId?: string;
  onOpenGridPost: (postId: string) => void;
  onUserPress: (userId: string) => void;
  onToggleTextQuad?: () => void;
};

function SmartFeedTextQuadSlideComponent({
  posts,
  screenWidth,
  maxCardHeight,
  viewerUserId,
  onOpenGridPost,
  onUserPress,
  onToggleTextQuad,
}: SmartFeedTextQuadSlideProps) {
  const { colors, isDark } = useTheme();
  const innerWidth = screenWidth - GRID_PADDING * 2;
  const cellWidth = (innerWidth - GRID_GAP) / 2;
  const toolbarHeight = onToggleTextQuad ? 28 : 0;
  const cellHeight = (maxCardHeight - GRID_PADDING * 2 - GRID_GAP * 2 - toolbarHeight) / 2;
  const topRow = posts.slice(0, 2);
  const bottomRow = posts.slice(2, 4);

  const renderRow = (rowPosts: QuestionWithAnswers[]) => (
    <View style={[styles.row, { gap: GRID_GAP }]}>
      {rowPosts.map((post) => (
        <SmartFeedTextMiniCard
          key={post.id}
          post={post}
          width={cellWidth}
          height={cellHeight}
          viewerUserId={viewerUserId}
          onUserPress={onUserPress}
          onOpenPost={() => onOpenGridPost(post.id)}
        />
      ))}
    </View>
  );

  return (
    <View style={[styles.root, { maxHeight: maxCardHeight, padding: GRID_PADDING, gap: GRID_GAP }]}>
      {onToggleTextQuad ? (
        <View style={styles.toolbar}>
          <TouchableOpacity
            onPress={onToggleTextQuad}
            accessibilityRole="button"
            accessibilityLabel="Back to single post view"
            style={[
              styles.toolbarButton,
              { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.primary + '14' },
            ]}
          >
            <Ionicons name="albums-outline" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>
      ) : null}
      {topRow.length > 0 ? renderRow(topRow) : null}
      {bottomRow.length > 0 ? renderRow(bottomRow) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignSelf: 'stretch',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: 2,
  },
  toolbarButton: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
});

export const SmartFeedTextQuadSlide = memo(SmartFeedTextQuadSlideComponent);
