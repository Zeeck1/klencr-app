import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { FontSize } from '../constants/theme';
import type { NotificationActor } from '../lib/notificationGroups';
import { reactionEmoji } from '../types/models';

const PLATE_SIZE = 56;
const STACK_AVATAR = 32;
const SINGLE_AVATAR = 42;
const STACK_OVERLAP = 13;
const STACK_PREVIEW_MAX = 3;
const AVATAR_RING = 2.5;

const AVATAR_ACCENTS = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];

function accentFromId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_ACCENTS[Math.abs(hash) % AVATAR_ACCENTS.length];
}

type IconConfig = { name: keyof typeof Ionicons.glyphMap; color: string };

export type NotificationAvatarStackProps = {
  actors: NotificationActor[];
  actorCount: number;
  isGrouped: boolean;
  notificationType: string;
  postPreviewUrl?: string | null;
  icon: IconConfig;
  colors: {
    surface: string;
    surfaceElevated: string;
    background: string;
    text: string;
    white: string;
    primary: string;
    borderLight: string;
    black: string;
  };
  isDark: boolean;
};

function StackAvatar({
  actor,
  index,
  ringColor,
  surfaceColor,
  showReactionBadge,
}: {
  actor: NotificationActor;
  index: number;
  ringColor: string;
  surfaceColor: string;
  showReactionBadge: boolean;
}) {
  const accent = accentFromId(actor.id);
  const left = index * (STACK_AVATAR - STACK_OVERLAP);
  const reaction = reactionEmoji(actor.reaction_type);

  return (
    <View
      style={[
        styles.stackAvatarShell,
        {
          left,
          top: index * 2,
          zIndex: STACK_PREVIEW_MAX - index,
          width: STACK_AVATAR,
          height: STACK_AVATAR,
          borderRadius: STACK_AVATAR / 2,
          borderColor: ringColor,
          shadowColor: '#000',
        },
      ]}
    >
      {actor.avatar_url ? (
        <Image
          source={{ uri: actor.avatar_url }}
          style={styles.avatarFill}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : (
        <View style={[styles.avatarFallback, { backgroundColor: accent }]}>
          <Text style={styles.stackInitial}>{actor.display_name[0]?.toUpperCase() ?? '?'}</Text>
        </View>
      )}
      {showReactionBadge && reaction ? (
        <View style={[styles.avatarReactionBadge, { backgroundColor: surfaceColor, borderColor: ringColor }]}>
          <Text style={styles.avatarReactionEmoji}>{reaction}</Text>
        </View>
      ) : null}
    </View>
  );
}

export const NotificationAvatarStack = React.memo(function NotificationAvatarStack({
  actors,
  actorCount,
  isGrouped,
  notificationType,
  postPreviewUrl,
  icon,
  colors,
  isDark,
}: NotificationAvatarStackProps) {
  const ringColor = colors.surface;
  const plateTint = icon.color + (isDark ? '20' : '12');
  const plateBorder = icon.color + (isDark ? '35' : '22');
  const isReaction = notificationType === 'reaction';

  const visibleActors = useMemo(() => actors.slice(0, STACK_PREVIEW_MAX), [actors]);
  const overflow = Math.max(0, actorCount - visibleActors.length);
  const showStack = isGrouped && visibleActors.length > 0;

  const stackWidth = useMemo(() => {
    if (!showStack) return 0;
    const slots = visibleActors.length + (overflow > 0 ? 1 : 0);
    return STACK_AVATAR + Math.max(0, slots - 1) * (STACK_AVATAR - STACK_OVERLAP);
  }, [showStack, visibleActors.length, overflow]);

  const singleActor = visibleActors[0];
  const singleAccent = singleActor?.id ? accentFromId(singleActor.id) : colors.primary;
  const singleReactionEmoji = reactionEmoji(singleActor?.reaction_type);
  const showPerAvatarReactions =
    isReaction && showStack && visibleActors.some((a) => a.reaction_type);
  const showPlateTypeBadge = !showPerAvatarReactions;

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.plate,
          {
            width: PLATE_SIZE,
            height: PLATE_SIZE,
            backgroundColor: plateTint,
            borderColor: plateBorder,
          },
        ]}
      >
        {showStack ? (
          <View style={[styles.stackRow, { width: stackWidth }]}>
            {visibleActors.map((actor, index) => (
              <StackAvatar
                key={actor.id}
                actor={actor}
                index={index}
                ringColor={ringColor}
                surfaceColor={colors.surface}
                showReactionBadge={showPerAvatarReactions}
              />
            ))}
            {overflow > 0 ? (
              <View
                style={[
                  styles.overflowShell,
                  {
                    left: visibleActors.length * (STACK_AVATAR - STACK_OVERLAP),
                    top: visibleActors.length * 2,
                    width: STACK_AVATAR,
                    height: STACK_AVATAR,
                    borderRadius: STACK_AVATAR / 2,
                    borderColor: ringColor,
                    backgroundColor: colors.primary,
                  },
                ]}
              >
                <Text style={[styles.overflowText, { color: colors.white }]}>+{overflow}</Text>
              </View>
            ) : null}
          </View>
        ) : singleActor ? (
          <View
            style={[
              styles.singleAvatarShell,
              {
                width: SINGLE_AVATAR,
                height: SINGLE_AVATAR,
                borderRadius: SINGLE_AVATAR / 2,
                borderColor: ringColor,
                shadowColor: colors.black,
              },
            ]}
          >
            {singleActor.avatar_url ? (
              <Image
                source={{ uri: singleActor.avatar_url }}
                style={styles.avatarFill}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: singleAccent }]}>
                <Text style={styles.singleInitial}>
                  {singleActor.display_name[0]?.toUpperCase() ?? '?'}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {showPlateTypeBadge ? (
          <View
            style={[
              styles.typeBadge,
              {
                backgroundColor: isReaction && singleReactionEmoji ? colors.surfaceElevated : icon.color,
                borderColor: ringColor,
                shadowColor: colors.black,
              },
            ]}
          >
            {isReaction && singleReactionEmoji ? (
              <Text style={styles.typeBadgeEmoji}>{singleReactionEmoji}</Text>
            ) : (
              <Ionicons name={icon.name} size={11} color={colors.white} />
            )}
          </View>
        ) : null}
      </View>

      {postPreviewUrl ? (
        <View
          style={[
            styles.postBadge,
            {
              borderColor: ringColor,
              backgroundColor: colors.surfaceElevated,
              shadowColor: colors.black,
            },
          ]}
        >
          <Image
            source={{ uri: postPreviewUrl }}
            style={styles.postBadgeImage}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </View>
      ) : null}
    </View>
  );
});

export function NotificationIconPlate({
  icon,
  colors,
  isDark,
}: {
  icon: IconConfig;
  colors: NotificationAvatarStackProps['colors'];
  isDark: boolean;
}) {
  return (
    <View style={styles.root}>
      <View
        style={[
          styles.plate,
          styles.iconPlate,
          {
            backgroundColor: icon.color + (isDark ? '28' : '16'),
            borderColor: icon.color + (isDark ? '40' : '28'),
          },
        ]}
      >
        <Ionicons name={icon.name} size={24} color={icon.color} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: PLATE_SIZE + 6,
    height: PLATE_SIZE + 6,
    marginRight: 12,
    position: 'relative',
  },
  plate: {
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iconPlate: {
    width: PLATE_SIZE,
    height: PLATE_SIZE,
  },
  stackRow: {
    height: STACK_AVATAR + 4,
    position: 'relative',
    alignSelf: 'center',
  },
  stackAvatarShell: {
    position: 'absolute',
    top: 0,
    overflow: 'hidden',
    borderWidth: AVATAR_RING,
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  singleAvatarShell: {
    overflow: 'hidden',
    borderWidth: AVATAR_RING,
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  avatarFill: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackInitial: {
    color: '#fff',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  singleInitial: {
    color: '#fff',
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  overflowShell: {
    position: 'absolute',
    top: 0,
    zIndex: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: AVATAR_RING,
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  overflowText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  typeBadge: {
    position: 'absolute',
    left: -3,
    bottom: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4,
    zIndex: 20,
  },
  typeBadgeEmoji: {
    fontSize: 11,
    lineHeight: 13,
  },
  avatarReactionBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  avatarReactionEmoji: {
    fontSize: 9,
    lineHeight: 11,
  },
  postBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2.5,
    overflow: 'hidden',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
    zIndex: 21,
  },
  postBadgeImage: {
    width: '100%',
    height: '100%',
  },
});
