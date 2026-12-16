import React, { useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Platform,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNowStrict } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import type { ChatStackParamList } from '../navigation/types';
import { useChatList } from '../hooks/useChatList';
import { useChatPresence } from '../hooks/useChatPresence';
import { refreshChatPresenceState } from '../lib/chatPresence';
import type { ConversationWithPeer } from '../lib/chatService';
import { formatConversationPreview } from '../lib/chatListPreviewCache';
import { Spacing, FontSize, BorderRadius, tabBarOuterStyle } from '../constants/theme';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
type Nav = NativeStackNavigationProp<ChatStackParamList, 'Messages'>;

// Deterministic accent color from user ID
function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

function formatTime(dateStr: string | null): string {
  if (!dateStr) return '';
  try {
    return formatDistanceToNowStrict(new Date(dateStr), { addSuffix: false });
  } catch {
    return '';
  }
}

export function ChatListScreen() {
  const navigation = useNavigation<Nav>();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const {
    filtered,
    conversations,
    loading,
    refreshing,
    searchQuery,
    setSearchQuery,
    refresh,
    refreshUnreadCounts,
    sync,
  } = useChatList(user?.id);
  const { isPeerOnline, onlineIds } = useChatPresence();

  useFocusEffect(
    useCallback(() => {
      const tabNav = navigation.getParent();
      tabNav?.setOptions({ tabBarStyle: tabBarOuterStyle(colors) });
      refreshChatPresenceState();
      void refreshUnreadCounts();
      void sync();
    }, [navigation, colors, refreshUnreadCounts, sync]),
  );

  const openThread = useCallback(
    async (convo: ConversationWithPeer) => {
      navigation.navigate('ChatThread', {
        peerId: convo.peer.id,
        peerName: convo.peer.display_name,
        accentColor: accentFromId(convo.peer.id),
        peerAvatarUrl: convo.peer.avatar_url ?? null,
        peerIsPremium: convo.peer.is_premium,
        conversationId: convo.id,
      });
    },
    [navigation],
  );

  const renderItem = useCallback(
    ({ item }: { item: ConversationWithPeer }) => {
      const accent = accentFromId(item.peer.id);
      const peerOnline = isPeerOnline(item.peer.id);
      const unreadCount = item.unread_count ?? 0;
      const hasUnread = unreadCount > 0;
      const unreadLabel = unreadCount > 99 ? '99+' : String(unreadCount);

      return (
        <TouchableOpacity
          style={[
            styles.row,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
              shadowColor: isDark ? 'transparent' : '#000',
            },
          ]}
          onPress={() => openThread(item)}
          activeOpacity={0.88}
        >
          <View style={styles.avatarWrap}>
            <View style={[styles.avatarRing, { borderColor: accent + '55' }]}>
              {item.peer.avatar_url ? (
                <Image source={{ uri: item.peer.avatar_url }} style={styles.avatarImage} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <View style={[styles.avatarInner, { backgroundColor: accent + '22' }]}>
                  <Text style={[styles.avatarLetter, { color: accent }]}>
                    {item.peer.display_name[0]?.toUpperCase() ?? '?'}
                  </Text>
                </View>
              )}
            </View>
            {peerOnline ? (
              <View style={[styles.avatarOnlineDot, { borderColor: colors.background, backgroundColor: colors.success }]} />
            ) : null}
          </View>
          <View style={styles.rowBody}>
            <View style={styles.rowTop}>
              <View style={styles.peerNameRow}>
                <Text
                  style={[
                    styles.peerName,
                    { color: colors.text },
                    hasUnread && styles.peerNameUnread,
                  ]}
                  numberOfLines={1}
                >
                  {item.peer.display_name}
                </Text>
                {item.peer.is_premium ? <PremiumBlueMark size={16} /> : null}
              </View>
              <Text style={[styles.time, { color: hasUnread ? colors.primary : colors.textTertiary }]}>
                {formatTime(item.last_message_at)}
              </Text>
            </View>
            <View style={styles.rowBottom}>
              <Text
                style={[
                  styles.preview,
                  { color: hasUnread ? colors.text : colors.textSecondary },
                  hasUnread && styles.previewUnread,
                ]}
                numberOfLines={1}
              >
                {formatConversationPreview(item, user?.id)}
              </Text>
            </View>
          </View>
          {hasUnread ? (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadBadgeText, { color: colors.white }]}>{unreadLabel}</Text>
            </View>
          ) : (
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} style={styles.chevron} />
          )}
        </TouchableOpacity>
      );
    },
    [colors, isDark, isPeerOnline, openThread, user?.id],
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.hero, { paddingTop: Math.max(insets.top, Spacing.md) + Spacing.sm }]}>
        <View style={styles.heroRow}>
          <Text style={[styles.heroTitle, { color: colors.text }]}>Messages</Text>
          <TouchableOpacity
            style={[styles.newChatBtn, { backgroundColor: colors.primary }]}
            onPress={() => navigation.navigate('NewChat')}
            activeOpacity={0.85}
            accessibilityLabel="New chat"
          >
            <Ionicons name="create-outline" size={20} color={colors.white} />
          </TouchableOpacity>
        </View>

        <View style={[styles.search, { backgroundColor: colors.surfaceElevated, borderColor: colors.borderLight }]}>
          <Ionicons name="search-outline" size={20} color={colors.textTertiary} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search conversations"
            placeholderTextColor={colors.textTertiary}
            style={[styles.searchInput, { color: colors.text }]}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading && filtered.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.centered}>
          <Ionicons
            name="chatbubbles-outline"
            size={56}
            color={colors.textTertiary}
            style={{ marginBottom: Spacing.lg }}
          />
          <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
            {searchQuery ? 'No results' : 'No conversations yet'}
          </Text>
          <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
            {searchQuery
              ? 'Try a different name'
              : 'Tap the ✏️ button to start a conversation'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          extraData={{ onlineIds, conversations }}
          removeClippedSubviews={Platform.OS === 'android'}
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          windowSize={7}
          updateCellsBatchingPeriod={40}
          contentContainerStyle={[
            styles.listPad,
            { paddingBottom: insets.bottom + Spacing.xxl + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={{ height: Spacing.sm }} />}
          ListHeaderComponent={
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>Recent</Text>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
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
  hero: {
    paddingHorizontal: Spacing.xxl,
    paddingBottom: Spacing.lg,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroTitle: {
    fontSize: FontSize.xxxl,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  newChatBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: FontSize.md,
    paddingVertical: 4,
  },
  sectionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.md,
    marginLeft: Spacing.xs,
  },
  listPad: {
    paddingHorizontal: Spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      android: { elevation: 2 },
    }),
  },
  avatarWrap: {
    marginRight: Spacing.md,
    position: 'relative',
  },
  avatarRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarOnlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    zIndex: 2,
    ...Platform.select({
      android: { elevation: 2 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
        shadowRadius: 1,
      },
    }),
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  avatarInner: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: FontSize.xl,
    fontWeight: '800',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  peerNameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 4,
  },
  peerName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    flexShrink: 1,
  },
  peerNameUnread: {
    fontWeight: '800',
  },
  time: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: Spacing.sm,
  },
  preview: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  previewUnread: {
    fontWeight: '700',
  },
  unreadBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Spacing.xs,
  },
  unreadBadgeText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  chevron: {
    marginLeft: Spacing.xs,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xxl,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: FontSize.sm,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 20,
  },
});
