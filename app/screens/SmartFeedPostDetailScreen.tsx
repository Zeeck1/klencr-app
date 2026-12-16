import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Animated,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { SmartFeedCarouselItem } from '../components/SmartFeedCarouselItem';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { updateSmartFeedVideoStore } from '../contexts/SmartFeedVideoActiveContext';
import {
  SmartFeedFullViewOverlayProvider,
  useSmartFeedFullViewOverlay,
} from '../contexts/SmartFeedFullViewOverlayContext';
import { useLeaderboardRanks } from '../hooks/useLeaderboardRanks';
import {
  computeSmartFeedCardMediaLayout,
  resolveSmartFeedCardFrameLayout,
} from '../lib/smartFeedLayout';
import {
  subscribePostReactionChanged,
  subscribePostDeleted,
  type PostReactionPatch,
} from '../lib/postActions';
import type { QuestionWithAnswers } from '../types/database';
import type { RootStackParamList } from '../navigation/types';
import { Spacing } from '../constants/theme';

type SmartFeedPostDetailRoute = RouteProp<RootStackParamList, 'SmartFeedPostDetail'>;
type Nav = NativeStackNavigationProp<RootStackParamList, 'SmartFeedPostDetail'>;

const noop = () => {};

function PostDetailBackdrop({
  primary,
  primaryLight,
  isDark,
}: {
  primary: string;
  primaryLight: string;
  isDark: boolean;
}) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="postDetailGlowTop" cx="88%" cy="8%" r="58%" fx="88%" fy="8%">
            <Stop offset="0%" stopColor={primary} stopOpacity={isDark ? 0.24 : 0.14} />
            <Stop offset="65%" stopColor={primary} stopOpacity={isDark ? 0.06 : 0.03} />
            <Stop offset="100%" stopColor={primary} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="postDetailGlowBottom" cx="10%" cy="88%" r="60%" fx="10%" fy="88%">
            <Stop offset="0%" stopColor={primaryLight} stopOpacity={isDark ? 0.18 : 0.12} />
            <Stop offset="70%" stopColor={primaryLight} stopOpacity={isDark ? 0.04 : 0.02} />
            <Stop offset="100%" stopColor={primaryLight} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#postDetailGlowTop)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#postDetailGlowBottom)" />
      </Svg>
    </View>
  );
}

export function SmartFeedPostDetailScreen() {
  return (
    <SmartFeedFullViewOverlayProvider>
      <SmartFeedPostDetailScreenInner />
    </SmartFeedFullViewOverlayProvider>
  );
}

function SmartFeedPostDetailScreenInner() {
  const route = useRoute<SmartFeedPostDetailRoute>();
  const navigation = useNavigation<Nav>();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { isFullViewOpen, openFullViewVideo } = useSmartFeedFullViewOverlay();
  const { rankByPostId } = useLeaderboardRanks();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const initialPost = route.params.post;
  const [post, setPost] = useState<QuestionWithAnswers>(initialPost);
  const scrollX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setPost(initialPost);
  }, [initialPost]);

  useEffect(() => {
    return subscribePostReactionChanged((patch: PostReactionPatch) => {
      setPost((prev) =>
        prev.id === patch.postId
          ? {
              ...prev,
              reaction_counts: patch.reaction_counts,
              user_reaction: patch.user_reaction,
            }
          : prev,
      );
    });
  }, []);

  useEffect(() => {
    return subscribePostDeleted((deletedId) => {
      if (deletedId === post.id) {
        navigation.goBack();
      }
    });
  }, [navigation, post.id]);

  const cardFrameLayout = useMemo(
    () => resolveSmartFeedCardFrameLayout(screenWidth),
    [screenWidth],
  );
  const mediaLayout = useMemo(
    () => computeSmartFeedCardMediaLayout(cardFrameLayout.cardContentWidth, 'default'),
    [cardFrameLayout.cardContentWidth],
  );

  const cardOffsetY = insets.top + 44 + Spacing.sm;

  useEffect(() => {
    if (!post.video_url) return;
    if (isFocused) {
      if (!isFullViewOpen) {
        updateSmartFeedVideoStore({
          activePostId: post.id,
          playbackEnabled: true,
          mountPostIds: [post.id],
          streamSuspended: false,
        });
      }
    } else if (!isFullViewOpen) {
      updateSmartFeedVideoStore({
        playbackEnabled: false,
      });
    }
  }, [isFocused, isFullViewOpen, post.id, post.video_url]);

  useEffect(() => {
    if (!post.video_url) return;
    return () => {
      updateSmartFeedVideoStore({
        activePostId: null,
        playbackEnabled: false,
        mountPostIds: [],
        streamSuspended: false,
      });
    };
  }, [post.video_url]);

  const handleVideoTapId = useCallback(
    (_postId: string, positionMs: number) => {
      openFullViewVideo(post, positionMs);
    },
    [openFullViewVideo, post],
  );

  const handleUserPress = useCallback(
    (uid: string) => {
      navigation.push('UserProfile', { userId: uid });
    },
    [navigation],
  );

  const handleOpenInsights = useCallback(
    (postId: string) => {
      navigation.navigate('Insights', { postId });
    },
    [navigation],
  );

  const handleGoBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PostDetailBackdrop
        primary={colors.primary}
        primaryLight={colors.primaryLight}
        isDark={isDark}
      />

      <TouchableOpacity
        style={[
          styles.backBtn,
          {
            top: insets.top + Spacing.sm,
            backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : colors.surface,
            borderColor: colors.borderLight,
          },
        ]}
        onPress={handleGoBack}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Ionicons name="chevron-back" size={24} color={colors.text} />
      </TouchableOpacity>

      <SmartFeedCarouselItem
        post={post}
        selectedTextPostId={post.id}
        onSelectTextPostId={noop}
        textQuadActive={false}
        index={0}
        scrollX={scrollX}
        slideHeight={screenHeight}
        screenWidth={screenWidth}
        screenHeight={screenHeight}
        cardOffsetY={cardOffsetY}
        bottomInset={insets.bottom}
        mediaLayout={mediaLayout}
        leaderboardRank={rankByPostId[post.id]}
        viewerUserId={user?.id}
        refreshing={false}
        showPullHint={false}
        onPostPressId={noop}
        onVideoTapId={handleVideoTapId}
        onUserPress={handleUserPress}
        onDeleted={handleGoBack}
        onAuthorBlocked={handleGoBack}
        onOpenInsights={handleOpenInsights}
        initialOpenAdvices={Boolean(route.params.initialOpenAdvices)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  backBtn: {
    position: 'absolute',
    left: Spacing.lg,
    zIndex: 25,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
});
