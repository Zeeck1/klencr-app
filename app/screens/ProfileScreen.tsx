import React, { memo, useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from 'react';
import {
  View,
  Text,
  Animated,
  Easing,
  TouchableOpacity,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  RefreshControl,
  Platform,
  Alert,
  Modal,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { format } from 'date-fns';
import { ProfilePostCard } from '../components/ProfilePostCard';
import { PremiumUpgradeModal } from '../components/PremiumUpgradeModal';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { useFollow } from '../hooks/useFollow';
import { useLeaderboardRanks, type LeaderboardRank } from '../hooks/useLeaderboardRanks';
import { useSubscription } from '../hooks/useSubscription';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchFeed,
  fetchSavedPosts,
  fetchUserTopAiModels,
  getFollowers,
  getFollowing,
  type UserTopAiModel,
} from '../lib/api';
import { AiModelLogo } from '../components/AiModelLogo';
import { MODEL_BRAND } from '../types/models';
import { getOrCreateConversation } from '../lib/chatService';
import { prefetchPostThumbnailsBatch } from '../lib/videoPrefetch';
import { subscribePostDeleted } from '../lib/postActions';
import { cachedQuery } from '../lib/queryCache';
import { copyProfileLink, promptReportUserProfile, shareUserProfile } from '../lib/profileActions';
import { supabase } from '../lib/supabase';
import type { QuestionWithAnswers, User } from '../types/database';
import type { RootStackParamList } from '../navigation/types';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { APP_PREMIUM_NAME } from '../constants/appBranding';
import { SocialLabels } from '../constants/socialLabels';
import { FREE_TIER_LIMIT, PREMIUM_PRICE_MONTHLY, PREMIUM_TIER_LIMIT } from '../types/models';
import {
  filterSmartFeedPosts,
  getSmartFeedPostType,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import { CachedImageViewer, makeImageViewerHeader } from '../components/ImageViewerSafeHeader';
import { ProfileMediaTypeTabs } from '../components/ProfileMediaTypeTabs';
import { isVideoCoverUrl, ProfileCoverMedia, stripProfileCoverLayout } from '../lib/profileCoverMedia';

function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

function formatCompactStat(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0';
  if (value < 1000) return String(Math.floor(value));
  if (value < 1_000_000) {
    const k = value / 1000;
    const formatted = value >= 100_000 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
    return `${formatted}K`;
  }
  const m = value / 1_000_000;
  return `${m.toFixed(1).replace(/\.0$/, '')}M`;
}

type ProfileTab = 'posts' | 'saved' | 'followers' | 'following';

type ProfileListRow =
  | { kind: 'post-row'; key: string; posts: QuestionWithAnswers[] }
  | { kind: 'user'; key: string; user: Partial<User> };

const PostRowSeparator = memo(function PostRowSeparator() {
  return <View style={{ height: Spacing.sm + 2 }} />;
});

const UserRowSeparator = memo(function UserRowSeparator() {
  return <View style={{ height: Spacing.sm }} />;
});

type ProfilePostGridRowProps = {
  posts: QuestionWithAnswers[];
  cardWidth: number;
  horizontalPadding: number;
  gap: number;
  onPressPost: (post: QuestionWithAnswers) => void;
  rankByPostId: Partial<Record<string, LeaderboardRank>>;
  viewerUserId?: string;
  onSavedChange: (postId: string, saved: boolean) => void;
  showInsightsAction: boolean;
  onOpenInsights?: (postId: string) => void;
};

const ProfilePostGridRow = memo(function ProfilePostGridRow({
  posts,
  cardWidth,
  horizontalPadding,
  gap,
  onPressPost,
  rankByPostId,
  viewerUserId,
  onSavedChange,
  showInsightsAction,
  onOpenInsights,
}: ProfilePostGridRowProps) {
  return (
    <View
      style={[
        styles.postGridRow,
        { paddingHorizontal: horizontalPadding, gap },
      ]}
    >
      {posts.map((post) => (
        <ProfilePostCard
          key={post.id}
          post={post}
          cardWidth={cardWidth}
          onPress={() => onPressPost(post)}
          leaderboardRank={rankByPostId[post.id]}
          viewerUserId={viewerUserId}
          onSavedChange={onSavedChange}
          showInsightsAction={showInsightsAction}
          onOpenInsights={onOpenInsights}
        />
      ))}
    </View>
  );
});

interface ProfileScreenProps {
  profileUserId: string;
  currentUserId?: string;
  onPostPress: (post: QuestionWithAnswers, feedPosts: QuestionWithAnswers[]) => void;
  onVideoTap?: (post: QuestionWithAnswers, positionMs: number, feedPosts: QuestionWithAnswers[]) => void;
  onUserPress: (userId: string) => void;
  /** Display name, email, save — not app preferences. */
  onEditProfilePress?: () => void;
  /** Appearance, default view, subscription, sign out. */
  onSettingsPress?: () => void;
  /** Shown on pushed profiles (e.g. stack) — circular control on the primary header. */
  onBackPress?: () => void;
  isOwnProfile?: boolean;
  /** Opens a specific profile tab on first render (e.g. Collections from sidebar). */
  initialActiveTab?: ProfileTab;
  /** Own profile: open post insights hub. */
  onInsightsPress?: () => void;
  /** Own profile: open insights for a specific post. */
  onOpenPostInsights?: (postId: string) => void;
}

const TAB_LABELS: Record<ProfileTab, string> = {
  posts: 'Posts',
  saved: SocialLabels.collectionsTab,
  followers: SocialLabels.hooked,
  following: SocialLabels.hooking,
};

/** Scroll Y range where the collapsed top title fades in */
const COLLAPSED_TITLE_START = 140;
const COLLAPSED_TITLE_END = 220;
const MAX_COVER_PULL = 220;
const DEFAULT_COVER_EXTRA_GAP = 76;

type TwoDotRefreshLoaderProps = {
  scrollY: Animated.Value;
  refreshing: boolean;
  topOffset: number;
  primaryColor: string;
  accentColor: string;
};

/** TikTok-style two-dot pull/refresh loader centered over the expanding cover hero on iOS. */
function TwoDotRefreshLoader({
  scrollY,
  refreshing,
  topOffset,
  primaryColor,
  accentColor,
}: TwoDotRefreshLoaderProps) {
  const orbit = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!refreshing) {
      orbit.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(orbit, {
          toValue: 1,
          duration: 360,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(orbit, {
          toValue: 0,
          duration: 360,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [refreshing, orbit]);

  if (Platform.OS !== 'ios') return null;

  const pullOpacity = scrollY.interpolate({
    inputRange: [-55, -16, 0],
    outputRange: [1, 0.25, 0],
    extrapolate: 'clamp',
  });

  const translateY = scrollY.interpolate({
    inputRange: [-MAX_COVER_PULL, 0],
    outputRange: [MAX_COVER_PULL / 2, 0],
    extrapolate: 'clamp',
  });

  const leftDotX = refreshing
    ? orbit.interpolate({ inputRange: [0, 1], outputRange: [-7, 7] })
    : scrollY.interpolate({ inputRange: [-70, -10, 0], outputRange: [-7, -2, 0], extrapolate: 'clamp' });

  const rightDotX = refreshing
    ? orbit.interpolate({ inputRange: [0, 1], outputRange: [7, -7] })
    : scrollY.interpolate({ inputRange: [-70, -10, 0], outputRange: [7, 2, 0], extrapolate: 'clamp' });

  const leftScale = refreshing
    ? orbit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.2, 0.85] })
    : 1;
  const rightScale = refreshing
    ? orbit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.85, 1.2] })
    : 1;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.twoDotRefreshWrap,
        {
          top: topOffset,
          opacity: refreshing ? 1 : pullOpacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <Animated.View
        style={[
          styles.twoDotCircle,
          {
            backgroundColor: accentColor,
            transform: [{ translateX: leftDotX }, { scale: leftScale }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.twoDotCircle,
          {
            backgroundColor: primaryColor,
            transform: [{ translateX: rightDotX }, { scale: rightScale }],
          },
        ]}
      />
    </Animated.View>
  );
}

function emptyScrollOffsets(): Record<ProfileTab, number> {
  return { posts: 0, saved: 0, followers: 0, following: 0 };
}

function emptyPostsFilterScrollOffsets(): Record<SmartFeedPostType, number> {
  return { text: 0, photo: 0, video: 0 };
}

export function ProfileScreen({
  profileUserId,
  currentUserId,
  onPostPress,
  onVideoTap,
  onUserPress,
  onEditProfilePress,
  onSettingsPress,
  onBackPress,
  isOwnProfile = false,
  initialActiveTab,
  onInsightsPress,
  onOpenPostInsights,
}: ProfileScreenProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isFocused = useIsFocused();
  const { colors, isDark } = useTheme();
  const { rankByPostId, refreshLeaderboardRanks } = useLeaderboardRanks();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const gridHorizontalPadding = Spacing.lg;
  const gridGap = Spacing.sm + 2;
  const gridColumns = windowWidth >= 720 ? 3 : 2;
  const cardWidth = Math.max(
    130,
    Math.floor((windowWidth - gridHorizontalPadding * 2 - gridGap * (gridColumns - 1)) / gridColumns),
  );
  const { user: authUser } = useAuth();
  const authUserRef = useRef(authUser);
  const [messageLoading, setMessageLoading] = useState(false);
  useEffect(() => {
    authUserRef.current = authUser;
    // Mirror authUser edits (e.g. returning from EditProfile) immediately into profileUser.
    if (isOwnProfile && authUser) {
      setProfileUser((prev) => (prev ? { ...prev, ...authUser } : authUser));
    }
  }, [authUser, isOwnProfile]);

  const [profileUser, setProfileUser] = useState<User | null>(() =>
    isOwnProfile && authUser ? authUser : null,
  );
  const [posts, setPosts] = useState<QuestionWithAnswers[]>([]);
  const [savedPosts, setSavedPosts] = useState<QuestionWithAnswers[]>([]);
  const [followers, setFollowers] = useState<Partial<User>[]>([]);
  const [following, setFollowing] = useState<Partial<User>[]>([]);
  const [topAiModels, setTopAiModels] = useState<UserTopAiModel[]>([]);
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialActiveTab ?? 'posts');
  const [postsMediaFilter, setPostsMediaFilter] = useState<SmartFeedPostType>('text');
  const [savedMediaFilter, setSavedMediaFilter] = useState<SmartFeedPostType>('text');
  const [loading, setLoading] = useState(() => !(isOwnProfile && authUser));
  const [refreshing, setRefreshing] = useState(false);
  // Once user pulls to refresh on this profile visit, keep cover/avatar Live Photos static.
  const [freezeLiveMediaOnRefresh, setFreezeLiveMediaOnRefresh] = useState(false);
  const [bannerHeight, setBannerHeight] = useState(() => insets.top + 156 + DEFAULT_COVER_EXTRA_GAP);
  const [error, setError] = useState<string | null>(null);
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [profileMenuVisible, setProfileMenuVisible] = useState(false);
  const [profileImageViewerVisible, setProfileImageViewerVisible] = useState(false);
  const [profileImageViewerUri, setProfileImageViewerUri] = useState<string | null>(null);

  const pendingMenuActionRef = useRef<'share' | 'report' | null>(null);
  const pendingMenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingMenuTimer = useCallback(() => {
    if (pendingMenuTimerRef.current) {
      clearTimeout(pendingMenuTimerRef.current);
      pendingMenuTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearPendingMenuTimer(), [clearPendingMenuTimer]);

  const runPendingMenuAction = useCallback(() => {
    clearPendingMenuTimer();
    const action = pendingMenuActionRef.current;
    if (!action) return;
    pendingMenuActionRef.current = null;
    const name = profileUser?.display_name ?? 'User';
    if (action === 'share') {
      void shareUserProfile(profileUserId, name).catch((err) => {
        Alert.alert('Could not share', err instanceof Error ? err.message : 'Please try again.');
      });
    } else if (action === 'report') {
      promptReportUserProfile(profileUserId, name, {
        reportedEmail: profileUser?.email ?? null,
      });
    }
  }, [clearPendingMenuTimer, profileUser?.display_name, profileUser?.email, profileUserId]);

  const closeProfileMenu = useCallback(() => {
    setProfileMenuVisible(false);
  }, []);

  const handleShareProfile = useCallback(() => {
    const name = profileUser?.display_name ?? 'User';
    if (!profileMenuVisible) {
      void shareUserProfile(profileUserId, name).catch((err) => {
        Alert.alert('Could not share', err instanceof Error ? err.message : 'Please try again.');
      });
      return;
    }
    pendingMenuActionRef.current = 'share';
    clearPendingMenuTimer();
    setProfileMenuVisible(false);
    // Fallback for platforms where Modal.onDismiss does not fire (e.g. Android)
    pendingMenuTimerRef.current = setTimeout(runPendingMenuAction, 420);
  }, [clearPendingMenuTimer, profileMenuVisible, profileUser?.display_name, profileUserId, runPendingMenuAction]);

  const handleCopyProfileLink = useCallback(() => {
    setProfileMenuVisible(false);
    void copyProfileLink(profileUserId).catch((err) => {
      Alert.alert('Could not copy link', err instanceof Error ? err.message : 'Please try again.');
    });
  }, [profileUserId]);

  const handleReportProfile = useCallback(() => {
    pendingMenuActionRef.current = 'report';
    clearPendingMenuTimer();
    setProfileMenuVisible(false);
    pendingMenuTimerRef.current = setTimeout(runPendingMenuAction, 420);
  }, [clearPendingMenuTimer, runPendingMenuAction]);

  useEffect(() => {
    if (initialActiveTab) setActiveTab(initialActiveTab);
  }, [initialActiveTab]);

  const openProfileImage = useCallback((uri: string) => {
    setProfileImageViewerUri(uri);
    setProfileImageViewerVisible(true);
  }, []);

  const ProfileImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setProfileImageViewerVisible(false)),
    [],
  );

  const postsRef = useRef(posts);
  const savedPostsRef = useRef(savedPosts);
  postsRef.current = posts;
  savedPostsRef.current = savedPosts;

  const activePostsRef = useRef(posts);
  activePostsRef.current =
    activeTab === 'saved'
      ? filterSmartFeedPosts(savedPosts, savedMediaFilter)
      : activeTab === 'posts'
        ? filterSmartFeedPosts(posts, postsMediaFilter)
        : posts;

  const handlePostDeleted = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    setSavedPosts((prev) => prev.filter((p) => p.id !== postId));
  }, []);

  useEffect(() => {
    return subscribePostDeleted(handlePostDeleted);
  }, [handlePostDeleted]);

  const handleAuthorBlocked = useCallback((authorId: string) => {
    setPosts((prev) => prev.filter((p) => p.user_id !== authorId));
    setSavedPosts((prev) => prev.filter((p) => p.user_id !== authorId));
  }, []);

  const handlePostSavedChange = useCallback((postId: string, saved: boolean) => {
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, user_saved: saved } : p)));
    if (saved) {
      if (!isOwnProfile) return;
      setSavedPosts((prev) => {
        if (prev.some((p) => p.id === postId)) {
          return prev.map((p) => (p.id === postId ? { ...p, user_saved: true } : p));
        }
        const source = postsRef.current.find((p) => p.id === postId);
        if (!source) return prev;
        return [{ ...source, user_saved: true }, ...prev];
      });
      return;
    }
    setSavedPosts((prev) => prev.filter((p) => p.id !== postId));
  }, [isOwnProfile]);

  const flatListRef = useRef<Animated.FlatList<QuestionWithAnswers | Partial<User>> | null>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollOffsets = useRef<Record<ProfileTab, number>>(emptyScrollOffsets());
  const postsFilterScrollOffsets = useRef<Record<SmartFeedPostType, number>>(emptyPostsFilterScrollOffsets());
  const savedFilterScrollOffsets = useRef<Record<SmartFeedPostType, number>>(emptyPostsFilterScrollOffsets());

  const collapsedTitleOpacity = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [COLLAPSED_TITLE_START, COLLAPSED_TITLE_END],
        outputRange: [0, 1],
        extrapolate: 'clamp',
      }),
    [scrollY],
  );

  const safeBannerH = Math.max(180, bannerHeight);

  // Stretch cover smoothly downward from top (y = 0 stays locked at top edge on pull-to-refresh)
  // while scrolling 1:1 upward when browsing posts below.
  const coverScale = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-MAX_COVER_PULL, 0, 1],
        outputRange: [1 + MAX_COVER_PULL / safeBannerH, 1, 1],
        extrapolate: 'clamp',
      }),
    [scrollY, safeBannerH],
  );

  const coverTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-MAX_COVER_PULL, 0, 2000],
        outputRange: [MAX_COVER_PULL / 2, 0, -2000],
        extrapolateLeft: 'clamp',
        extrapolateRight: 'extend',
      }),
    [scrollY],
  );

  // Keeps top back/share/settings icons locked at y = 0 during pull-to-refresh.
  const topBarTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-400, 0, 2000],
        outputRange: [0, 0, -2000],
        extrapolateLeft: 'clamp',
        extrapolateRight: 'extend',
      }),
    [scrollY],
  );

  // Tracks the top edge of the lower content body so cover bleed never shows behind posts
  // and below sections slide down smoothly during pull-to-refresh.
  const pageBgTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-400, 0, Math.max(1, bannerHeight)],
        outputRange: [400, 0, -Math.max(1, bannerHeight)],
        extrapolateLeft: 'extend',
        extrapolateRight: 'clamp',
      }),
    [scrollY, bannerHeight],
  );

  const fallbackTopAiModels = useMemo<UserTopAiModel[]>(() => {
    if (posts.length === 0) return [];
    const counts = new Map<UserTopAiModel['ai_model'], number>();
    for (const p of posts) {
      for (const ans of p.ai_answers ?? []) {
        const m = ans.model_name as UserTopAiModel['ai_model'];
        if (m === 'claude' || m === 'chatgpt' || m === 'gemini' || m === 'grok' || m === 'klencr') {
          counts.set(m, (counts.get(m) ?? 0) + 1);
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([ai_model, usage_count]) => ({ ai_model, usage_count }));
  }, [posts]);

  const {
    isFollowing,
    followerCount,
    followingCount,
    loading: followLoading,
    toggleFollow,
    refresh: refreshFollowMeta,
  } = useFollow(profileUserId, currentUserId);

  const { isPremium, currentPeriodEnd, loading: subLoading, subscribe, checkStatus } = useSubscription(
    profileUser?.is_premium ?? false,
  );

  useEffect(() => {
    if (isOwnProfile && profileUser?.is_premium) checkStatus();
  }, [isOwnProfile, profileUser?.id, profileUser?.is_premium, checkStatus]);

  const followListsHiddenPublic = !isOwnProfile && !!profileUser?.follow_lists_hidden;
  const savedPostsHiddenPublic = !isOwnProfile && !!profileUser?.saved_posts_hidden;

  const visibleTabs: ProfileTab[] = useMemo(() => {
    const tabs: ProfileTab[] = ['posts'];
    if (isOwnProfile || !savedPostsHiddenPublic) tabs.push('saved');
    if (!followListsHiddenPublic) tabs.push('followers', 'following');
    return tabs;
  }, [followListsHiddenPublic, isOwnProfile, savedPostsHiddenPublic]);

  useEffect(() => {
    if (!visibleTabs.includes(activeTab)) {
      setActiveTab('posts');
    }
  }, [visibleTabs, activeTab]);

  const loadProfile = useCallback(async () => {
    const hasInitialUser = isOwnProfile && Boolean(authUserRef.current);
    if (!hasInitialUser) {
      setLoading(true);
    }
    setError(null);

    const postsPromise = fetchFeed(0, 24, profileUserId)
      .then((feedData) => {
        setPosts(feedData);
        prefetchPostThumbnailsBatch(feedData.slice(0, 6));
      })
      .catch(() => {});

    const topModelsPromise = fetchUserTopAiModels(profileUserId, 3)
      .then(setTopAiModels)
      .catch(() => {});

    const secondaryPromise = Promise.all([
      fetchSavedPosts(profileUserId, 0, 24).catch(() => [] as QuestionWithAnswers[]),
      getFollowers(profileUserId).catch(() => [] as Partial<User>[]),
      getFollowing(profileUserId).catch(() => [] as Partial<User>[]),
    ]).then(([savedData, followersData, followingData]) => {
      setSavedPosts(savedData);
      setFollowers(followersData);
      setFollowing(followingData);
    });

    try {
      const userData = await cachedQuery<User | null>(
        `profile_user:${profileUserId}`,
        20_000,
        async () => {
          const { data } = await supabase
            .from('users')
            .select('*')
            .eq('id', profileUserId)
            .single();
          return (data as User | null) ?? null;
        },
      );

      if (userData) {
        setProfileUser(userData);
      } else if (isOwnProfile && authUserRef.current) {
        setProfileUser(authUserRef.current);
      } else {
        setError('Could not load profile');
      }
    } catch {
      if (isOwnProfile && authUserRef.current) {
        setProfileUser(authUserRef.current);
      } else {
        setError('Could not load profile');
      }
    } finally {
      setLoading(false);
    }

    await Promise.all([postsPromise, topModelsPromise, secondaryPromise]);
  }, [profileUserId, isOwnProfile]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const effectiveProfileUser = isOwnProfile && authUser ? authUser : profileUser;
  const profileAvatarUri = effectiveProfileUser?.avatar_url ?? null;
  const profileBackgroundUri = effectiveProfileUser?.background_avatar_url ?? null;

  useEffect(() => {
    // Allow one-shot playback for a newly navigated profile or newly uploaded media URL.
    setFreezeLiveMediaOnRefresh(false);
  }, [profileUserId, profileAvatarUri, profileBackgroundUri]);

  useEffect(() => {
    scrollOffsets.current = emptyScrollOffsets();
    postsFilterScrollOffsets.current = emptyPostsFilterScrollOffsets();
    savedFilterScrollOffsets.current = emptyPostsFilterScrollOffsets();
    setPostsMediaFilter('text');
    setSavedMediaFilter('text');
    scrollY.setValue(0);
  }, [profileUserId, scrollY]);

  const postsTypeCounts = useMemo(() => {
    const counts: Record<SmartFeedPostType, number> = { text: 0, photo: 0, video: 0 };
    for (const post of posts) {
      counts[getSmartFeedPostType(post)] += 1;
    }
    return counts;
  }, [posts]);

  const savedTypeCounts = useMemo(() => {
    const counts: Record<SmartFeedPostType, number> = { text: 0, photo: 0, video: 0 };
    for (const post of savedPosts) {
      counts[getSmartFeedPostType(post)] += 1;
    }
    return counts;
  }, [savedPosts]);

  const onRefresh = useCallback(async () => {
    setFreezeLiveMediaOnRefresh(true);
    setRefreshing(true);
    try {
      const [feedData, savedData, followersData, followingData, topModelsData] = await Promise.all([
        fetchFeed(0, 50, profileUserId).catch(() => [] as QuestionWithAnswers[]),
        fetchSavedPosts(profileUserId).catch(() => [] as QuestionWithAnswers[]),
        getFollowers(profileUserId).catch(() => [] as Partial<User>[]),
        getFollowing(profileUserId).catch(() => [] as Partial<User>[]),
        fetchUserTopAiModels(profileUserId, 3).catch(() => [] as UserTopAiModel[]),
        refreshFollowMeta(),
        refreshLeaderboardRanks(),
      ]);
      setPosts(feedData);
      setSavedPosts(savedData);
      setFollowers(followersData);
      setFollowing(followingData);
      setTopAiModels(topModelsData);
      const { data } = await supabase.from('users').select('*').eq('id', profileUserId).single();
      if (data) setProfileUser(data as User);
      else if (isOwnProfile && authUserRef.current) setProfileUser(authUserRef.current);
    } finally {
      setRefreshing(false);
    }
  }, [profileUserId, isOwnProfile, refreshFollowMeta, refreshLeaderboardRanks]);

  const handleToggleFollow = useCallback(async () => {
    await toggleFollow();
    try {
      const [followersData, followingData] = await Promise.all([
        getFollowers(profileUserId),
        getFollowing(profileUserId),
      ]);
      setFollowers(followersData);
      setFollowing(followingData);
    } catch {
      /* ignore */
    }
  }, [toggleFollow, profileUserId]);

  const handleMessagePress = useCallback(async () => {
    if (!profileUser || !currentUserId || messageLoading || !isFollowing) return;
    setMessageLoading(true);
    try {
      const conversationId = await getOrCreateConversation(profileUser.id);
      navigation.navigate('Main', {
        screen: 'Chat',
        params: {
          screen: 'ChatThread',
          params: {
            peerId: profileUser.id,
            peerName: profileUser.display_name || 'User',
            accentColor: accentFromId(profileUser.id),
            peerAvatarUrl: profileUser.avatar_url,
            peerIsPremium: profileUser.is_premium,
            conversationId,
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start a chat';
      Alert.alert('Messages', msg);
    } finally {
      setMessageLoading(false);
    }
  }, [profileUser, currentUserId, messageLoading, isFollowing, navigation]);

  const listData = useMemo<ProfileListRow[]>(() => {
    if (activeTab === 'posts' || activeTab === 'saved') {
      const filtered =
        activeTab === 'posts'
          ? filterSmartFeedPosts(posts, postsMediaFilter)
          : filterSmartFeedPosts(savedPosts, savedMediaFilter);
      const rows: ProfileListRow[] = [];
      for (let i = 0; i < filtered.length; i += gridColumns) {
        const chunk = filtered.slice(i, i + gridColumns);
        rows.push({
          kind: 'post-row',
          key: `row-${chunk.map((p) => p.id).join('-')}`,
          posts: chunk,
        });
      }
      return rows;
    }
    const usersList = activeTab === 'followers' ? followers : following;
    return usersList.map((u, idx) => ({
      kind: 'user',
      key: u.id ?? `user-${idx}`,
      user: u,
    }));
  }, [activeTab, posts, postsMediaFilter, savedPosts, savedMediaFilter, followers, following, gridColumns]);

  const selectPostsMediaFilter = useCallback(
    (filter: SmartFeedPostType) => {
      if (filter === postsMediaFilter) return;
      postsFilterScrollOffsets.current[postsMediaFilter] = scrollOffsets.current.posts;
      setPostsMediaFilter(filter);
      const nextOffset = postsFilterScrollOffsets.current[filter];
      scrollOffsets.current.posts = nextOffset;
      scrollY.setValue(nextOffset);
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToOffset({ offset: nextOffset, animated: false });
      });
    },
    [postsMediaFilter, scrollY],
  );

  const selectSavedMediaFilter = useCallback(
    (filter: SmartFeedPostType) => {
      if (filter === savedMediaFilter) return;
      savedFilterScrollOffsets.current[savedMediaFilter] = scrollOffsets.current.saved;
      setSavedMediaFilter(filter);
      const nextOffset = savedFilterScrollOffsets.current[filter];
      scrollOffsets.current.saved = nextOffset;
      scrollY.setValue(nextOffset);
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToOffset({ offset: nextOffset, animated: false });
      });
    },
    [savedMediaFilter, scrollY],
  );

  const isPostTab = activeTab === 'posts' || activeTab === 'saved';

  useLayoutEffect(() => {
    const y = scrollOffsets.current[activeTab];
    scrollY.setValue(y);
    requestAnimationFrame(() => {
      flatListRef.current?.scrollToOffset({ offset: y, animated: false });
    });
  }, [activeTab, scrollY]);

  const onScrollAnimated = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: false,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          scrollOffsets.current[activeTab] = e.nativeEvent.contentOffset.y;
        },
      }),
    [activeTab, scrollY],
  );

  /** Do not add horizontal padding here in grid mode — it would shrink the header too. Grid inset is only on columnWrapperStyle. */
  const listContentStyle = useMemo(
    () => ({
      paddingBottom: 100,
    }),
    [],
  );

  const handlePressPost = useCallback(
    (post: QuestionWithAnswers) => {
      onPostPress(post, activePostsRef.current);
    },
    [onPostPress],
  );

  const profileRowKeyExtractor = useCallback((item: ProfileListRow) => item.key, []);

  const renderUserItem = useCallback(
    ({ item }: { item: Partial<User> }) => (
      <TouchableOpacity
        style={[
          styles.userRow,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderLight,
          },
        ]}
        onPress={() => item.id && onUserPress(item.id)}
        activeOpacity={0.85}
      >
        <View style={[styles.userAvatar, { backgroundColor: colors.primaryLight, overflow: 'hidden' }]}>
          {item.avatar_url ? (
            <Image
              source={{ uri: item.avatar_url }}
              style={styles.userAvatarImageFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              accessibilityLabel={item.display_name ?? 'User'}
            />
          ) : (
            <Text style={{ color: colors.white, fontWeight: '700', fontSize: FontSize.md }}>
              {(item.display_name ?? 'U')[0].toUpperCase()}
            </Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '700', color: colors.text, flexShrink: 1 }} numberOfLines={1}>
              {item.display_name ?? 'User'}
            </Text>
            {item.is_premium ? <PremiumBlueMark size={16} style={{ flexShrink: 0 }} /> : null}
          </View>
          <Text style={{ fontSize: FontSize.xs, color: colors.textTertiary, marginTop: 2 }}>View profile</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
      </TouchableOpacity>
    ),
    [colors.borderLight, colors.primaryLight, colors.surface, colors.text, colors.textTertiary, colors.white, onUserPress],
  );

  const renderProfileRow = useCallback(
    ({ item }: { item: ProfileListRow }) => {
      if (item.kind === 'post-row') {
        return (
          <ProfilePostGridRow
            posts={item.posts}
            cardWidth={cardWidth}
            horizontalPadding={gridHorizontalPadding}
            gap={gridGap}
            onPressPost={handlePressPost}
            rankByPostId={rankByPostId}
            viewerUserId={currentUserId}
            onSavedChange={handlePostSavedChange}
            showInsightsAction={isOwnProfile && activeTab === 'posts'}
            onOpenInsights={isOwnProfile ? onOpenPostInsights : undefined}
          />
        );
      }
      return renderUserItem({ item: item.user });
    },
    [
      activeTab,
      cardWidth,
      currentUserId,
      gridGap,
      gridHorizontalPadding,
      handlePostSavedChange,
      handlePressPost,
      isOwnProfile,
      onOpenPostInsights,
      rankByPostId,
      renderUserItem,
    ],
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error && !profileUser) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background, paddingHorizontal: Spacing.xxl }]}>
        <Text style={{ fontSize: 48, marginBottom: Spacing.lg }}>{'\u{1F614}'}</Text>
        <Text style={{ fontSize: FontSize.lg, fontWeight: '600', color: colors.text, marginBottom: Spacing.sm }}>Profile not found</Text>
        <Text style={{ fontSize: FontSize.md, color: colors.textSecondary, textAlign: 'center' }}>This profile could not be loaded.</Text>
        <TouchableOpacity
          onPress={loadProfile}
          style={{
            marginTop: Spacing.xl,
            backgroundColor: colors.primary,
            borderRadius: BorderRadius.lg,
            paddingHorizontal: Spacing.xxl,
            paddingVertical: Spacing.md,
          }}
        >
          <Text style={{ color: colors.white, fontWeight: '600', fontSize: FontSize.md }}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const displayName = effectiveProfileUser?.display_name ?? 'User';
  const initial = displayName[0].toUpperCase();
  const isLiveVideoCover = isVideoCoverUrl(profileBackgroundUri);
  const pauseProfileLiveMedia = !isFocused || freezeLiveMediaOnRefresh;

  const displayedTopAiModels = topAiModels.length > 0 ? topAiModels : fallbackTopAiModels;

  const statItems: { label: string; value: number; tab: ProfileTab }[] = [
    { label: 'Posts', value: posts.length, tab: 'posts' },
    { label: SocialLabels.hooked, value: followerCount, tab: 'followers' },
    { label: SocialLabels.hooking, value: followingCount, tab: 'following' },
  ];

  const renderPremiumSection = () => {
    if (isOwnProfile && !isPremium) {
      return (
        <View
          style={[
            styles.premiumUpsell,
            {
              backgroundColor: colors.surface,
              borderColor: colors.primary + '40',
            },
          ]}
        >
          <View style={styles.premiumUpsellInner}>
            <View style={styles.premiumUpsellTopRow}>
              <View style={styles.premiumUpsellLeft}>
                <View style={[styles.premiumIconBadge, { backgroundColor: colors.primary + '18' }]}>
                  <Ionicons name="sparkles" size={16} color={colors.primary} />
                </View>
                <Text style={[styles.premiumUpsellBrand, { color: colors.text }]}>{APP_PREMIUM_NAME}</Text>
              </View>
              <Text style={[styles.premiumPriceTag, { color: colors.primary }]}>
                ${PREMIUM_PRICE_MONTHLY}
                <Text style={[styles.premiumPriceTagMo, { color: colors.textTertiary }]}>/mo</Text>
              </Text>
            </View>
            <Text style={[styles.premiumUpsellOneLiner, { color: colors.textSecondary }]}>
              {PREMIUM_TIER_LIMIT} questions daily · Priority AI · Same plan as Settings
            </Text>
            <TouchableOpacity
              style={[styles.premiumCta, { backgroundColor: colors.primary }]}
              onPress={() => setPremiumModalOpen(true)}
              disabled={subLoading}
              activeOpacity={0.9}
            >
              {subLoading ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text style={styles.premiumCtaText}>Upgrade</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (isOwnProfile && isPremium) {
      const renews =
        currentPeriodEnd &&
        (() => {
          try {
            return format(new Date(currentPeriodEnd), 'MMM d, yyyy');
          } catch {
            return null;
          }
        })();

      return (
        <View
          style={[
            styles.premiumActiveCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.success + '35',
            },
          ]}
        >
          <View style={styles.premiumActiveRow}>
            <View style={[styles.premiumActiveBadge, { backgroundColor: colors.success + '18' }]}>
              <Ionicons name="shield-checkmark" size={18} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.premiumActiveTitle, { color: colors.text }]}>{APP_PREMIUM_NAME}</Text>
              <Text style={[styles.premiumActiveMeta, { color: colors.textTertiary }]}>
                {PREMIUM_TIER_LIMIT}/day · {renews ? `Renews ${renews}` : 'Active'}
              </Text>
            </View>
          </View>
        </View>
      );
    }

    if (!isOwnProfile && profileUser?.is_premium) {
      return (
        <View
          style={[
            styles.premiumOtherCard,
            {
              backgroundColor: colors.primary + '0D',
              borderColor: colors.primary + '28',
            },
          ]}
        >
          <Ionicons name="sparkles" size={16} color={colors.primary} style={{ marginRight: Spacing.sm }} />
          <Text style={[styles.premiumOtherInline, { color: colors.text }]}>
            <Text style={{ fontWeight: '800' }}>Pro</Text>
            {` · ${PREMIUM_TIER_LIMIT} questions/day`}
          </Text>
        </View>
      );
    }

    return null;
  };

  const AVATAR_SIZE = 96;
  const AVATAR_RADIUS = AVATAR_SIZE / 2;
  const primaryActionColor = colors.primary;
  const secondarySquareBg = isDark ? '#1A1A26' : colors.surface;
  const secondarySquareBorder = isDark ? 'rgba(255,255,255,0.12)' : colors.border;

  const renderHeader = () => (
    <View style={styles.profileHeaderWrap}>
      {/* ── Transparent hero spacer over the pinned cover backdrop; avatar/name/bio slide with pull ── */}
      <View
        style={[
          styles.profileHeroSpacer,
          {
            paddingTop: insets.top,
            paddingBottom: Spacing.lg,
          },
        ]}
        onLayout={(e) => {
          const measured = Math.round(e.nativeEvent.layout.height);
          if (measured > 0 && Math.abs(measured - bannerHeight) > 1) {
            setBannerHeight(measured);
          }
        }}
      >
        {profileBackgroundUri && !isLiveVideoCover ? (
          <Pressable
            style={[styles.coverTapZone, { height: insets.top + 110 }]}
            onPress={() => openProfileImage(stripProfileCoverLayout(profileBackgroundUri))}
            accessibilityRole="button"
            accessibilityLabel="View profile cover image"
          />
        ) : null}

        {/* Readability scrim behind name/bio + seamless fade into lower page background */}
        <View style={styles.bannerBottomFade} pointerEvents="none">
          <Svg width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={`bannerFade-${isDark ? 'd' : 'l'}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#0B0918" stopOpacity="0" />
                <Stop offset="0.45" stopColor="#0B0918" stopOpacity="0.48" />
                <Stop offset="0.84" stopColor={colors.background} stopOpacity="0.86" />
                <Stop offset="1" stopColor={colors.background} stopOpacity="1" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#bannerFade-${isDark ? 'd' : 'l'})`} />
          </Svg>
        </View>

        {/* Reserves exact vertical height of the sticky top icon bar */}
        <View style={styles.profileHeaderTopSpacer} pointerEvents="none" />

        {/* ── Circle avatar + Name / Bio overlaid cleanly over cover photo ── */}
        <View
          style={[styles.identityRow, { paddingHorizontal: Spacing.lg, zIndex: 2 }]}
          pointerEvents="box-none"
        >
          <View style={styles.avatarContainer}>
            <Pressable
              style={[
                styles.avatarCircleBox,
                {
                  width: AVATAR_SIZE,
                  height: AVATAR_SIZE,
                  borderRadius: AVATAR_RADIUS,
                  backgroundColor: colors.primary,
                },
              ]}
              onPress={
                profileAvatarUri && !isVideoCoverUrl(profileAvatarUri)
                  ? () => openProfileImage(stripProfileCoverLayout(profileAvatarUri))
                  : undefined
              }
              disabled={!profileAvatarUri || isVideoCoverUrl(profileAvatarUri)}
              accessibilityRole={profileAvatarUri && !isVideoCoverUrl(profileAvatarUri) ? 'button' : undefined}
              accessibilityLabel={profileAvatarUri ? `View ${displayName} profile photo` : `${displayName} profile photo`}
            >
              {profileAvatarUri ? (
                <ProfileCoverMedia
                  uri={profileAvatarUri}
                  style={styles.avatarImageFill}
                  paused={pauseProfileLiveMedia}
                  accessibilityLabel={`${displayName} profile photo`}
                />
              ) : (
                <Text style={{ color: colors.white, fontWeight: '800', fontSize: 34 }}>{initial}</Text>
              )}
            </Pressable>

            {isOwnProfile && onEditProfilePress ? (
              <TouchableOpacity
                style={[
                  styles.avatarCameraBadge,
                  {
                    backgroundColor: primaryActionColor,
                    borderColor: isDark ? '#121020' : '#FFFFFF',
                  },
                ]}
                onPress={onEditProfilePress}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Edit profile photo"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="camera" size={14} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.identityMeta} pointerEvents="none">
            <View style={styles.nameRow}>
              <Text style={[styles.displayName, styles.bannerTextShadow]} numberOfLines={1}>
                {displayName}
              </Text>
              {effectiveProfileUser?.is_premium ? <PremiumBlueMark size={18} /> : null}
            </View>
            {effectiveProfileUser?.tags && effectiveProfileUser.tags.length > 0 ? (
              <Text
                style={[
                  styles.bannerBioText,
                  styles.bannerTagsSoft,
                  isDark ? styles.bannerTagsDark : styles.bannerTagsLight,
                  { color: isDark ? 'rgba(255, 255, 255, 0.78)' : 'rgba(0, 0, 0, 0.62)' },
                ]}
                numberOfLines={2}
              >
                {effectiveProfileUser.tags.slice(0, 3).join(' · ')}
              </Text>
            ) : null}
          </View>
        </View>
      </View>

      {/* ── Lower profile body (bio, stats, CTAs, tabs) moves on pull-to-refresh over solid page background ── */}
      <View style={{ backgroundColor: colors.background }}>
        {/* ── Bio (Left-aligned) ── */}
        {effectiveProfileUser?.bio ? (
          <View style={[styles.bioSection, { paddingHorizontal: Spacing.lg }]}>
            <Text style={[styles.bioBodyText, { color: colors.text }]}>
              {effectiveProfileUser.bio}
            </Text>
          </View>
        ) : null}

        {/* ── Compact Bio-Integrated Metrics (inline count + label) ── */}
        <View style={[styles.statsCard, { paddingHorizontal: Spacing.lg }]}>
          {statItems.map((s, index) => {
            const canSwitch = visibleTabs.includes(s.tab);
            return (
              <React.Fragment key={s.label}>
                {index > 0 ? (
                  <Text style={[styles.statSeparator, { color: colors.textSecondary }]}>·</Text>
                ) : null}
                <TouchableOpacity
                  style={styles.statCell}
                  onPress={canSwitch ? () => setActiveTab(s.tab) : undefined}
                  disabled={!canSwitch}
                  activeOpacity={0.7}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  accessibilityRole={canSwitch ? 'button' : undefined}
                  accessibilityLabel={`${s.value} ${s.label}`}
                >
                  <Text style={[styles.statValue, { color: colors.text }]} numberOfLines={1}>
                    {formatCompactStat(s.value)}
                  </Text>
                  <Text style={[styles.statLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                    {s.label}
                  </Text>
                </TouchableOpacity>
              </React.Fragment>
            );
          })}
        </View>

        {displayedTopAiModels.length > 0 ? (
          <View style={[styles.topAiRow, { paddingHorizontal: Spacing.lg }]}>
            {displayedTopAiModels.map((item) => (
              <View
                key={item.ai_model}
                style={[
                  styles.topAiPill,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)',
                    borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight,
                  },
                ]}
              >
                <AiModelLogo model={item.ai_model} size={15} isDark={isDark} />
                <Text style={[styles.topAiName, { color: colors.text }]} numberOfLines={1}>
                  {MODEL_BRAND[item.ai_model] ?? item.ai_model}
                </Text>
                <Text style={[styles.topAiCount, { color: colors.textSecondary }]}>
                  {formatCompactStat(item.usage_count)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* ── Primary Pill CTA + Secondary Square Icon Actions ── */}
        {isOwnProfile && onEditProfilePress ? (
          <View style={[styles.profileActionRow, { paddingHorizontal: Spacing.lg }]}>
            <TouchableOpacity
              style={[styles.primaryPillBtn, { backgroundColor: primaryActionColor }]}
              onPress={onEditProfilePress}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
            >
              <Text style={styles.primaryPillBtnText}>Edit Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.secondarySquareBtn,
                { backgroundColor: secondarySquareBg, borderColor: secondarySquareBorder },
              ]}
              onPress={handleShareProfile}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Share profile"
            >
              <Ionicons name="share-outline" size={20} color={colors.text} />
            </TouchableOpacity>

            {onInsightsPress ? (
              <TouchableOpacity
                style={[
                  styles.secondarySquareBtn,
                  { backgroundColor: secondarySquareBg, borderColor: secondarySquareBorder },
                ]}
                onPress={onInsightsPress}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="View insights"
              >
                <Ionicons name="analytics-outline" size={20} color={colors.text} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : !isOwnProfile && currentUserId ? (
          <View style={[styles.profileActionRow, { paddingHorizontal: Spacing.lg }]}>
            <TouchableOpacity
              style={[
                styles.primaryPillBtn,
                {
                  backgroundColor: isFollowing ? secondarySquareBg : primaryActionColor,
                  borderWidth: isFollowing ? 1 : 0,
                  borderColor: isFollowing ? secondarySquareBorder : 'transparent',
                },
              ]}
              onPress={handleToggleFollow}
              disabled={followLoading}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel={isFollowing ? SocialLabels.hooked : SocialLabels.hookUserShort}
            >
              {followLoading ? (
                <ActivityIndicator size="small" color={isFollowing ? colors.primary : '#FFFFFF'} />
              ) : (
                <Text
                  style={[
                    styles.primaryPillBtnText,
                    { color: isFollowing ? colors.text : '#FFFFFF' },
                  ]}
                >
                  {isFollowing ? SocialLabels.hooked : SocialLabels.hook}
                </Text>
              )}
            </TouchableOpacity>

            {isFollowing ? (
              <TouchableOpacity
                style={[
                  styles.secondarySquareBtn,
                  { backgroundColor: secondarySquareBg, borderColor: secondarySquareBorder },
                ]}
                onPress={handleMessagePress}
                disabled={messageLoading}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Message ${profileUser?.display_name ?? 'user'}`}
              >
                {messageLoading ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.text} />
                )}
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.secondarySquareBtn,
                { backgroundColor: secondarySquareBg, borderColor: secondarySquareBorder },
              ]}
              onPress={handleCopyProfileLink}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Copy profile link"
            >
              <Ionicons name="link-outline" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={[styles.premiumSectionWrap, { paddingHorizontal: Spacing.lg }]}>
          {renderPremiumSection()}
        </View>

        {/* ── Tabs ── */}
        <View
          style={[
            styles.tabBar,
            {
              paddingHorizontal: Spacing.lg,
              borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
            },
          ]}
        >
          {visibleTabs.map((tab) => {
            const active = activeTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[
                  styles.tabItem,
                  { borderBottomColor: active ? primaryActionColor : 'transparent' },
                ]}
                onPress={() => setActiveTab(tab)}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      color: active ? colors.text : colors.textSecondary,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {TAB_LABELS[tab]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {(activeTab === 'posts' || activeTab === 'saved') ? (
          <View style={{ paddingHorizontal: Spacing.lg }}>
            <ProfileMediaTypeTabs
              active={activeTab === 'posts' ? postsMediaFilter : savedMediaFilter}
              counts={activeTab === 'posts' ? postsTypeCounts : savedTypeCounts}
              onSelect={activeTab === 'posts' ? selectPostsMediaFilter : selectSavedMediaFilter}
              colors={colors}
              isDark={isDark}
              itemNoun={activeTab === 'posts' ? 'posts' : 'collections'}
              variant="filter"
            />
          </View>
        ) : null}
      </View>
    </View>
  );

  const listEmpty = (message: string) => (
    <View style={styles.emptyWrap}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.borderLight }]}>
        <Ionicons name="folder-open-outline" size={28} color={colors.textTertiary} />
      </View>
      <Text style={{ fontSize: FontSize.md, color: colors.textSecondary, textAlign: 'center', marginTop: Spacing.md }}>{message}</Text>
    </View>
  );

  const emptyMessage =
    activeTab === 'posts'
      ? postsMediaFilter === 'text'
        ? 'No text posts yet'
        : postsMediaFilter === 'photo'
          ? 'No photo posts yet'
          : 'No video posts yet'
      : activeTab === 'saved'
        ? savedMediaFilter === 'text'
          ? isOwnProfile
            ? 'No text collections yet'
            : 'No text collections to show'
          : savedMediaFilter === 'photo'
            ? isOwnProfile
              ? 'No photo collections yet'
              : 'No photo collections to show'
            : isOwnProfile
              ? 'No video collections yet'
              : 'No video collections to show'
        : activeTab === 'followers'
          ? SocialLabels.noHookedYet
          : SocialLabels.notHookingAnyone;

  return (
    <>
      <View style={[styles.listWrap, { backgroundColor: colors.background }]}>
        {/* ── Pinned cover backdrop: locked at top & smoothly stretches downward on pull-to-refresh ── */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pinnedCoverBackdrop,
            {
              height: safeBannerH,
              backgroundColor: '#130D2E',
              transform: [{ translateY: coverTranslateY }, { scale: coverScale }],
            },
          ]}
        >
          {profileBackgroundUri ? (
            <ProfileCoverMedia
              uri={profileBackgroundUri}
              style={styles.profileHeaderCoverImage}
              paused={pauseProfileLiveMedia}
            />
          ) : (
            <Svg width="100%" height="100%" viewBox="0 0 390 250" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="profileWaveBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#1E1148" />
                  <Stop offset="0.5" stopColor="#26145C" />
                  <Stop offset="1" stopColor="#0D0B18" />
                </LinearGradient>
                <RadialGradient id="profileWaveGlowA" cx="35%" cy="18%" rx="55%" ry="60%">
                  <Stop offset="0" stopColor={primaryActionColor} stopOpacity="0.88" />
                  <Stop offset="0.6" stopColor={colors.primaryLight} stopOpacity="0.38" />
                  <Stop offset="1" stopColor="#130D2E" stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id="profileWaveGlowB" cx="80%" cy="62%" rx="52%" ry="55%">
                  <Stop offset="0" stopColor={primaryActionColor} stopOpacity="0.54" />
                  <Stop offset="1" stopColor="#130D2E" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="390" height="250" fill="url(#profileWaveBg)" />
              <Path
                d="M-30,170 C60,80 150,170 245,55 C305,-20 375,20 420,65 L420,250 L-30,250 Z"
                fill="url(#profileWaveGlowA)"
              />
              <Path
                d="M110,250 C175,135 265,130 390,40 L420,250 Z"
                fill="url(#profileWaveGlowB)"
              />
            </Svg>
          )}
        </Animated.View>

        {/* ── Lower page background sheet: slides down with pull-to-refresh & masks cover bleed ── */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pageBackgroundSheet,
            {
              top: bannerHeight,
              backgroundColor: colors.background,
              transform: [{ translateY: pageBgTranslateY }],
            },
          ]}
        />

        <Animated.FlatList
          ref={flatListRef}
          style={[styles.listOverflow, styles.flatListLayer]}
          data={listData}
          extraData={`${activeTab}-${postsMediaFilter}-${savedMediaFilter}-${gridColumns}-${cardWidth}-${Object.keys(rankByPostId)
            .sort()
            .map((id) => `${id}:${rankByPostId[id]}`)
            .join('|')}`}
          ListHeaderComponent={renderHeader()}
          ListHeaderComponentStyle={{ paddingBottom: Spacing.md }}
          removeClippedSubviews={false}
          initialNumToRender={6}
          maxToRenderPerBatch={4}
          updateCellsBatchingPeriod={50}
          windowSize={5}
          renderItem={renderProfileRow}
          keyExtractor={profileRowKeyExtractor}
          ItemSeparatorComponent={isPostTab ? PostRowSeparator : UserRowSeparator}
          contentContainerStyle={listContentStyle}
          showsVerticalScrollIndicator={false}
          onScroll={onScrollAnimated}
          scrollEventThrottle={16}
          ListEmptyComponent={listEmpty(emptyMessage)}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Platform.OS === 'ios' ? 'transparent' : colors.primary}
              colors={[colors.primary]}
              progressViewOffset={insets.top + 8}
            />
          }
        />

        <TwoDotRefreshLoader
          scrollY={scrollY}
          refreshing={refreshing}
          topOffset={insets.top + 44 + Math.round(DEFAULT_COVER_EXTRA_GAP * 0.65)}
          primaryColor={primaryActionColor}
          accentColor="#25F4EE"
        />

        {/* ── Pinned top bar buttons: stay steady over cover during pull-to-refresh ── */}
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.pinnedTopBarOverlay,
            {
              paddingTop: insets.top,
              transform: [{ translateY: topBarTranslateY }],
            },
          ]}
        >
          <View style={[styles.profileHeaderTopRow, { paddingHorizontal: Spacing.lg }]}>
            {onBackPress ? (
              <TouchableOpacity
                onPress={onBackPress}
                style={styles.bannerTopIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <View style={styles.headerBackPlaceholder} />
            )}

            {isOwnProfile ? (
              <View style={styles.profileHeaderActions}>
                {onInsightsPress ? (
                  <TouchableOpacity
                    style={styles.bannerTopIconBtn}
                    onPress={onInsightsPress}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Insights"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="analytics-outline" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.bannerTopIconBtn}
                  onPress={handleShareProfile}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Share profile"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="arrow-redo-outline" size={20} color="#FFFFFF" />
                </TouchableOpacity>
                {onSettingsPress ? (
                  <TouchableOpacity
                    style={styles.bannerTopIconBtn}
                    onPress={onSettingsPress}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Settings"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="settings-outline" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <View style={styles.profileHeaderActions}>
                <TouchableOpacity
                  style={styles.bannerTopIconBtn}
                  onPress={handleShareProfile}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Share profile"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="arrow-redo-outline" size={20} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.bannerTopIconBtn}
                  onPress={() => setProfileMenuVisible(true)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="More profile options"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[
            styles.collapsedHeader,
            {
              paddingTop: insets.top + Spacing.xs,
              opacity: collapsedTitleOpacity,
              backgroundColor: colors.surface,
              borderBottomColor: colors.borderLight,
              shadowColor: colors.black,
            },
          ]}
        >
          <View style={styles.collapsedHeaderTitleRow}>
            <Text style={[styles.collapsedHeaderTitle, { color: colors.text }]} numberOfLines={1}>
              {displayName}
            </Text>
            {effectiveProfileUser?.is_premium ? <PremiumBlueMark size={18} style={{ flexShrink: 0 }} /> : null}
          </View>
        </Animated.View>
      </View>
      <PremiumUpgradeModal
        visible={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        onContinue={async () => {
          setPremiumModalOpen(false);
          await subscribe();
        }}
        loading={subLoading}
      />
      {!isOwnProfile ? (
        <Modal
          visible={profileMenuVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={closeProfileMenu}
          onDismiss={runPendingMenuAction}
        >
          <View style={styles.profileMenuRoot}>
            <Pressable
              style={[styles.profileMenuBackdrop, { backgroundColor: colors.overlay }]}
              onPress={closeProfileMenu}
            />
            <View
              style={[
                styles.profileMenuSheet,
                {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderLight,
                  paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.sm,
                },
              ]}
            >
              <View style={[styles.profileMenuHandle, { backgroundColor: colors.border }]} />
              <TouchableOpacity
                style={styles.profileMenuRow}
                onPress={handleShareProfile}
                activeOpacity={0.65}
                accessibilityRole="button"
                accessibilityLabel="Share profile"
              >
                <Ionicons
                  name="share-outline"
                  size={22}
                  color={colors.primary}
                  style={styles.profileMenuRowIcon}
                />
                <Text style={[styles.profileMenuRowLabel, { color: colors.text }]}>Share profile</Text>
              </TouchableOpacity>
              <View style={[styles.profileMenuDivider, { backgroundColor: colors.borderLight }]} />
              <TouchableOpacity
                style={styles.profileMenuRow}
                onPress={handleCopyProfileLink}
                activeOpacity={0.65}
                accessibilityRole="button"
                accessibilityLabel="Copy profile link"
              >
                <Ionicons
                  name="link-outline"
                  size={22}
                  color={colors.primary}
                  style={styles.profileMenuRowIcon}
                />
                <Text style={[styles.profileMenuRowLabel, { color: colors.text }]}>Copy profile link</Text>
              </TouchableOpacity>
              <View style={[styles.profileMenuDivider, { backgroundColor: colors.borderLight }]} />
              <TouchableOpacity
                style={styles.profileMenuRow}
                onPress={handleReportProfile}
                activeOpacity={0.65}
                accessibilityRole="button"
                accessibilityLabel="Report profile"
              >
                <Ionicons
                  name="flag-outline"
                  size={22}
                  color={colors.error}
                  style={styles.profileMenuRowIcon}
                />
                <Text style={[styles.profileMenuRowLabel, { color: colors.error }]}>Report profile</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      ) : null}
      {profileImageViewerUri ? (
        <CachedImageViewer
          visible={profileImageViewerVisible}
          uri={profileImageViewerUri}
          onRequestClose={() => setProfileImageViewerVisible(false)}
          HeaderComponent={ProfileImageViewerHeader}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  listWrap: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  listOverflow: {
    overflow: 'visible',
  },
  flatListLayer: {
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  pinnedCoverBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 0,
    overflow: 'hidden',
  },
  pageBackgroundSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -800,
    zIndex: 1,
  },
  pinnedTopBarOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 4,
  },
  postGridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  profileHeaderWrap: {
    position: 'relative',
    overflow: 'visible',
  },
  profileHeroSpacer: {
    position: 'relative',
    width: '100%',
    backgroundColor: 'transparent',
  },
  coverTapZone: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  profileHeaderTopSpacer: {
    height: 44,
  },
  profileHeaderCoverImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  bannerBottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 152,
  },
  profileHeaderTopRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bannerTopIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 11, 36, 0.34)',
  },
  headerBackPlaceholder: {
    width: 38,
    height: 38,
  },
  profileHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.md + 2,
    marginTop: DEFAULT_COVER_EXTRA_GAP,
  },
  twoDotRefreshWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 18,
    zIndex: 4,
  },
  twoDotCircle: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginHorizontal: 3,
  },
  avatarContainer: {
    position: 'relative',
  },
  avatarCircleBox: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 7,
  },
  avatarCameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 6,
  },
  identityMeta: {
    flex: 1,
    minWidth: 0,
    paddingBottom: 6,
  },
  bannerTextShadow: {
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  bannerHandleShadow: {
    color: 'rgba(255,255,255,0.82)',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  profileActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    marginTop: Spacing.md + 2,
  },
  primaryPillBtn: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  primaryPillBtnText: {
    color: '#FFFFFF',
    fontSize: FontSize.md,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  secondarySquareBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapsedHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingBottom: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 3,
  },
  collapsedHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    maxWidth: '100%',
    paddingHorizontal: Spacing.sm,
  },
  collapsedHeaderTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    letterSpacing: -0.35,
    textAlign: 'center',
    flexShrink: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarFrame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
    marginBottom: 0,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
  },
  avatarInner: {
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
  },
  avatarImageFill: {
    width: '100%',
    height: '100%',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  displayName: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.35,
    flexShrink: 1,
  },
  bannerBioText: {
    fontSize: FontSize.sm + 1,
    lineHeight: 19,
    fontWeight: '500',
    marginTop: 4,
  },
  bannerTagsSoft: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    opacity: 0.9,
  },
  bannerTagsDark: {
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bannerTagsLight: {
    textShadowColor: 'rgba(255,255,255,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bioSection: {
    marginTop: Spacing.sm + 2,
  },
  bioBodyText: {
    fontSize: FontSize.sm + 1,
    lineHeight: 20,
    fontWeight: '400',
  },
  statsCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignSelf: 'stretch',
    width: '100%',
    marginTop: Spacing.sm + 2,
    rowGap: 4,
  },
  statCell: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    paddingVertical: 2,
  },
  statSeparator: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginHorizontal: Spacing.sm,
    opacity: 0.6,
  },
  statValue: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  statLabel: {
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  topAiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.md,
  },
  topAiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topAiName: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  topAiCount: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    width: '100%',
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
    borderBottomWidth: 2,
  },
  tabLabel: {
    fontSize: FontSize.xs,
    letterSpacing: 0.1,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,

    marginHorizontal: Spacing.lg,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  userAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  userAvatarImageFill: {
    width: '100%',
    height: '100%',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.xxxl * 1.5,
    paddingHorizontal: Spacing.xl,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  premiumSectionWrap: {
    alignSelf: 'stretch',
    width: '100%',
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  premiumUpsell: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  premiumUpsellInner: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  premiumUpsellTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs + 2,
  },
  premiumUpsellLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  premiumIconBadge: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  premiumUpsellBrand: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  premiumPriceTag: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  premiumPriceTagMo: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  premiumUpsellOneLiner: {
    fontSize: FontSize.xs,
    lineHeight: 16,
    marginBottom: Spacing.md,
  },
  premiumCta: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
  },
  premiumCtaText: {
    color: '#FFFFFF',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  premiumActiveCard: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  premiumActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.md,
  },
  premiumActiveBadge: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  premiumActiveTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  premiumActiveMeta: {
    fontSize: FontSize.xs,
    marginTop: 2,
    fontWeight: '500',
  },
  premiumOtherCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  premiumOtherInline: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  profileMenuRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  profileMenuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  profileMenuSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  profileMenuHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  profileMenuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md + 2,
  },
  profileMenuRowIcon: {
    marginRight: Spacing.md,
    width: 24,
    textAlign: 'center',
  },
  profileMenuRowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  profileMenuDivider: {
    height: StyleSheet.hairlineWidth,
  },
});
