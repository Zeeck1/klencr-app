import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  type ListRenderItemInfo,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Swipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useNotifications } from '../hooks/useNotifications';
import { useTheme } from '../contexts/ThemeContext';
import type { MainTabParamList, RootStackParamList } from '../navigation/types';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { formatDistanceToNow } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';
import { fetchPostById } from '../lib/api';
import { openPostInApp } from '../lib/openPostInApp';
import {
  NotificationAvatarStack,
  NotificationIconPlate,
} from '../components/NotificationAvatarStack';
import {
  groupNotifications,
  buildGroupMessage,
  getNotificationPostPreviewUrl,
  type NotificationGroup,
} from '../lib/notificationGroups';

function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

interface NotificationsScreenProps {
  userId: string;
}

type IconConfig = { name: keyof typeof Ionicons.glyphMap; color: string };

type NotificationsNavigation = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Notifications'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export function NotificationsScreen({ userId }: NotificationsScreenProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NotificationsNavigation>();
  const { notifications, unreadCount, markRead, removeMany, refresh } = useNotifications(userId);
  const [refreshing, setRefreshing] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const openSwipeRef = useRef<SwipeableMethods | null>(null);

  const groupedNotifications = useMemo(
    () => groupNotifications(notifications),
    [notifications],
  );

  useEffect(() => {
    if (unreadCount > 0) markRead();
  }, [unreadCount, markRead]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  const iconMap: Record<string, IconConfig> = useMemo(
    () => ({
      comment: { name: 'chatbubble-ellipses-outline', color: colors.primary },
      reaction: { name: 'heart-outline', color: colors.error },
      follow: { name: 'person-add-outline', color: colors.success },
      message: { name: 'mail-outline', color: colors.primary },
      payment: { name: 'card-outline', color: colors.warning },
    }),
    [colors.primary, colors.error, colors.success, colors.warning],
  );

  const handleGroupPress = useCallback(
    async (group: NotificationGroup) => {
      if (openingKey) return;

      const type = group.type;
      const item = group.latest;

      if (type === 'follow') {
        if (!item.actor_id) {
          Alert.alert('Unavailable', 'This user is no longer available.');
          return;
        }
        navigation.navigate('UserProfile', { userId: item.actor_id });
        return;
      }

      if (type === 'message') {
        if (!item.actor_id || !item.conversation_id) {
          Alert.alert('Unavailable', 'This conversation is no longer available.');
          return;
        }
        navigation.navigate('Chat', {
          screen: 'ChatThread',
          params: {
            peerId: item.actor_id,
            peerName: item.actor?.display_name ?? 'User',
            accentColor: accentFromId(item.actor_id),
            peerAvatarUrl: item.actor?.avatar_url ?? null,
            conversationId: item.conversation_id,
          },
        });
        return;
      }

      if (type === 'payment') {
        navigation.navigate('Settings');
        return;
      }

      if (type === 'comment' || type === 'advice' || type === 'reply' || type === 'reaction' || group.post_id) {
        if (!group.post_id) {
          Alert.alert('Unavailable', 'This post is no longer available.');
          return;
        }
        setOpeningKey(group.key);
        try {
          const post = await fetchPostById(group.post_id);
          if (!post) {
            Alert.alert('Unavailable', 'This post is no longer available.');
            return;
          }
          const isAdviceNotif = type === 'comment' || type === 'advice' || type === 'reply';
          openPostInApp(navigation.getParent() ?? navigation, post, {
            returnTo: { type: 'tab', screen: 'Notifications' },
            initialOpenAdvices: isAdviceNotif,
          });
        } catch {
          Alert.alert('Error', 'Could not open this notification. Please try again.');
        } finally {
          setOpeningKey(null);
        }
      }
    },
    [navigation, openingKey],
  );

  const handleDeleteGroup = useCallback(
    async (group: NotificationGroup) => {
      try {
        await removeMany(group.items.map((item) => item.id));
      } catch {
        Alert.alert('Error', 'Could not delete this notification. Please try again.');
      }
    },
    [removeMany],
  );

  const renderItem = ({ item: group }: ListRenderItemInfo<NotificationGroup>) => {
    const ic = iconMap[group.type] ?? { name: 'notifications-outline', color: colors.textSecondary };
    const unread = group.unread;
    const opening = openingKey === group.key;
    const message = buildGroupMessage(group);

    return (
      <NotificationRow
        group={group}
        message={message}
        icon={ic}
        unread={unread}
        opening={opening}
        colors={colors}
        isDark={isDark}
        onPress={handleGroupPress}
        onDelete={handleDeleteGroup}
        onSwipeOpen={(ref) => {
          if (openSwipeRef.current && openSwipeRef.current !== ref) {
            openSwipeRef.current.close();
          }
          openSwipeRef.current = ref;
        }}
      />
    );
  };

  const listHeader = useMemo(
    () => (
      <View style={styles.listHeader}>
        <Text style={[styles.listHeaderLabel, { color: colors.textTertiary }]}>Recent activity</Text>
        {groupedNotifications.length > 0 ? (
          <Text style={[styles.listHeaderCount, { color: colors.textSecondary }]}>
            {groupedNotifications.length} update{groupedNotifications.length !== 1 ? 's' : ''}
          </Text>
        ) : null}
      </View>
    ),
    [colors.textTertiary, colors.textSecondary, groupedNotifications.length],
  );

  const empty = useMemo(
    () => (
      <View style={styles.emptyWrap}>
        <View style={[styles.emptyOrb, { backgroundColor: colors.primary + (isDark ? '22' : '16') }]}>
          <Ionicons name="notifications-outline" size={40} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>{"You're all caught up"}</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
          When someone messages you, leaves advice on your post, reacts, or hooks you, it will show up here.
        </Text>
      </View>
    ),
    [colors.primary, colors.text, colors.textSecondary, isDark],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <FlatList
        data={groupedNotifications}
        renderItem={renderItem}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={groupedNotifications.length > 0 ? listHeader : null}
        ListEmptyComponent={empty}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: Spacing.md,
            paddingBottom: insets.bottom + Spacing.xxxl + 24,
            flexGrow: 1,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />
        }
      />
    </View>
  );
}

interface NotificationRowProps {
  group: NotificationGroup;
  message: string;
  icon: IconConfig;
  unread: boolean;
  opening: boolean;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
  onPress: (group: NotificationGroup) => void;
  onDelete: (group: NotificationGroup) => void;
  onSwipeOpen: (ref: SwipeableMethods) => void;
}

const NotificationRow = React.memo(function NotificationRow({
  group,
  message,
  icon,
  unread,
  opening,
  colors,
  isDark,
  onPress,
  onDelete,
  onSwipeOpen,
}: NotificationRowProps) {
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const isGrouped = group.count > 1;

  const renderRightActions = useCallback(
    () => (
      <View style={styles.rightActionContainer}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            swipeRef.current?.close();
            onDelete(group);
          }}
          style={[styles.rightAction, { backgroundColor: colors.error }]}
          accessibilityRole="button"
          accessibilityLabel="Delete notification"
        >
          <Ionicons name="trash-outline" size={22} color={colors.white} />
          <Text style={[styles.rightActionLabel, { color: colors.white }]}>Delete</Text>
        </TouchableOpacity>
      </View>
    ),
    [colors.error, colors.white, group, onDelete],
  );

  return (
    <Swipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={48}
      overshootRight={false}
      renderRightActions={renderRightActions}
      onSwipeableWillOpen={() => {
        if (swipeRef.current) onSwipeOpen(swipeRef.current);
      }}
      containerStyle={styles.swipeableContainer}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onPress(group)}
        disabled={opening}
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: unread ? colors.primary + '35' : colors.borderLight,
            shadowColor: colors.black,
            borderLeftWidth: unread ? 4 : 1,
            borderLeftColor: unread ? colors.primary : colors.borderLight,
          },
          unread && styles.cardUnread,
          isGrouped && styles.cardGrouped,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${message}, ${formatDistanceToNow(new Date(group.latest.created_at), { addSuffix: true })}. Swipe left to delete.`}
      >
        <NotificationLeadingVisual
          group={group}
          icon={icon}
          colors={colors}
          isDark={isDark}
        />
        <View style={styles.cardBody}>
          <Text
            style={[
              styles.message,
              { color: colors.text },
              unread && styles.messageUnread,
            ]}
          >
            {message}
          </Text>
          <View style={styles.metaRow}>
            <Text style={[styles.time, { color: colors.textTertiary }]}>
              {formatDistanceToNow(new Date(group.latest.created_at), { addSuffix: true })}
            </Text>
            {isGrouped ? (
              <View style={[styles.groupPill, { backgroundColor: colors.primary + (isDark ? '24' : '14') }]}>
                <Text style={[styles.groupPillText, { color: colors.primary }]}>
                  {group.actorCount > 1 ? `${group.actorCount} people` : `${group.count} updates`}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        {opening ? (
          <ActivityIndicator size="small" color={colors.primary} style={styles.chevron} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} style={styles.chevron} />
        )}
      </TouchableOpacity>
    </Swipeable>
  );
});

interface NotificationLeadingVisualProps {
  group: NotificationGroup;
  icon: IconConfig;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
}

const NotificationLeadingVisual = React.memo(function NotificationLeadingVisual({
  group,
  icon,
  colors,
  isDark,
}: NotificationLeadingVisualProps) {
  const postPreviewUrl = getNotificationPostPreviewUrl(group);
  const hasActors = group.actors.length > 0 || group.latest.actor_id;

  if (!hasActors) {
    return <NotificationIconPlate icon={icon} colors={colors} isDark={isDark} />;
  }

  return (
    <NotificationAvatarStack
      actors={group.actors}
      actorCount={group.actorCount}
      isGrouped={group.count > 1}
      notificationType={group.type}
      postPreviewUrl={postPreviewUrl}
      icon={icon}
      colors={colors}
      isDark={isDark}
    />
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  swipeableContainer: {
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.xl + 4,
    overflow: 'hidden',
  },
  rightActionContainer: {
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  rightAction: {
    height: '100%',
    width: 92,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  rightActionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
  },
  listHeader: {
    marginBottom: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  listHeaderLabel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  listHeaderCount: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.xl + 4,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  cardUnread: {
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 3,
  },
  cardGrouped: {
    paddingVertical: Spacing.md + 2,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
  },
  message: {
    fontSize: FontSize.md,
    lineHeight: 22,
    fontWeight: '500',
  },
  messageUnread: {
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  time: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  groupPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  groupPillText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  chevron: {
    marginLeft: Spacing.sm,
    opacity: 0.65,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxl,
    paddingTop: 72,
    minHeight: 360,
  },
  emptyOrb: {
    width: 96,
    height: 96,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xl,
  },
  emptyTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  emptyBody: {
    fontSize: FontSize.md,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 300,
    fontWeight: '500',
  },
});
