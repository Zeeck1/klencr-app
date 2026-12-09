import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePostInsights } from '../hooks/usePostInsights';
import { fetchFeed } from '../lib/api';
import type { CollectorRow, ReactorRow } from '../lib/api';
import type { Comment, QuestionWithAnswers, ReactionCounts, AiAnswer } from '../types/database';
import type { RootStackParamList } from '../navigation/types';
import { REACTIONS, AI_MODEL_ORDER, MODEL_BRAND, type ReactionType } from '../types/models';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { VideoPosterImage } from '../components/VideoPosterImage';
import { AnswerCard } from '../components/AnswerCard';
import { ProfileMediaTypeTabs } from '../components/ProfileMediaTypeTabs';
import {
  filterSmartFeedPosts,
  getSmartFeedPostType,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { textExceedsLineLimit, textLikelyOverflows } from '../lib/textOverflow';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';

type InsightsTab = 'liked' | 'advices' | 'collections' | 'ai';
type Nav = NativeStackNavigationProp<RootStackParamList>;

function totalReactions(counts: ReactionCounts): number {
  return counts.funny + counts.smart + counts.god;
}

function reactionEmoji(type: ReactionType): string {
  return REACTIONS.find((r) => r.type === type)?.emoji ?? '';
}

function reactionLabel(type: ReactionType): string {
  return REACTIONS.find((r) => r.type === type)?.label ?? type;
}

function fullPostText(post: QuestionWithAnswers): string {
  const raw = normalizeTextContent(decodeHtmlEntities(post.question_text ?? ''));
  if (raw && raw !== '(Image analysis)' && raw !== '(Video analysis)') {
    return raw;
  }
  if (post.video_url) return 'Video post';
  if (post.image_url) return 'Photo post';
  return 'Post';
}

function postSnippet(post: QuestionWithAnswers, maxLen = 72): string {
  const raw = fullPostText(post);
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function formatShortTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  const wk = Math.floor(day / 7);
  if (wk < 5) return `${wk}w`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return `${mo}mo`;
  return `${Math.floor(day / 365)}y`;
}

function matchesSearch(name: string | null | undefined, query: string): boolean {
  if (!query) return true;
  return (name ?? '').toLowerCase().includes(query);
}

/* ─── Squircle User Avatar (matches Profile & Sidebar) ───────────────────── */
function UserAvatar({
  uri,
  name,
  width = 40,
  height = 42,
  bgColor,
}: {
  uri?: string | null;
  name?: string | null;
  width?: number;
  height?: number;
  bgColor: string;
}) {
  const radius = Math.round(width * 0.3);
  return (
    <View
      style={{
        width,
        height,
        borderRadius: radius,
        borderCurve: 'continuous',
        backgroundColor: bgColor,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text style={{ fontSize: Math.round(width * 0.4), color: '#fff', fontWeight: '700' }}>
          {(name ?? '?')[0]?.toUpperCase() ?? '?'}
        </Text>
      )}
    </View>
  );
}

/* ─── Main screen ─────────────────────────────────────────────────────────── */
export function InsightsScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'Insights'>>();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();

  const pickerCardWidth = useMemo(() => {
    const isTablet = screenWidth >= 768;
    return isTablet ? 176 : Math.min(152, Math.max(126, Math.round(screenWidth * 0.36)));
  }, [screenWidth]);

  const [userPosts, setUserPosts] = useState<QuestionWithAnswers[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [postTypeFilter, setPostTypeFilter] = useState<SmartFeedPostType>('text');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(
    route.params?.postId ?? null,
  );
  const [tab, setTab] = useState<InsightsTab>('liked');
  const [searchQuery, setSearchQuery] = useState('');
  const [reactionFilter, setReactionFilter] = useState<ReactionType | 'all'>('all');
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [summaryHasOverflow, setSummaryHasOverflow] = useState(false);

  useEffect(() => {
    setSummaryExpanded(false);
    setSummaryHasOverflow(false);
  }, [selectedPostId]);

  const postTypeCounts = useMemo<Record<SmartFeedPostType, number>>(() => {
    const counts: Record<SmartFeedPostType, number> = { text: 0, photo: 0, video: 0 };
    for (const p of userPosts) {
      counts[getSmartFeedPostType(p)] += 1;
    }
    return counts;
  }, [userPosts]);

  const filteredUserPosts = useMemo(
    () => filterSmartFeedPosts(userPosts, postTypeFilter),
    [userPosts, postTypeFilter],
  );

  const handleSelectPostType = useCallback(
    (nextType: SmartFeedPostType) => {
      if (nextType === postTypeFilter) return;
      setPostTypeFilter(nextType);
      setSearchQuery('');
      setReactionFilter('all');
      const nextPosts = filterSmartFeedPosts(userPosts, nextType);
      setSelectedPostId(nextPosts[0]?.id ?? null);
    },
    [postTypeFilter, userPosts],
  );

  const { post, reactors, comments, collectors, loading, refreshing, error, refresh } =
    usePostInsights(selectedPostId);

  const loadPosts = useCallback(async () => {
    if (!user?.id) {
      setUserPosts([]);
      setPostsLoading(false);
      return;
    }
    setPostsLoading(true);
    try {
      const rows = await fetchFeed(0, 40, user.id);
      setUserPosts(rows);
      const requested = route.params?.postId
        ? rows.find((r) => r.id === route.params?.postId)
        : undefined;
      if (requested) {
        setPostTypeFilter(getSmartFeedPostType(requested));
        setSelectedPostId(requested.id);
      } else if (rows.length > 0) {
        setSelectedPostId((prev) => {
          const existing = prev ? rows.find((r) => r.id === prev) : undefined;
          if (existing) {
            setPostTypeFilter(getSmartFeedPostType(existing));
            return existing.id;
          }
          const initialType: SmartFeedPostType = rows.some((r) => getSmartFeedPostType(r) === 'text')
            ? 'text'
            : getSmartFeedPostType(rows[0]);
          setPostTypeFilter(initialType);
          const firstInType = filterSmartFeedPosts(rows, initialType)[0] ?? rows[0];
          return firstInType?.id ?? null;
        });
      } else {
        setSelectedPostId(null);
      }
    } catch {
      setUserPosts([]);
    } finally {
      setPostsLoading(false);
    }
  }, [user?.id, route.params?.postId]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  useEffect(() => {
    if (!route.params?.postId) return;
    setSelectedPostId(route.params.postId);
    const matched = userPosts.find((p) => p.id === route.params?.postId);
    if (matched) {
      setPostTypeFilter(getSmartFeedPostType(matched));
    }
  }, [route.params?.postId, userPosts]);

  const searchLower = searchQuery.trim().toLowerCase();

  const filteredReactors = useMemo(
    () =>
      reactors.filter((row) => {
        if (reactionFilter !== 'all' && row.reaction_type !== reactionFilter) return false;
        return matchesSearch(row.display_name, searchLower);
      }),
    [reactors, reactionFilter, searchLower],
  );

  const filteredComments = useMemo(
    () =>
      comments.filter((row) => {
        const nameMatch = matchesSearch(row.user?.display_name, searchLower);
        const textMatch = (row.comment_text ?? '').toLowerCase().includes(searchLower);
        return nameMatch || textMatch;
      }),
    [comments, searchLower],
  );

  const filteredCollectors = useMemo(
    () => collectors.filter((row) => matchesSearch(row.display_name, searchLower)),
    [collectors, searchLower],
  );

  const sortedAiAnswers = useMemo(() => {
    if (!post?.ai_answers?.length) return [];
    return AI_MODEL_ORDER.map((model) =>
      post.ai_answers.find((a) => a.model_name === model),
    ).filter((a): a is AiAnswer => Boolean(a));
  }, [post?.ai_answers]);

  const filteredAiAnswers = useMemo(() => {
    if (!searchLower) return sortedAiAnswers;
    return sortedAiAnswers.filter((answer) => {
      const brand = MODEL_BRAND[answer.model_name].toLowerCase();
      const body = normalizeTextContent(decodeHtmlEntities(answer.answer_text)).toLowerCase();
      return brand.includes(searchLower) || body.includes(searchLower);
    });
  }, [sortedAiAnswers, searchLower]);

  const reactionTotal = post ? totalReactions(post.reaction_counts) : 0;
  const isOwner = Boolean(post && user?.id && post.user_id === user.id);

  const reactionAccent = useCallback(
    (type: ReactionType) => {
      if (type === 'funny') return colors.funny;
      if (type === 'smart') return colors.smart;
      return colors.god;
    },
    [colors],
  );

  const openUser = useCallback(
    (userId: string) => navigation.navigate('UserProfile', { userId }),
    [navigation],
  );

  /* ── Render list rows ───────────────────────────────────────────────── */
  const renderReactor = useCallback(
    ({ item }: { item: ReactorRow }) => {
      const accent = reactionAccent(item.reaction_type);
      const emoji = reactionEmoji(item.reaction_type);
      const label = reactionLabel(item.reaction_type);
      return (
        <TouchableOpacity
          style={[styles.listRow, { borderBottomColor: colors.borderLight }]}
          activeOpacity={0.72}
          onPress={() => openUser(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`${item.display_name ?? 'User'}, ${label}`}
        >
          <UserAvatar uri={item.avatar_url} name={item.display_name} bgColor={colors.primary} />
          <View style={styles.rowBody}>
            <View style={styles.rowTitleLine}>
              <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                {item.display_name ?? 'User'}
              </Text>
              {item.is_premium ? <PremiumBlueMark size={13} /> : null}
            </View>
            <Text style={[styles.rowMeta, { color: colors.textTertiary }]}>
              {formatDistanceToNow(new Date(item.reacted_at), { addSuffix: true })}
            </Text>
          </View>
          <View style={[styles.reactionPill, { backgroundColor: accent + (isDark ? '24' : '16') }]}>
            <Text style={styles.reactionPillEmoji}>{emoji}</Text>
            <Text style={[styles.reactionPillLabel, { color: accent }]}>{label}</Text>
          </View>
        </TouchableOpacity>
      );
    },
    [colors, isDark, openUser, reactionAccent],
  );

  const renderComment = useCallback(
    ({ item }: { item: Comment }) => (
      <TouchableOpacity
        style={[styles.adviceRow, { borderBottomColor: colors.borderLight }]}
        activeOpacity={item.user_id ? 0.72 : 1}
        onPress={() => item.user_id && openUser(item.user_id)}
        accessibilityRole={item.user_id ? 'button' : 'text'}
      >
        <View style={styles.adviceTop}>
          <UserAvatar
            uri={item.user?.avatar_url}
            name={item.user?.display_name}
            width={34}
            height={36}
            bgColor={colors.primary}
          />
          <View style={styles.rowBody}>
            <View style={styles.rowTitleLine}>
              <Text style={[styles.rowTitle, { color: colors.text, fontSize: FontSize.sm }]} numberOfLines={1}>
                {item.user?.display_name ?? 'User'}
              </Text>
              {item.user?.is_premium ? <PremiumBlueMark size={12} /> : null}
              {item.parent_id ? (
                <Text style={[styles.replyTag, { color: colors.primary }]}>Reply</Text>
              ) : null}
            </View>
            <Text style={[styles.rowMeta, { color: colors.textTertiary }]}>
              {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
            </Text>
          </View>
        </View>
        <Text style={[styles.adviceBody, { color: colors.textSecondary }]} numberOfLines={5}>
          {item.comment_text}
        </Text>
      </TouchableOpacity>
    ),
    [colors, openUser],
  );

  const renderCollector = useCallback(
    ({ item }: { item: CollectorRow }) => (
      <TouchableOpacity
        style={[styles.listRow, { borderBottomColor: colors.borderLight }]}
        activeOpacity={0.72}
        onPress={() => openUser(item.id)}
        accessibilityRole="button"
        accessibilityLabel={`${item.display_name ?? 'User'}, collected your post`}
      >
        <UserAvatar uri={item.avatar_url} name={item.display_name} bgColor={colors.primary} />
        <View style={styles.rowBody}>
          <View style={styles.rowTitleLine}>
            <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
              {item.display_name ?? 'User'}
            </Text>
            {item.is_premium ? <PremiumBlueMark size={13} /> : null}
          </View>
          <Text style={[styles.rowMeta, { color: colors.textTertiary }]}>
            Saved {formatDistanceToNow(new Date(item.collected_at), { addSuffix: true })}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
      </TouchableOpacity>
    ),
    [colors, openUser],
  );

  const renderAiAnswer = useCallback(
    ({ item }: { item: AiAnswer }) => (
      <View style={styles.aiAnswerWrap}>
        <AnswerCard answer={item} collapsed collapsedLines={5} />
      </View>
    ),
    [],
  );

  /* ── Data & tabs ────────────────────────────────────────────────────── */
  const listData = !selectedPostId
    ? []
    : tab === 'liked'
      ? filteredReactors
      : tab === 'advices'
        ? filteredComments
        : tab === 'collections'
          ? filteredCollectors
          : filteredAiAnswers;

  const emptyCopy =
    tab === 'liked'
      ? searchLower
        ? 'No matching reactions found.'
        : 'No reactions yet on this post.'
      : tab === 'advices'
        ? searchLower
          ? 'No matching advices found.'
          : 'No advices yet on this post.'
        : tab === 'collections'
          ? searchLower
            ? 'No matching collectors found.'
            : 'No one has saved this post yet.'
          : searchLower
            ? 'No matching AI responses found.'
            : 'No AI responses for this post yet.';

  const stats: { key: InsightsTab; label: string; value: number }[] = [
    { key: 'liked', label: 'Reactions', value: reactionTotal },
    { key: 'advices', label: 'Advices', value: comments.length },
    { key: 'collections', label: SocialLabels.collectionsTab, value: collectors.length },
    { key: 'ai', label: 'AI', value: sortedAiAnswers.length },
  ];

  const subtleSurface = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(15,23,42,0.04)';

  /* ── Post picker strip ──────────────────────────────────────────────── */
  const emptyFilterLabel =
    postTypeFilter === 'text'
      ? 'No text posts yet.'
      : postTypeFilter === 'photo'
        ? 'No photo posts yet.'
        : 'No video posts yet.';

  const postPicker =
    userPosts.length === 0 ? (
      <Text style={[styles.noPostsText, { color: colors.textTertiary }]}>
        Publish a post to see insights.
      </Text>
    ) : filteredUserPosts.length === 0 ? (
      <Text style={[styles.noPostsText, { color: colors.textTertiary }]}>
        {emptyFilterLabel}
      </Text>
    ) : (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pickerScroll}
      >
        {filteredUserPosts.map((p) => {
          const active = p.id === selectedPostId;
          const hasMedia = !!(p.video_url || p.image_url);
          return (
            <TouchableOpacity
              key={p.id}
              onPress={() => {
                setSelectedPostId(p.id);
                setSearchQuery('');
                setReactionFilter('all');
              }}
              activeOpacity={0.82}
              style={[
                styles.pickerCard,
                {
                  width: pickerCardWidth,
                  backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                  borderColor: active ? colors.primary : colors.borderLight,
                  borderWidth: active ? 2 : StyleSheet.hairlineWidth,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              {hasMedia ? (
                <View style={[styles.pickerMedia, { backgroundColor: isDark ? '#14141c' : colors.borderLight }]}>
                  {p.video_url ? (
                    <VideoPosterImage
                      videoUrl={p.video_url}
                      videoThumbnailUrl={p.video_thumbnail_url}
                      style={StyleSheet.absoluteFill}
                    />
                  ) : p.image_url ? (
                    <Image
                      source={{ uri: p.image_url }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      accessibilityIgnoresInvertColors
                    />
                  ) : null}
                  <View style={styles.pickerTimePill}>
                    <Text style={styles.pickerTimeText}>{formatShortTime(p.created_at)}</Text>
                  </View>
                </View>
              ) : (
                <View style={styles.pickerTextCard}>
                  <Text
                    style={[styles.pickerTextBody, { color: colors.text }]}
                    numberOfLines={3}
                  >
                    {postSnippet(p, 84)}
                  </Text>
                  <Text style={[styles.pickerTextMeta, { color: colors.textTertiary }]}>
                    {formatShortTime(p.created_at)}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );

  /* ── List header ────────────────────────────────────────────────────── */
  const listHeader = (
    <View style={styles.headerBlock}>
      {/* Horizontal post selector + Text / Photo / Video filter */}
      {userPosts.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionEyebrow, { color: colors.textTertiary }]}>Your posts</Text>
          <ProfileMediaTypeTabs
            active={postTypeFilter}
            counts={postTypeCounts}
            onSelect={handleSelectPostType}
            colors={colors}
            isDark={isDark}
            itemNoun="posts"
          />
          {postPicker}
        </View>
      ) : null}

      {/* Selected post summary + 4-column engagement strip */}
      {post ? (() => {
        const selectedFullText = fullPostText(post);
        const canExpandSummary =
          summaryExpanded || summaryHasOverflow || textLikelyOverflows(selectedFullText, 2);
        return (
          <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
            <View style={styles.summaryTopRow}>
              <View style={styles.summaryTitleWrap}>
                <TouchableOpacity
                  activeOpacity={canExpandSummary ? 0.75 : 1}
                  disabled={!canExpandSummary}
                  onPress={() => setSummaryExpanded((v) => !v)}
                >
                  <Text
                    style={[styles.summaryTitle, { color: colors.text }]}
                    numberOfLines={summaryExpanded ? undefined : 2}
                    onTextLayout={(e) => {
                      if (!summaryExpanded && textExceedsLineLimit(e, selectedFullText, 2)) {
                        setSummaryHasOverflow(true);
                      }
                    }}
                  >
                    {selectedFullText}
                  </Text>
                </TouchableOpacity>
                {canExpandSummary ? (
                  <TouchableOpacity
                    onPress={() => setSummaryExpanded((v) => !v)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 12 }}
                    style={styles.viewMoreBtn}
                    accessibilityRole="button"
                    accessibilityLabel={summaryExpanded ? 'View less' : 'View more'}
                  >
                    <Text style={[styles.viewMoreText, { color: colors.primary }]}>
                      {summaryExpanded ? 'View less' : 'View more'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={[styles.summaryTime, { color: colors.textTertiary }]}>
                {formatShortTime(post.created_at)}
              </Text>
            </View>

            <View style={styles.statsRow}>
              {stats.map((s, idx) => {
                const active = tab === s.key;
                return (
                  <React.Fragment key={s.key}>
                    {idx > 0 ? (
                      <View
                        style={[
                          styles.statDivider,
                          { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight },
                        ]}
                      />
                    ) : null}
                    <TouchableOpacity
                      style={styles.statCell}
                      onPress={() => setTab(s.key)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`${s.value} ${s.label}`}
                    >
                      <Text
                        style={[
                          styles.statValue,
                          { color: active ? colors.primary : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {formatCompactCount(s.value)}
                      </Text>
                      <Text
                        style={[
                          styles.statLabel,
                          { color: active ? colors.text : colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {s.label}
                      </Text>
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        );
      })() : null}

      {/* Clean borderless underline tab bar */}
      {selectedPostId ? (
        <>
          <View style={[styles.tabBar, { borderBottomColor: colors.borderLight }]}>
            {stats.map((t) => {
              const active = tab === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  onPress={() => setTab(t.key)}
                  activeOpacity={0.75}
                  style={styles.tabItem}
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
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {t.label}
                  </Text>
                  <View
                    style={[
                      styles.tabIndicator,
                      { backgroundColor: active ? colors.primary : 'transparent' },
                    ]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Reaction filter pills (only on Reactions tab when reactions exist) */}
          {tab === 'liked' && reactionTotal > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              {(['all', ...REACTIONS.map((r) => r.type)] as ('all' | ReactionType)[]).map((key) => {
                const active = reactionFilter === key;
                const r = REACTIONS.find((x) => x.type === key);
                const accent = key === 'all' ? colors.primary : reactionAccent(key);
                const count = key === 'all' ? reactionTotal : post?.reaction_counts[key] ?? 0;
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => setReactionFilter(key)}
                    activeOpacity={0.78}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active ? accent + (isDark ? '26' : '18') : subtleSurface,
                      },
                    ]}
                  >
                    {r ? <Text style={styles.filterEmoji}>{r.emoji}</Text> : null}
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: active ? accent : colors.textSecondary },
                        active && styles.filterPillTextActive,
                      ]}
                    >
                      {r ? `${r.label} ${count}` : `All ${count}`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Soft borderless search bar */}
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: subtleSurface,
                paddingHorizontal: screenWidth < 375 ? Spacing.sm + 2 : Spacing.md,
              },
            ]}
          >
            <Ionicons name="search-outline" size={16} color={colors.textTertiary} style={styles.searchIcon} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={
                tab === 'liked'
                  ? 'Search people…'
                  : tab === 'advices'
                    ? 'Search advices or people…'
                    : tab === 'collections'
                      ? 'Search collectors…'
                      : 'Search AI models or answers…'
              }
              placeholderTextColor={colors.textTertiary}
              style={[
                styles.searchInput,
                {
                  color: colors.text,
                  fontSize: screenWidth < 375 ? 13 : FontSize.sm,
                },
              ]}
              multiline={false}
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              returnKeyType="search"
              accessibilityLabel="Search insights"
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.searchClearBtn}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Text style={[styles.searchClearText, { color: colors.textTertiary }]}>×</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );

  /* ── Empty state ────────────────────────────────────────────────────── */
  const emptyComponent = !loading && selectedPostId ? (
    <View style={styles.emptyWrap}>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>Nothing here yet</Text>
      <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{emptyCopy}</Text>
    </View>
  ) : undefined;

  /* ── Root render ────────────────────────────────────────────────────── */
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {(loading && !post) || postsLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textTertiary }]}>Loading insights…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={[styles.errorTitle, { color: colors.text }]}>Couldn't load insights</Text>
          <Text style={[styles.errorBody, { color: colors.textSecondary }]}>{error}</Text>
          <TouchableOpacity
            onPress={() => void refresh()}
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: colors.white, fontWeight: '700', fontSize: FontSize.sm }}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : post && !isOwner ? (
        <View style={styles.centered}>
          <Text style={[styles.errorTitle, { color: colors.text }]}>Not your post</Text>
          <Text style={[styles.errorBody, { color: colors.textSecondary }]}>
            Insights are only available for posts you've published.
          </Text>
        </View>
      ) : (
        <FlatList
          data={listData as (ReactorRow | Comment | CollectorRow | AiAnswer)[]}
          keyExtractor={(item, index) => {
            if ('reaction_type' in item) return `r-${item.id}-${item.reacted_at}`;
            if ('comment_text' in item) return `c-${item.id}`;
            if ('collected_at' in item) return `s-${item.id}-${index}`;
            return `a-${item.id}`;
          }}
          renderItem={({ item }) => {
            if ('reaction_type' in item) return renderReactor({ item: item as ReactorRow });
            if ('comment_text' in item) return renderComment({ item: item as Comment });
            if ('collected_at' in item) return renderCollector({ item: item as CollectorRow });
            return renderAiAnswer({ item: item as AiAnswer });
          }}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={emptyComponent}
          contentContainerStyle={{
            paddingHorizontal: Spacing.lg,
            paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.xl,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={colors.primary}
            />
          }
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews
        />
      )}
    </View>
  );
}

/* ── Styles ──────────────────────────────────────────────────────────────── */
const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    gap: Spacing.sm,
  },
  loadingText: { fontSize: FontSize.sm, marginTop: 4 },
  errorTitle: { fontSize: FontSize.lg, fontWeight: '700' },
  errorBody: { fontSize: FontSize.sm, textAlign: 'center', lineHeight: 20 },
  retryBtn: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.full,
    marginTop: Spacing.sm,
  },

  headerBlock: {
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.md,
  },
  sectionBlock: {
    gap: Spacing.xs + 2,
  },
  sectionEyebrow: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  noPostsText: {
    fontSize: FontSize.sm,
    paddingVertical: Spacing.sm,
  },

  /* Compact post picker */
  pickerScroll: {
    gap: Spacing.sm,
    paddingVertical: 2,
  },
  pickerCard: {
    height: 92,
    borderRadius: BorderRadius.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  pickerMedia: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  pickerTimePill: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  pickerTimeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  pickerTextCard: {
    flex: 1,
    padding: Spacing.sm + 1,
    justifyContent: 'space-between',
  },
  pickerTextBody: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  pickerTextMeta: {
    fontSize: 10,
    fontWeight: '600',
  },

  /* Selected post summary + stats strip */
  summaryCard: {
    borderRadius: BorderRadius.xl,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md + 2,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm + 2,
    gap: Spacing.md,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  summaryTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  summaryTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  viewMoreBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  viewMoreText: {
    fontSize: 12,
    fontWeight: '700',
  },
  summaryTime: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 28,
    alignSelf: 'center',
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },

  /* Borderless underline tabs */
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.xs,
    paddingHorizontal: 4,
    minWidth: 0,
  },
  tabLabel: {
    fontSize: 13,
    paddingBottom: Spacing.sm,
    textAlign: 'center',
  },
  tabIndicator: {
    width: '60%',
    height: 2,
    borderRadius: 2,
  },

  /* Filter pills */
  filterRow: {
    gap: Spacing.xs + 2,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
  },
  filterEmoji: {
    fontSize: 13,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  filterPillTextActive: {
    fontWeight: '700',
  },

  /* Soft borderless search bar */
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: BorderRadius.full,
    minHeight: 42,
    paddingVertical: Platform.OS === 'ios' ? 9 : 7,
  },
  searchIcon: {
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    paddingHorizontal: 0,
    lineHeight: 20,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  searchClearBtn: {
    flexShrink: 0,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchClearText: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
  },

  /* Clean list items */
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rowTitle: {
    fontSize: FontSize.md,
    fontWeight: '600',
    flexShrink: 1,
  },
  rowMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  reactionPillEmoji: {
    fontSize: 13,
  },
  reactionPillLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  adviceRow: {
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.xs + 2,
  },
  adviceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
  },
  replyTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  adviceBody: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginLeft: 44,
  },
  aiAnswerWrap: {
    marginBottom: Spacing.sm,
  },

  /* Empty state */
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.xxl * 1.5,
    paddingHorizontal: Spacing.xl,
    gap: 6,
  },
  emptyTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  emptyBody: {
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
});
