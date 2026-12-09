import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AI_MODEL_TIER_ORDER,
  AI_MODEL_TIER_META,
  type AiModelTier,
} from '../constants/aiModelTier';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiModelTierSelectorProps = {
  tier: AiModelTier;
  onTierChange: (tier: AiModelTier) => void;
  isPremium: boolean;
  isDark: boolean;
  colors: ThemeColors;
  onUpgradePress?: () => void;
  compact?: boolean;
  hideIcons?: boolean;
};

export function AiModelTierSelector({
  tier,
  onTierChange,
  isPremium,
  isDark,
  colors,
  onUpgradePress,
  compact = false,
  hideIcons = false,
}: AiModelTierSelectorProps) {
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View style={styles.labelRow}>
        <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Model version</Text>
      </View>

      <View
        style={[
          styles.segmented,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.borderLight,
            borderColor: isDark ? 'rgba(255,255,255,0.08)' : colors.border,
          },
        ]}
      >
        {AI_MODEL_TIER_ORDER.map((option) => {
          const meta = AI_MODEL_TIER_META[option];
          const selected = tier === option;
          const locked = option === 'latest' && !isPremium;

          return (
            <TouchableOpacity
              key={option}
              style={[
                styles.segment,
                selected && {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : colors.surfaceElevated,
                  shadowColor: '#000',
                  shadowOpacity: isDark ? 0.22 : 0.08,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 2 },
                  elevation: 2,
                },
              ]}
              activeOpacity={0.85}
              onPress={() => {
                if (locked) {
                  onUpgradePress?.();
                  return;
                }
                onTierChange(option);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: locked }}
              accessibilityLabel={`${meta.title}. ${meta.subtitle}`}
            >
              {!hideIcons || option === 'latest' ? (
                <View style={styles.segmentTop}>
                  {!hideIcons ? (
                    <Ionicons
                      name={meta.icon}
                      size={15}
                      color={selected ? colors.primary : colors.textSecondary}
                    />
                  ) : null}
                  {option === 'latest' ? (
                    <View style={styles.proBadge}>
                      <Text style={[styles.proBadgeText, { color: colors.primary }]}>Pro</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <Text
                style={[
                  styles.segmentTitle,
                  { color: selected ? colors.text : colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {meta.title}
              </Text>
              {!compact ? (
                <Text
                  style={[styles.segmentSubtitle, { color: colors.textTertiary }]}
                  numberOfLines={2}
                >
                  {meta.subtitle}
                </Text>
              ) : null}
              {locked && !hideIcons ? (
                <Ionicons
                  name="lock-closed"
                  size={12}
                  color={colors.textTertiary}
                  style={styles.lockIcon}
                />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {!isPremium ? (
        <Text style={[styles.upgradeHint, { color: colors.textTertiary }]}>
          Upgrade to Pro to unlock Latest AI models.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.sm,
  },
  wrapCompact: {
    marginBottom: Spacing.sm,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: 2,
  },
  sectionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    minHeight: 72,
    position: 'relative',
  },
  segmentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  proBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(108,92,231,0.12)',
  },
  proBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  segmentTitle: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  segmentSubtitle: {
    fontSize: FontSize.xs,
    lineHeight: 16,
    marginTop: 2,
  },
  lockIcon: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
  },
  upgradeHint: {
    fontSize: FontSize.xs,
    lineHeight: 16,
    paddingHorizontal: 2,
  },
});
