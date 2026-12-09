import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { formatDistanceToNow } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import { PremiumBlueMark } from './PremiumBlueMark';
import { YouMark } from './YouMark';
import { SmartFeedFollowLabel } from './SmartFeedFollowLabel';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import { useSmartFeedAuthorFollow } from '../hooks/useSmartFeedAuthorFollow';
import type { QuestionWithAnswers } from '../types/database';
import { FontSize, Spacing } from '../constants/theme';

type SmartFeedAuthorRowProps = {
  post: QuestionWithAnswers;
  viewerUserId?: string | null;
  onUserPress: (userId: string) => void;
  compact?: boolean;
  /** Plain bordered avatar (text cards) vs filled primary (video meta). */
  avatarVariant?: 'plain' | 'primary';
  premiumMarkSize?: number;
  /** Grid tiles — avatar, name, and time only. */
  layout?: 'inline' | 'stacked' | 'grid';
};

function SmartFeedAuthorRowComponent({
  post,
  viewerUserId,
  onUserPress,
  compact = false,
  avatarVariant = 'primary',
  premiumMarkSize = 16,
  layout = 'inline',
}: SmartFeedAuthorRowProps) {
  const { colors } = useTheme();
  const displayName = post.user?.display_name ?? 'User';
  const showYouMark = Boolean(viewerUserId && post.user_id === viewerUserId);
  const { following, followBusy, canToggleFollow, onToggleFollow } = useSmartFeedAuthorFollow(
    post,
    viewerUserId,
  );

  const avatarPlain = avatarVariant === 'plain';
  const stacked = layout === 'stacked';
  const isGrid = layout === 'grid';
  const avatarSize = isGrid ? 22 : stacked ? 24 : compact ? 32 : 40;
  const avatarRadius = avatarSize / 2;

  const actionRow =
    stacked && (showYouMark || (canToggleFollow && !showYouMark)) ? (
      <View style={[styles.stackedActionRow, { paddingLeft: avatarSize + Spacing.sm }]}>
        {showYouMark ? <YouMark /> : null}
        {canToggleFollow && !showYouMark ? (
          <SmartFeedFollowLabel
            following={following}
            busy={followBusy}
            onPress={onToggleFollow}
            compact
          />
        ) : null}
      </View>
    ) : null;

  if (stacked || isGrid) {
    return (
      <View style={styles.stackedWrap}>
        <TouchableOpacity
          style={[styles.profileTap, styles.profileTapStacked]}
          onPress={() => post.user?.id && onUserPress(post.user.id)}
          activeOpacity={0.78}
        >
          <View
            style={[
              styles.avatar,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarRadius,
                backgroundColor: avatarPlain || isGrid ? 'transparent' : colors.primary,
                borderColor: avatarPlain || isGrid ? colors.borderLight : colors.surface,
                borderWidth: isGrid ? StyleSheet.hairlineWidth : 2,
              },
            ]}
          >
            {post.user?.avatar_url ? (
              <Image
                source={{ uri: post.user.avatar_url }}
                style={styles.avatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={0}
                accessibilityIgnoresInvertColors
              />
            ) : (
              <Text
                style={[styles.avatarText, styles.avatarTextGrid, { color: colors.textSecondary }]}
              >
                {(post.user?.display_name ?? 'U')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.meta}>
            <View style={styles.nameRow}>
              <View style={styles.nameMarkCluster}>
                <Text style={[styles.name, styles.nameGrid, { color: colors.text }]} numberOfLines={1}>
                  {displayName}
                </Text>
                {post.user?.is_premium ? (
                  <PremiumBlueMark size={isGrid ? 11 : premiumMarkSize} />
                ) : null}
              </View>
            </View>
            <Text style={[styles.time, styles.timeGrid, { color: colors.textTertiary }]} numberOfLines={1}>
              {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
            </Text>
          </View>
        </TouchableOpacity>
        {actionRow}
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.profileTap}
        onPress={() => post.user?.id && onUserPress(post.user.id)}
        activeOpacity={0.78}
      >
        <View
          style={[
            styles.avatar,
            {
              width: avatarSize,
              height: avatarSize,
              borderRadius: avatarRadius,
              backgroundColor: avatarPlain ? 'transparent' : colors.primary,
              borderColor: avatarPlain ? colors.borderLight : colors.surface,
            },
          ]}
        >
          {post.user?.avatar_url ? (
            <Image
              source={{ uri: post.user.avatar_url }}
              style={styles.avatarImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={0}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Text
              style={[
                styles.avatarText,
                (compact || stacked) && styles.avatarTextCompact,
                { color: avatarPlain ? colors.textSecondary : colors.white },
              ]}
            >
              {(post.user?.display_name ?? 'U')[0].toUpperCase()}
            </Text>
          )}
        </View>

        <View style={styles.meta}>
          <View style={styles.nameRow}>
            <View style={styles.nameMarkCluster}>
              <Text
                style={[
                  styles.name,
                  (compact || stacked) && styles.nameCompact,
                  { color: colors.text },
                ]}
                numberOfLines={1}
              >
                {displayName}
              </Text>
              {post.user?.is_premium ? <PremiumBlueMark size={premiumMarkSize} /> : null}
            </View>
            {!stacked && showYouMark ? <YouMark /> : null}
          </View>
          <View style={styles.timeRow}>
            <PostVisibilityIcon visibility={post.visibility} color={colors.textTertiary} />
            <Text
              style={[styles.time, { color: compact || stacked ? colors.textTertiary : colors.textSecondary }]}
              numberOfLines={1}
            >
              {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
            </Text>
          </View>
        </View>
      </TouchableOpacity>

      {!stacked && canToggleFollow && !showYouMark ? (
        <View style={styles.followSlot}>
          <SmartFeedFollowLabel
            following={following}
            busy={followBusy}
            onPress={onToggleFollow}
            compact={compact}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  stackedWrap: {
    minWidth: 0,
    alignSelf: 'stretch',
  },
  profileTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minWidth: 0,
  },
  profileTapStacked: {
    flex: 0,
    alignSelf: 'stretch',
    gap: 6,
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    overflow: 'hidden',
    flexShrink: 0,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarText: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  avatarTextCompact: {
    fontSize: FontSize.sm,
  },
  avatarTextGrid: {
    fontSize: 10,
    fontWeight: '800',
  },
  meta: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  nameMarkCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
  },
  name: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  nameCompact: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    letterSpacing: 0,
  },
  nameGrid: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    minWidth: 0,
  },
  time: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    flexShrink: 1,
  },
  timeGrid: {
    fontSize: 10,
    fontWeight: '500',
  },
  followSlot: {
    flexShrink: 0,
    alignSelf: 'center',
    marginLeft: Spacing.sm,
    paddingLeft: Spacing.xs,
  },
  stackedActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    gap: 6,
    flexWrap: 'wrap',
  },
});

export const SmartFeedAuthorRow = memo(SmartFeedAuthorRowComponent);
