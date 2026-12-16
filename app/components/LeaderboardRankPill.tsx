import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';
import type { RootStackParamList } from '../navigation/types';
import { FontSize, BorderRadius, Spacing } from '../constants/theme';

const PALETTES: Record<
  LeaderboardRank,
  {
    border: string;
    icon: string;
    trophyTileLight: string;
    trophyTileDark: string;
    bgLight: string;
    bgDark: string;
    fgLight: string;
    fgDark: string;
  }
> = {
  1: {
    border: '#EAB308',
    icon: '#EAB308',
    trophyTileLight: 'rgba(234, 179, 8, 0.28)',
    trophyTileDark: 'rgba(234, 179, 8, 0.38)',
    bgLight: 'rgba(234, 179, 8, 0.14)',
    bgDark: 'rgba(234, 179, 8, 0.22)',
    fgLight: '#A16207',
    fgDark: '#FDE047',
  },
  2: {
    border: '#B0BAC8',
    icon: '#B0BAC8',
    trophyTileLight: 'rgba(176, 186, 200, 0.32)',
    trophyTileDark: 'rgba(176, 186, 200, 0.38)',
    bgLight: 'rgba(176, 186, 200, 0.16)',
    bgDark: 'rgba(176, 186, 200, 0.22)',
    fgLight: '#5C6570',
    fgDark: '#E4E9F0',
  },
  3: {
    border: '#9E5A2A',
    icon: '#9E5A2A',
    trophyTileLight: 'rgba(158, 90, 42, 0.22)',
    trophyTileDark: 'rgba(158, 90, 42, 0.34)',
    bgLight: 'rgba(158, 90, 42, 0.12)',
    bgDark: 'rgba(158, 90, 42, 0.22)',
    fgLight: '#6B3A14',
    fgDark: '#F0C49A',
  },
};

export function leaderboardRankBorderColor(rank: LeaderboardRank): string {
  return PALETTES[rank].border;
}

type LeaderboardRankPillProps = {
  rank: LeaderboardRank;
  /** `badge` — podium-style tile for profile cards and media heroes. */
  variant?: 'pill' | 'badge';
  /** Semi-transparent backdrop for badges on photos/videos. */
  overlay?: boolean;
};

/** Trophy + “#rank” for global leaderboard podium (top 3). */
export function LeaderboardRankPill({
  rank,
  variant = 'pill',
  overlay = false,
}: LeaderboardRankPillProps) {
  const { isDark } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const p = PALETTES[rank];
  const bg = overlay
    ? isDark
      ? 'rgba(16,16,24,0.78)'
      : 'rgba(255,255,255,0.94)'
    : isDark
      ? p.bgDark
      : p.bgLight;
  const fg = isDark ? p.fgDark : p.fgLight;

  const isBadge = variant === 'badge';

  return (
    <TouchableOpacity
      onPress={() => navigation.navigate('Leaderboard')}
      activeOpacity={0.75}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      style={[
        isBadge ? styles.badge : styles.pill,
        { backgroundColor: bg },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Top ${rank} on leaderboard`}
    >
      <Text style={[isBadge ? styles.badgeRankText : styles.pillText, { color: fg }]}>
        #{rank}
      </Text>
    </TouchableOpacity>
  );
}

/** Shared row for “surprised” + leaderboard tags above question content. */
export function PostTagsRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.tagsRow}>{children}</View>;
}

const styles = StyleSheet.create({
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    marginBottom: Spacing.xs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  pillText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  badgeRankText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
