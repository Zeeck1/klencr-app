import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
} from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNowStrict } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import type { RootStackParamList } from '../navigation/types';
import { getUsersIBlocked, unblockUser, type BlockedUserRow } from '../lib/chatService';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

export function BlockedPeopleScreen({ userId }: { userId: string }) {
  const navigation = useNavigation<Nav>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<BlockedUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await getUsersIBlocked(userId);
        setRows(data);
      } catch {
        setRows([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId],
  );

  useFocusEffect(
    useCallback(() => {
      load(true);
    }, [load]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load(true);
  }, [load]);

  const confirmUnblock = useCallback(
    (peer: BlockedUserRow) => {
      Alert.alert(
        'Unblock this person?',
        'You will be able to message each other again.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Unblock',
            onPress: () => {
              unblockUser(peer.id)
                .then(() => load(true))
                .catch((e) =>
                  Alert.alert('Error', e instanceof Error ? e.message : 'Could not unblock'),
                );
            },
          },
        ],
      );
    },
    [load],
  );

  const renderItem = useCallback(
    ({ item }: { item: BlockedUserRow }) => {
      const accent = accentFromId(item.id);
      let blockedLabel = '';
      try {
        blockedLabel = formatDistanceToNowStrict(new Date(item.blocked_at), { addSuffix: true });
      } catch {
        blockedLabel = '';
      }

      return (
        <View
          style={[
            styles.row,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.borderLight,
            },
          ]}
        >
          <TouchableOpacity
            style={styles.rowMain}
            onPress={() => navigation.navigate('UserProfile', { userId: item.id })}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`${item.display_name}, blocked ${blockedLabel}`}
          >
            <View style={[styles.avatarWrap, { borderColor: accent }]}>
              {item.avatar_url ? (
                <Image source={{ uri: item.avatar_url }} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatarPlaceholder, { backgroundColor: `${accent}33` }]}>
                  <Text style={[styles.avatarLetter, { color: accent }]}>
                    {(item.display_name || '?').trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                {item.display_name}
              </Text>
              {blockedLabel ? (
                <Text style={[styles.meta, { color: colors.textTertiary }]} numberOfLines={1}>
                  Blocked {blockedLabel}
                </Text>
              ) : null}
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.unblockBtn, { borderColor: colors.primary }]}
            onPress={() => confirmUnblock(item)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Unblock ${item.display_name}`}
          >
            <Text style={[styles.unblockBtnText, { color: colors.primary }]}>Unblock</Text>
          </TouchableOpacity>
        </View>
      );
    },
    [colors, navigation, confirmUnblock],
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.hero, { paddingTop: Math.max(insets.top, Spacing.md) + Spacing.sm }]}>
        <Text style={[styles.heroTitle, { color: colors.text }]}>Blocked people</Text>
        <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
          Accounts you’ve blocked can’t message you. You can unblock anyone here.
        </Text>
      </View>

      {loading && rows.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.centered}>
          <Ionicons name="ban-outline" size={56} color={colors.textTertiary} style={{ marginBottom: Spacing.lg }} />
          <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>No blocked accounts</Text>
          <Text style={[styles.emptySub, { color: colors.textTertiary }]}>
            People you block from a chat will show up here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listPad,
            { paddingBottom: insets.bottom + Spacing.xxl + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={{ height: Spacing.sm }} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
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
  heroTitle: {
    fontSize: FontSize.xxxl,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  heroSub: {
    marginTop: Spacing.sm,
    fontSize: FontSize.sm,
    lineHeight: 20,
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
    marginTop: Spacing.sm,
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
  listPad: {
    paddingHorizontal: Spacing.xxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    paddingVertical: Spacing.md,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  avatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    overflow: 'hidden',
    marginRight: Spacing.md,
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: FontSize.xl,
    fontWeight: '700',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  meta: {
    marginTop: 2,
    fontSize: FontSize.xs,
  },
  unblockBtn: {
    paddingVertical: Platform.OS === 'ios' ? 8 : 6,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    marginLeft: Spacing.sm,
  },
  unblockBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
});
