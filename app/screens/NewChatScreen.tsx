import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import type { ChatStackParamList } from '../navigation/types';
import { getFollowedUsers, getOrCreateConversation, getBlockedPeerIdsForUser } from '../lib/chatService';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { PremiumBlueMark } from '../components/PremiumBlueMark';

type Nav = NativeStackNavigationProp<ChatStackParamList, 'NewChat'>;

interface FollowedUser {
  id: string;
  display_name: string;
  avatar_url: string | null;
  is_premium: boolean;
  incoming_messages_disabled?: boolean;
}

// Deterministic accent color from user ID
function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

export function NewChatScreen() {
  const navigation = useNavigation<Nav>();
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  const [users, setUsers] = useState<FollowedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const [blockedPeerIds, setBlockedPeerIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    getBlockedPeerIdsForUser(user.id).then(setBlockedPeerIds).catch(() => setBlockedPeerIds(new Set()));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    setLoading(true);
    getFollowedUsers(user.id, searchQuery)
      .then((data) => {
        if (!cancelled) setUsers(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [user, searchQuery]);

  const openConversation = useCallback(
    async (peer: FollowedUser) => {
      if (!user || creating) return;
      setCreating(peer.id);

      try {
        const conversationId = await getOrCreateConversation(peer.id);
        navigation.replace('ChatThread', {
          peerId: peer.id,
          peerName: peer.display_name,
          accentColor: accentFromId(peer.id),
          peerAvatarUrl: peer.avatar_url,
          peerIsPremium: peer.is_premium,
          conversationId,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not start a chat';
        Alert.alert('Messages', msg);
      } finally {
        setCreating(null);
      }
    },
    [user, navigation, creating],
  );

  const renderItem = useCallback(
    ({ item }: { item: FollowedUser }) => {
      const accent = accentFromId(item.id);
      const isCreating = creating === item.id;
      const isPairBlocked = blockedPeerIds.has(item.id);
      const noAccept = !!item.incoming_messages_disabled;
      const rowDisabled = isPairBlocked || noAccept;

      return (
        <TouchableOpacity
          style={[
            styles.row,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
              shadowColor: isDark ? 'transparent' : '#000',
              opacity: rowDisabled ? 0.55 : 1,
            },
          ]}
          onPress={() => {
            if (isPairBlocked) {
              Alert.alert('Messages', 'You can’t message this person while one of you has blocked the other.');
            } else if (noAccept) {
              Alert.alert('Messages', 'This person isn’t accepting messages.');
            } else {
              openConversation(item);
            }
          }}
          activeOpacity={0.88}
          disabled={!!creating}
        >
          <View style={[styles.avatarRing, { borderColor: accent + '55' }]}>
            {item.avatar_url ? (
              <Image source={{ uri: item.avatar_url }} style={styles.avatarImage} contentFit="cover" cachePolicy="memory-disk" />
            ) : (
              <View style={[styles.avatarInner, { backgroundColor: accent + '22' }]}>
                <Text style={[styles.avatarLetter, { color: accent }]}>
                  {item.display_name[0]?.toUpperCase() ?? '?'}
                </Text>
              </View>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
              <Text style={[styles.userName, { color: colors.text }]} numberOfLines={1}>
                {item.display_name}
              </Text>
              {item.is_premium ? <PremiumBlueMark size={16} style={{ flexShrink: 0 }} /> : null}
            </View>
            {isPairBlocked ? (
              <Text style={{ fontSize: FontSize.xs, color: colors.textTertiary, marginTop: 2 }} numberOfLines={1}>
                Blocked
              </Text>
            ) : noAccept ? (
              <Text style={{ fontSize: FontSize.xs, color: colors.textTertiary, marginTop: 2 }} numberOfLines={1}>
                Not accepting messages
              </Text>
            ) : null}
          </View>
          {isCreating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="chatbubble-outline" size={20} color={colors.textTertiary} />
          )}
        </TouchableOpacity>
      );
    },
    [colors, isDark, openConversation, creating, blockedPeerIds],
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* Search */}
      <View style={[styles.searchWrap, { paddingTop: Spacing.md }]}>
        <View style={[styles.search, { backgroundColor: colors.surfaceElevated, borderColor: colors.borderLight }]}>
          <Ionicons name="search-outline" size={20} color={colors.textTertiary} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search people you follow"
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

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : users.length === 0 ? (
        <View style={styles.centered}>
          <Ionicons name="people-outline" size={48} color={colors.textTertiary} style={{ marginBottom: Spacing.md }} />
          <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
            {searchQuery ? 'No results' : 'No one to chat with yet'}
          </Text>
          <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
            {searchQuery ? 'Try a different name' : SocialLabels.hookSomeUsers}
          </Text>
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listPad,
            { paddingBottom: insets.bottom + Spacing.xxl },
          ]}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={{ height: Spacing.sm }} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  searchWrap: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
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
  avatarRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  avatarInner: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  userName: {
    flexShrink: 1,
    fontSize: FontSize.md,
    fontWeight: '700',
    minWidth: 0,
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
