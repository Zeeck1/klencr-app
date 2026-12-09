import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { rewardedAdsGateCopy } from '../constants/rewardedAds';
import { isRewardedAdsAvailable, watchRewardedAd } from '../lib/rewardedAds';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

type RewardedAdsGateModalProps = {
  visible: boolean;
  required: number;
  onComplete: (watched: number) => void;
  onCancel: () => void;
};

export function RewardedAdsGateModal({
  visible,
  required,
  onComplete,
  onCancel,
}: RewardedAdsGateModalProps) {
  const { colors, isDark } = useTheme();
  const [watched, setWatched] = useState(0);
  const [watching, setWatching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setWatched(0);
      setWatching(false);
      setError(null);
    }
  }, [visible, required]);

  useEffect(() => {
    if (visible && watched >= required && required > 0) {
      onComplete(watched);
    }
  }, [visible, watched, required, onComplete]);

  const runNextAd = useCallback(async () => {
    if (watching || watched >= required) return;

    if (!isRewardedAdsAvailable()) {
      setError('Interstitial ads need a development build of the app. Rebuild, then try again.');
      return;
    }

    setWatching(true);
    setError(null);
    try {
      const result = await watchRewardedAd();
      if (result === 'earned') {
        setWatched((prev) => prev + 1);
        setError(null);
      } else if (result === 'dismissed') {
        setError('View the full ad to count toward your upload.');
      } else if (result === 'unavailable') {
        setError('Ads are not available right now. Try again in a moment.');
      } else {
        setError('Could not load the ad. Try again.');
      }
    } finally {
      setWatching(false);
    }
  }, [watching, watched, required]);

  const progress = required > 0 ? watched / required : 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
            },
          ]}
        >
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}18` }]}>
            <Ionicons name="play-circle" size={34} color={colors.primary} />
          </View>

          <Text style={[styles.title, { color: colors.text }]}>View ads to continue</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {rewardedAdsGateCopy(required)}
          </Text>

          <View style={styles.progressBlock}>
            <View style={[styles.progressTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, progress * 100)}%`,
                    backgroundColor: colors.primary,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressLabel, { color: colors.text }]}>
              {watched} / {required} ads viewed
            </Text>
          </View>

          {error ? (
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          ) : null}

          <TouchableOpacity
            style={[
              styles.primaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: watching || watched >= required ? 0.7 : 1,
              },
            ]}
            onPress={() => void runNextAd()}
            disabled={watching || watched >= required}
            activeOpacity={0.9}
          >
            {watching ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="tv-outline" size={20} color={colors.white} />
                <Text style={[styles.primaryBtnText, { color: colors.white }]}>
                  {watched >= required ? 'Done' : `View ad ${watched + 1} of ${required}`}
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={onCancel} disabled={watching} style={styles.cancelBtn}>
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  sheet: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.2,
        shadowRadius: 24,
      },
      default: { elevation: 8 },
    }),
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  body: {
    fontSize: FontSize.sm,
    lineHeight: 21,
    textAlign: 'center',
  },
  progressBlock: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  progressTrack: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 5,
  },
  progressLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorText: {
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: BorderRadius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  primaryBtnText: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  cancelBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  cancelText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
