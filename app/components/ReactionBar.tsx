import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { REACTIONS, type ReactionType } from '../types/models';
import type { ReactionCounts } from '../types/database';
import { toggleReaction } from '../lib/api';
import { emitPostReactionChanged } from '../lib/postActions';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius, type ThemeColors } from '../constants/theme';

interface ReactionBarProps {
  postId: string;
  counts: ReactionCounts;
  userReaction?: ReactionType | string | null;
  onReactionChange?: (detail: { counts: ReactionCounts; userReaction: string | null }) => void;
  /** Light pills on dark immersive backgrounds (e.g. video scroll). `overlay` = no button backgrounds (image viewer). */
  variant?: 'default' | 'dark' | 'compact' | 'media' | 'overlay';
  /** Evenly distribute reaction buttons across the full row width (video detail). */
  fullWidth?: boolean;
}

function reactionAccent(colors: ThemeColors, type: ReactionType): string {
  return type === 'funny' ? colors.funny : type === 'smart' ? colors.smart : colors.god;
}

export function ReactionBar({
  postId,
  counts,
  userReaction,
  onReactionChange,
  variant = 'default',
  fullWidth = false,
}: ReactionBarProps) {
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const [localCounts, setLocalCounts] = useState<ReactionCounts>(counts);
  const [localReaction, setLocalReaction] = useState<string | null>(userReaction ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLocalCounts(counts);
  }, [counts]);

  useEffect(() => {
    setLocalReaction(userReaction ?? null);
  }, [userReaction]);

  const handlePress = async (type: ReactionType) => {
    if (busy) return;
    setBusy(true);
    const wasSelected = localReaction === type;
    const nextReaction = wasSelected ? null : type;
    const nextCounts: ReactionCounts = {
      ...localCounts,
      ...(localReaction && localReaction !== type
        ? { [localReaction]: Math.max(0, localCounts[localReaction as ReactionType] - 1) }
        : {}),
      [type]: wasSelected ? Math.max(0, localCounts[type] - 1) : localCounts[type] + 1,
    };
    setLocalCounts(nextCounts);
    setLocalReaction(nextReaction);
    try {
      await toggleReaction(postId, type);
      emitPostReactionChanged({
        postId,
        reaction_counts: nextCounts,
        user_reaction: nextReaction as ReactionType | null,
      });
      onReactionChange?.({ counts: nextCounts, userReaction: nextReaction });
    } catch {
      setLocalCounts(counts);
      setLocalReaction(userReaction ?? null);
    } finally {
      setBusy(false);
    }
  };

  const isOverlay = variant === 'overlay';
  const isDark = variant === 'dark' || isOverlay;
  const isMedia = variant === 'media';
  const isCompact = variant === 'compact' || isMedia;
  const isSmallScreen = screenWidth < 380;
  const spread = fullWidth && isDark;
  const emojiSize = spread ? (isSmallScreen ? 16 : 18) : isMedia ? 15 : isCompact ? 16 : FontSize.lg;
  const countSize = spread ? (isSmallScreen ? 10 : FontSize.xs) : isCompact ? FontSize.xs : FontSize.sm;
  const btnPadH = spread ? (isSmallScreen ? 6 : 8) : isMedia ? 6 : isCompact ? 8 : Spacing.md;
  const btnPadV = spread ? (isSmallScreen ? 5 : 6) : isMedia ? 4 : isCompact ? 6 : Spacing.sm;
  const btnMinH = spread ? (isSmallScreen ? 34 : 38) : isMedia ? 32 : isCompact ? 38 : undefined;
  const rowGap = spread ? (isSmallScreen ? 4 : 6) : isMedia ? 3 : isCompact ? 4 : Spacing.sm;

  return (
    <View
      style={{
        flexDirection: 'row',
        gap: rowGap,
        width: spread ? '100%' : undefined,
      }}
    >
      {REACTIONS.map((r) => {
        const isActive = localReaction === r.type;
        const count = localCounts[r.type];
        const accent = reactionAccent(colors, r.type);
        return (
          <TouchableOpacity
            key={r.type}
            onPress={() => handlePress(r.type)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${r.label}, ${count} reactions${isActive ? ', selected' : ''}`}
            accessibilityHint={`React with ${r.label}`}
            style={{
              flex: spread ? 1 : undefined,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: btnPadH,
              paddingVertical: btnPadV,
              minHeight: btnMinH,
              minWidth: spread ? undefined : isMedia ? 36 : isCompact ? 42 : undefined,
              borderRadius: BorderRadius.full,
              backgroundColor: isOverlay
                ? 'transparent'
                : isActive
                  ? isCompact
                    ? accent + (isDark ? '33' : '22')
                    : isDark
                      ? 'rgba(108,92,231,0.42)'
                      : colors.primaryLight + '30'
                  : isDark
                    ? 'rgba(255,255,255,0.1)'
                    : isCompact
                      ? isDark
                        ? 'rgba(255,255,255,0.06)'
                        : 'rgba(0,0,0,0.04)'
                      : colors.borderLight,
              borderWidth: isOverlay
                ? 0
                : isCompact && isActive
                  ? StyleSheet.hairlineWidth
                  : isDark
                    ? StyleSheet.hairlineWidth
                    : 0,
              borderColor: isOverlay
                ? undefined
                : isCompact && isActive
                  ? accent + '88'
                  : isDark
                    ? 'rgba(255,255,255,0.12)'
                    : undefined,
              gap: isCompact ? 3 : Spacing.xs,
            }}
          >
            <Text style={{ fontSize: emojiSize }}>{r.emoji}</Text>
            {count > 0 || !isCompact || spread ? (
              <Text
                style={{
                  fontSize: countSize,
                  color: isActive
                    ? isCompact
                      ? accent
                      : isDark
                        ? '#fff'
                        : colors.primary
                    : isDark
                      ? 'rgba(255,255,255,0.75)'
                      : count > 0
                        ? colors.text
                        : colors.textSecondary,
                  fontWeight: isActive || (isCompact && count > 0) ? '800' : '500',
                  fontVariant: isCompact ? ['tabular-nums'] : undefined,
                }}
              >
                {count > 0 ? count : ''}
              </Text>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
