import React, { memo } from 'react';
import { View, StyleSheet } from 'react-native';
import { SmartFeedTextMiniCard } from './SmartFeedTextMiniCard';
import { SmartFeedMediaMiniCard } from './SmartFeedMediaMiniCard';
import { SmartFeedGridToggleButton } from './SmartFeedGridToggleButton';
import { useTheme } from '../contexts/ThemeContext';
import type { SmartFeedPostType } from '../lib/smartFeedPostType';
import type { QuestionWithAnswers } from '../types/database';
import { Spacing } from '../constants/theme';

const GRID_GAP = Spacing.sm;
const GRID_PADDING = Spacing.md;

type SmartFeedQuadSlideProps = {
  posts: QuestionWithAnswers[];
  contentType: SmartFeedPostType;
  screenWidth: number;
  maxCardHeight: number;
  viewerUserId?: string;
  onOpenGridPost: (postId: string) => void;
  onUserPress: (userId: string) => void;
  onCloseGrid?: () => void;
};

function SmartFeedQuadSlideComponent({
  posts,
  contentType,
  screenWidth,
  maxCardHeight,
  viewerUserId,
  onOpenGridPost,
  onUserPress,
  onCloseGrid,
}: SmartFeedQuadSlideProps) {
  const { colors, isDark } = useTheme();
  const innerWidth = screenWidth - GRID_PADDING * 2;
  const cellWidth = (innerWidth - GRID_GAP) / 2;
  const toolbarHeight = onCloseGrid ? 28 : 0;
  const cellHeight = (maxCardHeight - GRID_PADDING * 2 - GRID_GAP * 2 - toolbarHeight) / 2;
  const topRow = posts.slice(0, 2);
  const bottomRow = posts.slice(2, 4);

  const renderTile = (post: QuestionWithAnswers) => {
    if (contentType === 'text') {
      return (
        <SmartFeedTextMiniCard
          key={post.id}
          post={post}
          width={cellWidth}
          height={cellHeight}
          viewerUserId={viewerUserId}
          onUserPress={onUserPress}
          onOpenPost={() => onOpenGridPost(post.id)}
        />
      );
    }

    return (
      <SmartFeedMediaMiniCard
        key={post.id}
        post={post}
        variant={contentType}
        width={cellWidth}
        height={cellHeight}
        viewerUserId={viewerUserId}
        onUserPress={onUserPress}
        onOpenPost={() => onOpenGridPost(post.id)}
      />
    );
  };

  const renderRow = (rowPosts: QuestionWithAnswers[]) => (
    <View style={[styles.row, { gap: GRID_GAP }]}>
      {rowPosts.map((post) => renderTile(post))}
    </View>
  );

  return (
    <View style={[styles.root, { maxHeight: maxCardHeight, padding: GRID_PADDING, gap: GRID_GAP }]}>
      {onCloseGrid ? (
        <View style={styles.toolbar}>
          <SmartFeedGridToggleButton
            active
            variant="text"
            onPress={onCloseGrid}
            color={colors.primary}
            backgroundColor={isDark ? 'rgba(255,255,255,0.08)' : colors.primary + '14'}
          />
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
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
});

export const SmartFeedQuadSlide = memo(SmartFeedQuadSlideComponent);
