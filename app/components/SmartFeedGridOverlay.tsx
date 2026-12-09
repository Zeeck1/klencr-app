import React, { memo, useCallback, useLayoutEffect, useRef } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { SmartFeedQuadSlide } from './SmartFeedQuadSlide';
import { SmartFeedCardShell } from './SmartFeedCardShell';
import { useTheme } from '../contexts/ThemeContext';
import type { SmartFeedTextPage } from '../lib/smartFeedTextPages';
import type { SmartFeedPostType } from '../lib/smartFeedPostType';
import { SMART_FEED_CARD_BOTTOM_RESERVE } from '../lib/smartFeedChrome';

type SmartFeedGridOverlayProps = {
  contentType: SmartFeedPostType;
  gridPages: SmartFeedTextPage[];
  pageIndex: number;
  screenWidth: number;
  slideHeight: number;
  cardOffsetY: number;
  cardContentWidth: number;
  cardHorizontalInset: number;
  bottomInset: number;
  viewerUserId?: string;
  onOpenGridPost: (postId: string) => void;
  onUserPress: (userId: string) => void;
  onCloseGrid: () => void;
  onPageIndexChange: (pageIndex: number) => void;
};

function SmartFeedGridOverlayComponent({
  contentType,
  gridPages,
  pageIndex,
  screenWidth,
  slideHeight,
  cardOffsetY,
  cardContentWidth,
  cardHorizontalInset,
  bottomInset,
  viewerUserId,
  onOpenGridPost,
  onUserPress,
  onCloseGrid,
  onPageIndexChange,
}: SmartFeedGridOverlayProps) {
  const { isDark } = useTheme();
  const listRef = useRef<FlatList<SmartFeedTextPage>>(null);
  const screenBase = isDark ? '#0B0B12' : '#F4F3FF';
  const cardBottom = bottomInset + SMART_FEED_CARD_BOTTOM_RESERVE;
  const maxCardHeight = slideHeight - cardOffsetY - cardBottom;
  const shellVariant = contentType === 'text' ? 'text' : contentType;

  useLayoutEffect(() => {
    const safeIndex = Math.max(0, Math.min(pageIndex, Math.max(0, gridPages.length - 1)));
    listRef.current?.scrollToOffset({ offset: safeIndex * screenWidth, animated: false });
  }, [pageIndex, screenWidth, gridPages.length]);

  const handleMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (screenWidth <= 0) return;
      const index = Math.round(e.nativeEvent.contentOffset.x / screenWidth);
      onPageIndexChange(index);
    },
    [onPageIndexChange, screenWidth],
  );

  const renderPage = useCallback(
    ({ item }: { item: SmartFeedTextPage }) => (
      <View
        style={[
          styles.page,
          {
            width: screenWidth,
            height: slideHeight,
            backgroundColor: screenBase,
            paddingTop: cardOffsetY,
            paddingBottom: cardBottom,
          },
        ]}
      >
        <View
          style={[
            styles.cardFrame,
            {
              marginHorizontal: cardHorizontalInset,
              maxWidth: cardContentWidth,
              width: cardContentWidth,
              maxHeight: maxCardHeight,
            },
          ]}
        >
          <SmartFeedCardShell postType={contentType} variant={shellVariant}>
            <SmartFeedQuadSlide
              posts={item.posts}
              contentType={contentType}
              screenWidth={cardContentWidth}
              maxCardHeight={maxCardHeight}
              viewerUserId={viewerUserId}
              onOpenGridPost={onOpenGridPost}
              onUserPress={onUserPress}
              onCloseGrid={onCloseGrid}
            />
          </SmartFeedCardShell>
        </View>
      </View>
    ),
    [
      cardBottom,
      cardContentWidth,
      cardHorizontalInset,
      cardOffsetY,
      contentType,
      maxCardHeight,
      onCloseGrid,
      onOpenGridPost,
      onUserPress,
      screenBase,
      screenWidth,
      shellVariant,
      slideHeight,
      viewerUserId,
    ],
  );

  return (
    <View style={[styles.overlay, { backgroundColor: screenBase }]}>
      <FlatList
        ref={listRef}
        data={gridPages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        renderItem={renderPage}
        keyExtractor={(item) => item.id}
        style={styles.list}
        getItemLayout={(_, index) => ({
          length: screenWidth,
          offset: screenWidth * index,
          index,
        })}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        decelerationRate="fast"
        bounces={gridPages.length > 1}
        overScrollMode="never"
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 4,
  },
  list: {
    flex: 1,
  },
  page: {
    justifyContent: 'flex-start',
  },
  cardFrame: {
    alignSelf: 'center',
    flex: 1,
  },
});

export const SmartFeedGridOverlay = memo(SmartFeedGridOverlayComponent);
