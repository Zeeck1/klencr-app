import React, { useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StyleSheet,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import { fetchLeaderboardPosts } from '../lib/api';
import { formatCountdownSegment } from '../lib/leaderboardPeriod';
import { useLeaderboardCountdown } from '../hooks/useLeaderboardCountdown';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';
import { QuestionBodyWithHashtags } from '../components/QuestionBodyWithHashtags';
import { PodiumGodRays } from '../components/PodiumGodRays';
import type { QuestionWithAnswers, ReactionCounts } from '../types/database';
import { openPostInApp } from '../lib/openPostInApp';
import type { RootStackParamList } from '../navigation/types';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

const LEADERBOARD_LIMIT = 3;

function totalReactions(c: ReactionCounts): number {
  return c.funny + c.smart + c.god;
}

const RANK_STYLES = {
  1: {
    pedestalFlex: 1.08,
    avatarSize: 56,
    /** Tallest center pedestal */
    pedestalMinH: 204,
    ring: '#EAB308',
    trophyTileBg: '#DDB22A',
    trophyIconColor: '#6B5200',
    trophySize: 26,
  },
  2: {
    pedestalFlex: 0.98,
    avatarSize: 50,
    pedestalMinH: 160,
    ring: '#B0BAC8',
    trophyTileBg: '#A8B2C0',
    trophyIconColor: '#3D4A5C',
    trophySize: 22,
  },
  3: {
    pedestalFlex: 0.9,
    avatarSize: 46,
    /** Shortest step */
    pedestalMinH: 112,
    ring: '#9E5A2A',
    trophyTileBg: '#9A6840',
    trophyIconColor: '#2C1810',
    trophySize: 20,
  },
} as const;

/** Sparse star pattern for podium night sky (percent x, percent y, optional size). */
const STAR_SEED: readonly [number, number, number?][] = [
  [4, 3], [18, 8], [92, 5], [76, 12], [35, 15], [55, 4], [12, 18], [48, 7], [65, 20], [28, 22],
  [82, 16], [8, 25], [70, 30], [15, 35], [58, 33], [88, 38], [25, 40], [95, 42], [38, 45], [72, 48],
  [5, 50], [52, 52], [22, 55], [85, 58], [40, 60], [68, 62], [10, 65], [78, 68], [32, 70], [60, 72],
  [90, 75], [18, 78], [50, 80], [5, 12], [95, 22], [30, 10], [75, 45], [20, 58], [85, 8], [44, 52],
];

function PodiumStarfield({ dotColor, subdued }: { dotColor: string; subdued?: boolean }) {
  const mult = subdued ? 0.45 : 1;
  return (
    <View style={[StyleSheet.absoluteFill, styles.starfieldClip]} pointerEvents="none">
      {STAR_SEED.map(([lx, ty, sz], i) => (
        <View
          key={i}
          style={[
            styles.starDot,
            {
              left: `${lx}%`,
              top: `${ty}%`,
              width: sz ?? 2,
              height: sz ?? 2,
              backgroundColor: dotColor,
              opacity: mult * (0.14 + (i % 6) * 0.055),
            },
          ]}
        />
      ))}
    </View>
  );
}

type RankNum = 1 | 2 | 3;

function PodiumBlock({
  post,
  rank,
  onOpen,
  colors,
  isDark,
}: {
  post: QuestionWithAnswers;
  rank: RankNum;
  onOpen: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
}) {
  const cfg = RANK_STYLES[rank];
  const total = totalReactions(post.reaction_counts);
  const author = post.user?.display_name ?? 'Someone';
  const initial = author.trim().charAt(0).toUpperCase() || '?';
  const av = cfg.avatarSize;
  const corner = 14;
  const pad = 3;

  const pedestalBorder = colors.border;
  const pedestalOuterBg = colors.surfaceElevated;
  const pedestalBevelBg = isDark ? colors.border : colors.borderLight;
  const pedestalInnerBg = colors.surface;

  const avatarAndName = (
    <>
      {rank === 1 ? (
        <View style={styles.podiumFirstBadgesColumn}>
          <View
            style={[
              styles.podiumFirstCrown,
              {
                backgroundColor: colors.primary,
                borderColor: colors.surface,
                ...Platform.select({
                  ios: {
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.55,
                    shadowRadius: 10,
                  },
                  default: { elevation: 8 },
                }),
              },
            ]}
          >
            <MaterialCommunityIcons name="crown" size={19} color={colors.white} />
          </View>
        </View>
      ) : null}
      <View
        style={[
          styles.podiumAvatarFrame,
          rank === 1 && styles.podiumFirstAvatarFrame,
          {
            width: av + pad * 2,
            height: av + pad * 2,
            borderRadius: corner + pad,
            borderColor: `${cfg.ring}BB`,
            backgroundColor: colors.inputBackground,
            borderWidth: 2,
          },
        ]}
      >
        {post.user?.avatar_url ? (
          <Image
            source={{ uri: post.user.avatar_url }}
            style={{ width: av, height: av, borderRadius: corner }}
            contentFit="cover"
            cachePolicy="memory-disk"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View
            style={[
              styles.podiumAvatarFallback,
              {
                width: av,
                height: av,
                borderRadius: corner,
                backgroundColor: isDark ? `${colors.primary}40` : colors.primaryLight,
              },
            ]}
          >
            <Text
              style={[
                styles.podiumAvatarFallbackText,
                {
                  fontSize: av * 0.38,
                  color: isDark ? colors.white : colors.primary,
                },
              ]}
            >
              {initial}
            </Text>
          </View>
        )}
      </View>

      <Text
        style={[
          styles.podiumAuthorName,
          { color: colors.text },
          rank === 1 && { fontWeight: '800', color: colors.primary },
        ]}
        numberOfLines={1}
      >
        {author}
      </Text>
    </>
  );

  return (
    <TouchableOpacity
      style={[styles.podiumGameColumn, { flex: cfg.pedestalFlex }]}
      onPress={onOpen}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`Rank ${rank}, ${author}, open post`}
    >
      {rank === 1 ? (
        <View style={styles.podiumFirstPlaceUpper}>
          <View style={styles.podiumGodRaysSlot}>
            <PodiumGodRays primaryColor={colors.primary} isDark={isDark} style={styles.podiumGodRaysFill} />
          </View>
          <View style={styles.podiumFirstPlaceForeground}>{avatarAndName}</View>
        </View>
      ) : (
        avatarAndName
      )}

      <View
        style={[
          styles.podiumBlockOuter,
          {
            minHeight: cfg.pedestalMinH,
            borderColor: pedestalBorder,
            backgroundColor: pedestalOuterBg,
            ...Platform.select({
              ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: isDark ? 0.35 : 0.1,
                shadowRadius: 8,
              },
              default: { elevation: isDark ? 6 : 2 },
            }),
          },
        ]}
      >
        <View
          style={[
            styles.podiumBlockTopBevel,
            {
              backgroundColor: pedestalBevelBg,
              borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.border,
            },
          ]}
        />
        <View style={[styles.podiumBlockInner, { backgroundColor: pedestalInnerBg }]}>
          <View style={styles.podiumBlockInnerUpper}>
            <View
              style={[
                styles.podiumTrophyTile,
                rank === 1
                  ? { backgroundColor: isDark ? `${colors.primary}35` : `${colors.primary}22` }
                  : { backgroundColor: cfg.trophyTileBg },
              ]}
            >
              <Ionicons name="trophy" size={cfg.trophySize} color={rank === 1 ? colors.primary : cfg.trophyIconColor} />
            </View>
            <Text style={[styles.podiumHint, { color: colors.textTertiary }]}>#{rank}</Text>
          </View>
          <View style={styles.podiumBlockInnerStatBlock}>
            <View style={styles.podiumStatRow}>
              <Ionicons name="flame" size={rank === 1 ? 20 : 17} color={colors.primary} />
              <Text style={[styles.podiumBigNumber, { color: colors.text }, rank === 1 ? styles.podiumBigNumberFirst : null]}>
                {total}
              </Text>
            </View>
            <Text style={[styles.podiumStatLabel, { color: colors.textTertiary }]}>Reactions</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function summaryQuestionText(post: QuestionWithAnswers): string {
  const raw = post.question_text?.trim() ?? '';
  if (post.image_url && (raw === '(Image analysis)' || raw === '')) {
    return 'Photo post';
  }
  return normalizeTextContent(decodeHtmlEntities(raw || ' ')) || ' ';
}

function LeaderboardTimerCard({
  countdown,
  colors,
}: {
  countdown: ReturnType<typeof useLeaderboardCountdown>;
  colors: ReturnType<typeof useTheme>['colors'];
}) {
  const segments = [
    { v: formatCountdownSegment(countdown.days), u: 'd' },
    { v: formatCountdownSegment(countdown.hours), u: 'h' },
    { v: formatCountdownSegment(countdown.minutes), u: 'm' },
    { v: formatCountdownSegment(countdown.seconds), u: 's' },
  ] as const;

  return (
    <View
      style={[
        styles.podiumTimerCard,
        {
          borderColor: colors.borderLight,
          backgroundColor: colors.inputBackground,
        },
      ]}
    >
      <View style={styles.podiumTimerEndsInWrap}>
        <Ionicons name="time-outline" size={20} color={colors.primary} />
        <Text style={[styles.podiumTimerEndsLabel, { color: colors.textSecondary }]}>Resets in</Text>
      </View>
      <View style={styles.podiumTimerSegments}>
        {segments.map((cell, i) => (
          <View
            key={i}
            style={[
              styles.podiumTimerSeg,
              {
                borderColor: colors.borderLight,
                backgroundColor: colors.surface,
              },
            ]}
          >
            <Text style={[styles.podiumTimerSegVal, { color: colors.text }]}>{cell.v}</Text>
            <Text style={[styles.podiumTimerSegLbl, { color: colors.textTertiary }]}>{cell.u}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function PostSummaryCard({
  post,
  rank,
  onOpen,
  colors,
  isDark,
}: {
  post: QuestionWithAnswers;
  rank: RankNum;
  onOpen: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
}) {
  const total = totalReactions(post.reaction_counts);
  const cfg = RANK_STYLES[rank];
  const line = summaryQuestionText(post);
  const hasImage = Boolean(post.image_url);
  const authorName = post.user?.display_name ?? 'Someone';
  const authorInitial = authorName.trim().charAt(0).toUpperCase() || '?';

  return (
    <TouchableOpacity
      style={[
        styles.summaryCard,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
          ...Platform.select({
            ios: {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: isDark ? 0.35 : 0.08,
              shadowRadius: 16,
            },
            default: { elevation: 3 },
          }),
        },
      ]}
      onPress={onOpen}
      activeOpacity={0.9}
    >
      <View style={[styles.summaryRankChip, { backgroundColor: `${cfg.ring}22`, borderColor: `${cfg.ring}55` }]}>
        <Text style={[styles.summaryRankText, { color: cfg.ring }]}>#{rank}</Text>
      </View>

      <View style={styles.summaryBodyRow}>
        {hasImage ? (
          <View style={[styles.summaryThumbWrap, { backgroundColor: colors.borderLight }]}>
            <Image
              source={{ uri: post.image_url! }}
              style={styles.summaryThumb}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={post.id}
              accessibilityIgnoresInvertColors
            />
            <View style={[styles.summaryThumbBadge, { backgroundColor: colors.warning }]}>
              <Ionicons name="image-outline" size={11} color={colors.white} />
            </View>
          </View>
        ) : null}
        <View style={styles.summaryTextCol}>
          <QuestionBodyWithHashtags
            text={line}
            style={[styles.summaryQuestion, { color: colors.text }]}
            numberOfLines={hasImage ? 5 : 3}
          />
        </View>
      </View>

      <View style={styles.summaryFooter}>
        <View style={styles.summaryAuthorRow}>
          <View style={[styles.summaryAvatar, { backgroundColor: colors.primary, borderColor: colors.surfaceElevated }]}>
            {post.user?.avatar_url ? (
              <Image
                source={{ uri: post.user.avatar_url }}
                style={styles.summaryAvatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                accessibilityIgnoresInvertColors
              />
            ) : (
              <Text style={[styles.summaryAvatarInitial, { color: colors.white }]}>{authorInitial}</Text>
            )}
          </View>
          <Text style={[styles.summaryAuthorName, { color: colors.textSecondary }]} numberOfLines={1}>
            {authorName}
          </Text>
        </View>
        <View style={styles.summaryReactPill}>
          <Ionicons name="heart-outline" size={15} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: FontSize.sm }}>{total}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function LeaderboardScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Leaderboard'>>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState<QuestionWithAnswers[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await fetchLeaderboardPosts(LEADERBOARD_LIMIT);
      setPosts(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load leaderboard');
      setPosts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const onPeriodEnd = useCallback(() => {
    void load(true);
  }, [load]);

  const countdown = useLeaderboardCountdown(onPeriodEnd);

  useEffect(() => {
    void load(false);
  }, [load]);

  const onOpenPost = useCallback(
    (post: QuestionWithAnswers) => {
      openPostInApp(navigation, post);
    },
    [navigation],
  );

  /** Visual podium order: 2nd — 1st — 3rd */
  const podiumPosts: { post: QuestionWithAnswers; rank: RankNum }[] = [];
  if (posts.length >= 2) {
    podiumPosts.push({ post: posts[1], rank: 2 });
    podiumPosts.push({ post: posts[0], rank: 1 });
    if (posts[2]) podiumPosts.push({ post: posts[2], rank: 3 });
  } else if (posts.length === 1) {
    podiumPosts.push({ post: posts[0], rank: 1 });
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View
          style={[
            styles.decorBlobTop,
            {
              backgroundColor: isDark ? 'rgba(108, 92, 231, 0.2)' : 'rgba(108, 92, 231, 0.14)',
              top: insets.top - 48,
            },
          ]}
        />
        <View
          style={[
            styles.decorBlobBottom,
            {
              backgroundColor: isDark ? 'rgba(0, 206, 201, 0.12)' : 'rgba(0, 206, 201, 0.09)',
              top: insets.top + 200,
            },
          ]}
        />
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + Spacing.xl },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} />
        }
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
              ...Platform.select({
                ios: {
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 10 },
                  shadowOpacity: isDark ? 0.35 : 0.06,
                  shadowRadius: 22,
                },
                default: { elevation: 3 },
              }),
            },
          ]}
        >
          <View style={[styles.heroAccentStripe, { backgroundColor: colors.primary }]} />
          <View
            style={[
              styles.heroHighlightWash,
              {
                backgroundColor: colors.primary,
                opacity: isDark ? 0.16 : 0.09,
              },
            ]}
          />
          <View style={[styles.heroInner, { backgroundColor: colors.surface }]}>
            <View style={[styles.heroIconBadge, { backgroundColor: `${colors.primary}24` }]}>
              <Ionicons name="trophy" size={28} color={colors.primary} />
            </View>
            <View style={styles.heroTextBlock}>
              <Text style={[styles.heroTitleNew, { color: colors.text }]}>Leaderboard</Text>
              <Text style={[styles.heroSubtitleNew, { color: colors.textSecondary }]}>
                Top public posts by reactions this month. Rankings reset on the 1st of each month.
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.heroCountdownWrap}>
          <LeaderboardTimerCard countdown={countdown} colors={colors} />
        </View>

        {loading && !refreshing ? (
          <View style={[styles.stateCard, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.stateHint, { color: colors.textSecondary }]}>Loading rankings…</Text>
          </View>
        ) : error ? (
          <View style={[styles.stateCard, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
            <Ionicons name="cloud-offline-outline" size={44} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>Something went wrong</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>{error}</Text>
            <TouchableOpacity style={[styles.retryBtn, { backgroundColor: colors.primary }]} onPress={() => void load()}>
              <Text style={styles.retryBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : posts.length === 0 ? (
          <View style={[styles.stateCard, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
            <Ionicons name="trophy-outline" size={48} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No podium yet</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              When people react to public posts this month, the hottest ones will appear here.
            </Text>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.podiumArena,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.borderLight,
                  ...Platform.select({
                    ios: {
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 12 },
                      shadowOpacity: isDark ? 0.35 : 0.08,
                      shadowRadius: 24,
                    },
                    default: { elevation: isDark ? 8 : 3 },
                  }),
                },
              ]}
            >
              <PodiumStarfield dotColor={colors.primary} subdued={!isDark} />
              <View
                style={[
                  styles.podiumArenaGlow,
                  {
                    backgroundColor: colors.primary,
                    opacity: isDark ? 0.12 : 0.07,
                  },
                ]}
              />
              <View style={styles.podiumCongratsBlock}>
                <Text style={[styles.podiumCongratsTitle, { color: colors.text }]}>Congrats!</Text>
                <Text style={[styles.podiumCongratsSub, { color: colors.textSecondary }]}>
                  Monthly champions — resets when the timer hits zero.
                </Text>
              </View>
              <View style={styles.podiumRow}>
                {podiumPosts.map(({ post, rank }) => (
                  <PodiumBlock
                    key={post.id}
                    post={post}
                    rank={rank}
                    onOpen={() => onOpenPost(post)}
                    colors={colors}
                    isDark={isDark}
                  />
                ))}
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>TOP POSTS</Text>
            {posts.map((post, index) => (
              <PostSummaryCard
                key={post.id}
                post={post}
                rank={(index + 1) as RankNum}
                onOpen={() => onOpenPost(post)}
                colors={colors}
                isDark={isDark}
              />
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  decorBlobTop: {
    position: 'absolute',
    alignSelf: 'center',
    width: 440,
    height: 440,
    borderRadius: 220,
    opacity: 1,
  },
  decorBlobBottom: {
    position: 'absolute',
    right: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    opacity: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
  },
  heroCard: {
    borderRadius: BorderRadius.xl + 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
  },
  heroAccentStripe: {
    height: 5,
    width: '100%',
  },
  heroHighlightWash: {
    width: '100%',
    height: 40,
  },
  heroInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
  },
  heroIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTextBlock: {
    flex: 1,
    minWidth: 0,
  },
  heroTitleNew: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  heroSubtitleNew: {
    marginTop: 6,
    fontSize: FontSize.sm,
    lineHeight: 21,
    fontWeight: '500',
  },
  heroCountdownWrap: {
    marginBottom: Spacing.lg,
  },
  stateCard: {
    marginTop: Spacing.md,
    padding: Spacing.xl,
    paddingVertical: Spacing.xxl,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 168,
  },
  stateHint: {
    marginTop: Spacing.md,
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  podiumArena: {
    marginHorizontal: -Spacing.lg,
    borderRadius: BorderRadius.xl + 8,
    overflow: 'hidden',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  podiumArenaGlow: {
    position: 'absolute',
    top: -56,
    left: '8%',
    right: '8%',
    height: 140,
    borderRadius: 70,
  },
  podiumCongratsBlock: {
    alignItems: 'center',
    marginBottom: Spacing.md + Spacing.md,
    paddingHorizontal: Spacing.sm,
    zIndex: 1,
  },
  podiumCongratsTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: Spacing.xs,
    textAlign: 'center',
  },
  podiumCongratsSub: {
    fontSize: FontSize.sm,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: Spacing.sm,
  },
  podiumTimerCard: {
    alignSelf: 'center',
    alignItems: 'center',
    maxWidth: 320,
    width: '100%',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  podiumTimerEndsInWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  podiumTimerEndsLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  podiumTimerSegments: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: Spacing.sm,
    width: '100%',
  },
  podiumTimerSeg: {
    flex: 1,
    minWidth: 0,
    maxWidth: 64,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  podiumTimerSegVal: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  podiumTimerSegLbl: {
    marginTop: 2,
    fontSize: FontSize.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  starfieldClip: {
    overflow: 'hidden',
  },
  starDot: {
    position: 'absolute',
    borderRadius: 2,
  },
  podiumRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 7,
    minHeight: 320,
    paddingHorizontal: 2,
    marginTop: Spacing.lg,
    zIndex: 1,
  },
  podiumGameColumn: {
    alignItems: 'center',
    minWidth: 0,
  },
  podiumFirstPlaceUpper: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    paddingTop: 0,
    marginBottom: 2,
    marginTop: -Spacing.sm,
  },
  podiumGodRaysSlot: {
    position: 'absolute',
    top: -28,
    left: '-55%',
    width: '210%',
    height: 110,
    zIndex: 0,
    alignItems: 'stretch',
  },
  podiumGodRaysFill: {
    flex: 1,
    width: '100%',
  },
  podiumFirstPlaceForeground: {
    zIndex: 1,
    alignItems: 'center',
    width: '100%',
  },
  podiumFirstBadgesColumn: {
    alignItems: 'center',
    width: '100%',
    marginBottom: 4,
  },
  podiumFirstCrown: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    marginBottom: -14,
    zIndex: 2,
  },
  podiumFirstAvatarFrame: {
    marginTop: -4,
  },
  podiumAvatarFrame: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  podiumAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumAvatarFallbackText: {
    fontWeight: '700',
  },
  podiumAuthorName: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    maxWidth: 108,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  podiumBlockOuter: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
  },
  podiumBlockTopBevel: {
    height: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  podiumBlockInner: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 14,
    alignItems: 'center',
  },
  podiumTrophyTile: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
      },
      default: { elevation: 3 },
    }),
  },
  podiumBlockInnerUpper: {
    alignItems: 'center',
    width: '100%',
  },
  podiumBlockInnerStatBlock: {
    marginTop: 'auto',
    alignItems: 'center',
    width: '100%',
    paddingBottom: 2,
  },
  podiumHint: {
    fontSize: FontSize.md,
    fontWeight: '700',
    marginBottom: Spacing.xs,
    textAlign: 'center',
  },
  podiumStatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  podiumBigNumber: {
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  podiumBigNumberFirst: {
    fontSize: 24,
  },
  podiumStatLabel: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  emptyTitle: {
    marginTop: Spacing.md,
    fontSize: FontSize.lg,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    marginTop: Spacing.sm,
    textAlign: 'center',
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  retryBtn: {
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
  retryBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: FontSize.md,
  },
  sectionLabel: {
    marginTop: Spacing.xl,
    marginBottom: Spacing.sm,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  summaryCard: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  summaryRankChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.sm,
  },
  summaryRankText: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  summaryBodyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  summaryThumbWrap: {
    width: 100,
    height: 100,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  summaryThumb: {
    width: '100%',
    height: '100%',
  },
  summaryThumbBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTextCol: {
    flex: 1,
    minWidth: 0,
  },
  summaryQuestion: {
    fontSize: FontSize.md,
    lineHeight: 22,
    fontWeight: '500',
  },
  summaryFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.md,
    gap: Spacing.sm,
  },
  summaryAuthorRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: Spacing.sm,
  },
  summaryAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryAvatarImage: {
    width: '100%',
    height: '100%',
  },
  summaryAvatarInitial: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  summaryAuthorName: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '600',
    minWidth: 0,
  },
  summaryReactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
  },
});
