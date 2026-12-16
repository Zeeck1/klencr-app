import React, { useState, useEffect, useCallback, useMemo, useLayoutEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Keyboard,
  Platform,
} from 'react-native';
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import type { RootStackParamList } from '../navigation/types';
import type { QuestionWithAnswers } from '../types/database';
import type { SearchUserRow } from '../lib/api';
import { searchUsers, searchPosts } from '../lib/api';
import { openPostInApp } from '../lib/openPostInApp';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { VideoPosterImage } from '../components/VideoPosterImage';
import { QuestionBodyWithHashtags } from '../components/QuestionBodyWithHashtags';
import { decodeHtmlEntities, normalizeTextContent } from '../lib/decodeHtmlEntities';

type SearchTab = 'users' | 'posts';

type Row = { type: 'user'; user: SearchUserRow } | { type: 'post'; post: QuestionWithAnswers };

const DEBOUNCE_MS = 320;
const MIN_QUERY_LEN = 2;

export function SearchScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Search'>>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tab, setTab] = useState<SearchTab>('posts');
  const [users, setUsers] = useState<SearchUserRow[]>([]);
  const [posts, setPosts] = useState<QuestionWithAnswers[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const hasAutoFocusedRef = useRef(false);
  const fromProfileNav = route.params?.fromProfileNav === true;

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Main', { screen: 'SmartFeed' });
  }, [navigation]);

  useLayoutEffect(() => {
    if (!fromProfileNav) {
      navigation.setOptions({
        headerBackVisible: true,
        headerLeft: undefined,
      });
      return;
    }

    navigation.setOptions({
      headerBackVisible: false,
      headerLeft: () => (
        <TouchableOpacity
          onPress={handleBack}
          style={styles.headerBackBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, fromProfileNav, handleBack, colors.primary]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  useFocusEffect(
    useCallback(() => {
      const iq = route.params?.initialQuery?.trim();
      const it = route.params?.initialTab;
      if (iq) {
        setQuery(iq);
        setDebounced(iq);
      }
      if (it === 'users' || it === 'posts') {
        setTab(it);
      }
      if (!iq && !hasAutoFocusedRef.current) {
        hasAutoFocusedRef.current = true;
        const timer = setTimeout(() => {
          searchInputRef.current?.focus();
        }, 80);
        return () => clearTimeout(timer);
      }
      hasAutoFocusedRef.current = true;
    }, [route.params?.initialQuery, route.params?.initialTab]),
  );

  const runSearch = useCallback(async (q: string, isRefresh = false) => {
    if (q.length < MIN_QUERY_LEN) {
      setUsers([]);
      setPosts([]);
      setError(null);
      return;
    }
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [u, p] = await Promise.all([searchUsers(q), searchPosts(q)]);
      setUsers(u);
      setPosts(p);
    } catch (e: any) {
      setError(e?.message ?? 'Search failed');
      setUsers([]);
      setPosts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    runSearch(debounced, false);
  }, [debounced, runSearch]);

  const listData: Row[] = useMemo(() => {
    if (tab === 'users') return users.map((user) => ({ type: 'user' as const, user }));
    return posts.map((post) => ({ type: 'post' as const, post }));
  }, [tab, users, posts]);

  const onRefresh = useCallback(() => {
    if (debounced.length >= MIN_QUERY_LEN) runSearch(debounced, true);
  }, [debounced, runSearch]);

  const postPreview = useCallback((post: QuestionWithAnswers) => {
    if (post.question_text === '(Video analysis)') return 'Video post';
    if (post.question_text === '(Image analysis)') return 'Image post';
    if (post.question_text === '(Video analysis)') return 'Video post';
    return normalizeTextContent(decodeHtmlEntities(post.question_text));
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.type === 'user') {
        const { user } = item;
        return (
          <TouchableOpacity
            style={[styles.row, { borderBottomColor: colors.borderLight }]}
            onPress={() => navigation.navigate('UserProfile', { userId: user.id })}
            activeOpacity={0.75}
          >
            <View style={[styles.avatar, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
              {user.avatar_url ? (
                <Image source={{ uri: user.avatar_url }} style={styles.avatarImg} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <Text style={[styles.avatarLetter, { color: colors.white }]}>
                  {(user.display_name || '?')[0].toUpperCase()}
                </Text>
              )}
            </View>
            <View style={styles.rowTitleWrap}>
              <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                {user.display_name || 'User'}
              </Text>
              {user.is_premium ? <PremiumBlueMark size={16} style={{ flexShrink: 0 }} /> : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        );
      }

      const { post } = item;
      return (
        <TouchableOpacity
          style={[styles.row, styles.postRow, { borderBottomColor: colors.borderLight }]}
          onPress={() => {
            Keyboard.dismiss();
            openPostInApp(navigation, post, { asCard: true });
          }}
          activeOpacity={0.75}
        >
          <View style={[styles.avatar, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
            {post.user?.avatar_url ? (
              <Image source={{ uri: post.user.avatar_url }} style={styles.avatarImg} contentFit="cover" cachePolicy="memory-disk" />
            ) : (
              <Text style={[styles.avatarLetter, { color: colors.white }]}>
                {(post.user?.display_name ?? 'U')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.postMeta}>
            <View style={styles.postAuthorRow}>
              <Text style={[styles.postAuthor, { color: colors.textSecondary }]} numberOfLines={1}>
                {post.user?.display_name ?? 'User'}
              </Text>
              {post.user?.is_premium ? <PremiumBlueMark size={14} style={{ flexShrink: 0 }} /> : null}
            </View>
            <QuestionBodyWithHashtags
              text={postPreview(post)}
              style={[styles.postSnippet, { color: colors.text }]}
              numberOfLines={2}
            />
          </View>
          {post.video_url ? (
            <View style={styles.postThumbWrap}>
              <VideoPosterImage
                videoUrl={post.video_url}
                videoThumbnailUrl={post.video_thumbnail_url}
                style={styles.postThumb}
                recyclingKey={post.id}
              />
              <View style={styles.postThumbPlay}>
                <Ionicons name="play" size={12} color="#fff" />
              </View>
            </View>
          ) : post.image_url ? (
            <View style={styles.postThumbWrap}>
              <Image
                source={{ uri: post.image_url }}
                style={styles.postThumb}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={post.id}
              />
            </View>
          ) : null}
        </TouchableOpacity>
      );
    },
    [colors, navigation, postPreview],
  );

  const emptyMessage = useMemo(() => {
    if (debounced.length < MIN_QUERY_LEN) return `Enter at least ${MIN_QUERY_LEN} characters`;
    if (loading && !refreshing) return null;
    if (error) return error;
    if (tab === 'users' && users.length === 0) return 'No users found';
    if (tab === 'posts' && posts.length === 0) return 'No posts found';
    return null;
  }, [debounced.length, loading, refreshing, error, tab, users.length, posts.length]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}>
        <Ionicons name="search" size={20} color={colors.textTertiary} style={styles.searchIcon} />
        <TextInput
          ref={searchInputRef}
          value={query}
          onChangeText={setQuery}
          placeholder="Search posts and users…"
          placeholderTextColor={colors.textTertiary}
          style={[styles.input, { color: colors.text }]}
          autoFocus={!route.params?.initialQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        {query.length > 0 ? (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={12} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.segment}>
        {(['posts', 'users'] as SearchTab[]).map((key) => {
          const active = tab === key;
          return (
            <TouchableOpacity
              key={key}
              style={[
                styles.segmentItem,
                active && { backgroundColor: colors.primary + '22', borderColor: colors.primary },
                !active && { borderColor: colors.borderLight, backgroundColor: colors.surface },
              ]}
              onPress={() => setTab(key)}
            >
              <Text
                style={[
                  styles.segmentLabel,
                  { color: active ? colors.primary : colors.textSecondary },
                  active && styles.segmentLabelActive,
                ]}
              >
                {key === 'users' ? 'Users' : 'Posts'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading && !refreshing && debounced.length >= MIN_QUERY_LEN ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={listData}
          keyExtractor={(item) => (item.type === 'user' ? `u-${item.user.id}` : `p-${item.post.id}`)}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: insets.bottom + Spacing.xl },
            listData.length === 0 && styles.listEmptyGrow,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              enabled={debounced.length >= MIN_QUERY_LEN}
            />
          }
          ListEmptyComponent={
            emptyMessage ? (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{emptyMessage}</Text>
            ) : null
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  headerBackBtn: {
    marginLeft: Platform.OS === 'ios' ? 0 : 4,
    paddingVertical: 4,
    paddingRight: 4,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 6 : 4,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: Spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: FontSize.md,
    paddingVertical: Spacing.sm,
  },
  segment: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  segmentLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  segmentLabelActive: {
    fontWeight: '800',
  },
  listContent: {
    paddingTop: Spacing.xs,
  },
  listEmptyGrow: {
    flexGrow: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  postRow: {
    alignItems: 'flex-start',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    overflow: 'hidden',
    marginRight: Spacing.md,
    flexShrink: 0,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarLetter: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  rowTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minWidth: 0,
    paddingRight: Spacing.sm,
  },
  rowTitle: {
    flexShrink: 1,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  postMeta: {
    flex: 1,
    minWidth: 0,
    paddingRight: Spacing.sm,
  },
  postAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
    minWidth: 0,
  },
  postAuthor: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    flexShrink: 1,
  },
  postSnippet: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    fontWeight: '400',
  },
  postThumbWrap: {
    width: 52,
    height: 52,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
  },
  postThumb: {
    width: 52,
    height: 52,
    borderRadius: BorderRadius.sm,
  },
  postThumbPlay: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    textAlign: 'center',
    marginTop: Spacing.xxl,
    paddingHorizontal: Spacing.xxl,
    fontSize: FontSize.md,
  },
});
