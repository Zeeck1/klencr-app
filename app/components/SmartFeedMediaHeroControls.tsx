import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SmartFeedGridToggleButton, SMART_FEED_GRID_TOGGLE_INSET } from './SmartFeedGridToggleButton';
import {
  SMART_FEED_MEDIA_OVERLAY,
} from '../lib/smartFeedMediaOverlay';
import { LeaderboardRankPill } from './LeaderboardRankPill';
import type { LeaderboardRank } from '../hooks/useLeaderboardRanks';

type SmartFeedMediaHeroControlsProps = {
  gridActive?: boolean;
  onToggleGrid?: () => void;
  onOpenPostMenu?: () => void;
  onFullView?: () => void;
  showFullView?: boolean;
  leaderboardRank?: LeaderboardRank;
};

export function SmartFeedMediaHeroControls({
  gridActive = false,
  onToggleGrid,
  onOpenPostMenu,
  onFullView,
  showFullView = false,
  leaderboardRank,
}: SmartFeedMediaHeroControlsProps) {
  const overlay = SMART_FEED_MEDIA_OVERLAY;
  const glyphSize = overlay.iconGlyphSize;

  return (
    <>
      <View style={styles.topRow} pointerEvents="box-none">
        <View style={styles.topRowLeft}>
          {onToggleGrid ? (
            <SmartFeedGridToggleButton active={gridActive} onPress={onToggleGrid} variant="media" />
          ) : (
            <View style={styles.iconSpacer} />
          )}
          {leaderboardRank ? (
            <LeaderboardRankPill rank={leaderboardRank} variant="badge" overlay />
          ) : null}
        </View>
        {onOpenPostMenu ? (
          <TouchableOpacity
            style={styles.iconButton}
            onPress={onOpenPostMenu}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Post options"
          >
            <Ionicons name="ellipsis-horizontal" size={glyphSize} color={overlay.iconColor} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.bottomRow} pointerEvents="box-none">
        <View style={styles.visionPill}>
          <Ionicons name="eye-outline" size={overlay.visionGlyphSize} color={overlay.iconColor} />
          <Text style={[styles.visionLabel, { color: overlay.iconColor, fontSize: overlay.visionFontSize }]}>
            AI Vision
          </Text>
        </View>

        {showFullView && onFullView ? (
          <TouchableOpacity
            style={styles.iconButton}
            onPress={onFullView}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="View full image"
          >
            <Ionicons name="expand-outline" size={glyphSize} color={overlay.iconColor} />
          </TouchableOpacity>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topRow: {
    position: 'absolute',
    top: SMART_FEED_GRID_TOGGLE_INSET,
    left: SMART_FEED_GRID_TOGGLE_INSET,
    right: SMART_FEED_GRID_TOGGLE_INSET,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    zIndex: 5,
  },
  topRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    flexWrap: 'wrap',
    maxWidth: '72%',
  },
  bottomRow: {
    position: 'absolute',
    left: SMART_FEED_GRID_TOGGLE_INSET,
    right: SMART_FEED_GRID_TOGGLE_INSET,
    bottom: SMART_FEED_GRID_TOGGLE_INSET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 5,
  },
  iconButton: {
    width: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    height: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    borderRadius: SMART_FEED_MEDIA_OVERLAY.iconButtonSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: {
    width: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
    height: SMART_FEED_MEDIA_OVERLAY.iconButtonSize,
  },
  visionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  visionLabel: {
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
