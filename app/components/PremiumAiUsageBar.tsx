import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import {
  formatBillableUsd,
  formatUsagePercent,
  getPremiumAiUsageStatus,
  percentOfMonthlyLimit,
  premiumAiUsageStatusLabel,
} from '../constants/premiumAiUsage';
import type { PremiumAiBillableUsage, PremiumAiModelBillableRow } from '../types/database';
import { AI_MODEL_ORDER, getAnswerModelLabel, getModelAccent } from '../types/models';
import type { AiModelName } from '../types/models';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

type UsageBarSize = 'compact' | 'large';

type PremiumAiUsageBarProps = {
  usage: PremiumAiBillableUsage | null;
  loading?: boolean;
  /** AI usage page: expanded breakdown, large hero layout. */
  showDetail?: boolean;
};

function sortModelRows(rows: PremiumAiModelBillableRow[]): PremiumAiModelBillableRow[] {
  return [...rows].sort((a, b) => {
    const ai = AI_MODEL_ORDER.indexOf(a.app_model as AiModelName);
    const bi = AI_MODEL_ORDER.indexOf(b.app_model as AiModelName);
    const aRank = ai >= 0 ? ai : AI_MODEL_ORDER.length;
    const bRank = bi >= 0 ? bi : AI_MODEL_ORDER.length;
    return aRank - bRank;
  });
}

function UsageMeter({
  percent,
  color,
  trackColor,
  height,
}: {
  percent: number;
  color: string;
  trackColor: string;
  height: number;
}) {
  const width = `${Math.min(100, Math.max(0, percent))}%`;
  return (
    <View style={[styles.meterTrack, { backgroundColor: trackColor, height, borderRadius: height }]}>
      <View style={[styles.meterFill, { width, backgroundColor: color, borderRadius: height }]} />
    </View>
  );
}

function SourceUsageSection({
  title,
  icon,
  billableUsd,
  models,
  colors,
  isDark,
  statusColor,
  size,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  billableUsd: number;
  models: PremiumAiModelBillableRow[];
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
  statusColor: string;
  size: UsageBarSize;
}) {
  const large = size === 'large';
  const percent = percentOfMonthlyLimit(billableUsd);
  const trackColor = isDark ? 'rgba(255,255,255,0.08)' : `${colors.primary}14`;

  return (
    <View
      style={[
        styles.sourceBlock,
        large ? styles.sourceBlockLarge : null,
        large
          ? { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(108,92,231,0.06)' }
          : null,
      ]}
    >
      <View style={styles.sourceHeader}>
        <View style={styles.sourceTitleRow}>
          <View
            style={[
              styles.sourceIconWrap,
              large ? styles.sourceIconWrapLarge : null,
              { backgroundColor: `${statusColor}${large ? '22' : '18'}` },
            ]}
          >
            <Ionicons name={icon} size={large ? 22 : 13} color={statusColor} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={[
                styles.sourceTitle,
                large ? styles.sourceTitleLarge : null,
                { color: colors.text },
              ]}
            >
              {title}
            </Text>
            {large ? (
              <Text style={[styles.sourceAmount, { color: colors.textSecondary }]}>
                {formatBillableUsd(billableUsd)}
              </Text>
            ) : null}
          </View>
        </View>
        <Text
          style={[
            styles.sourcePercent,
            large ? styles.sourcePercentLarge : null,
            { color: large ? statusColor : colors.textSecondary },
          ]}
        >
          {formatUsagePercent(percent)}
        </Text>
      </View>

      <UsageMeter
        percent={percent}
        color={statusColor}
        trackColor={trackColor}
        height={large ? 12 : 5}
      />

      {models.length > 0 ? (
        <View style={[styles.modelList, large ? styles.modelListLarge : null]}>
          {models.map((row) => {
            const modelPercent = percentOfMonthlyLimit(row.billable_usd);
            const modelKey = row.app_model as AiModelName;
            const accent =
              row.app_model !== 'unknown' ? getModelAccent(modelKey, colors) : colors.textTertiary;
            const label =
              row.app_model === 'unknown' ? 'Unknown' : getAnswerModelLabel(modelKey);

            return (
              <View key={`${row.source}-${row.app_model}`} style={[styles.modelRow, large ? styles.modelRowLarge : null]}>
                <View style={styles.modelLabelRow}>
                  <View
                    style={[
                      styles.modelDot,
                      large ? styles.modelDotLarge : null,
                      { backgroundColor: accent },
                    ]}
                  />
                  <Text
                    style={[
                      styles.modelName,
                      large ? styles.modelNameLarge : null,
                      { color: colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                  <Text
                    style={[
                      styles.modelPercent,
                      large ? styles.modelPercentLarge : null,
                      { color: colors.text },
                    ]}
                  >
                    {formatUsagePercent(modelPercent)}
                  </Text>
                </View>
                <UsageMeter
                  percent={modelPercent}
                  color={accent}
                  trackColor={trackColor}
                  height={large ? 8 : 3}
                />
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={[styles.emptySource, large ? styles.emptySourceLarge : null, { color: colors.textTertiary }]}>
          No usage yet
        </Text>
      )}
    </View>
  );
}

function UsageBreakdownBody({
  aiStudioBillableUsd,
  smartFeedBillableUsd,
  aiStudioModels,
  smartFeedModels,
  colors,
  isDark,
  statusColor,
  size,
}: {
  aiStudioBillableUsd: number;
  smartFeedBillableUsd: number;
  aiStudioModels: PremiumAiModelBillableRow[];
  smartFeedModels: PremiumAiModelBillableRow[];
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
  statusColor: string;
  size: UsageBarSize;
}) {
  const large = size === 'large';

  return (
    <View style={[styles.dropdownBody, large ? styles.dropdownBodyLarge : null]}>
      <SourceUsageSection
        title="AI Studio"
        icon="chatbubbles-outline"
        billableUsd={aiStudioBillableUsd}
        models={aiStudioModels}
        colors={colors}
        isDark={isDark}
        statusColor={statusColor}
        size={size}
      />

      <View style={[styles.sectionDivider, large ? styles.sectionDividerLarge : null, { backgroundColor: colors.borderLight }]} />

      <SourceUsageSection
        title="Smart Feed"
        icon="layers-outline"
        billableUsd={smartFeedBillableUsd}
        models={smartFeedModels}
        colors={colors}
        isDark={isDark}
        statusColor={statusColor}
        size={size}
      />
    </View>
  );
}

function UsageBreakdownDropdown({
  expanded,
  onToggle,
  aiStudioBillableUsd,
  smartFeedBillableUsd,
  aiStudioModels,
  smartFeedModels,
  colors,
  isDark,
  statusColor,
}: {
  expanded: boolean;
  onToggle: () => void;
  aiStudioBillableUsd: number;
  smartFeedBillableUsd: number;
  aiStudioModels: PremiumAiModelBillableRow[];
  smartFeedModels: PremiumAiModelBillableRow[];
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
  statusColor: string;
}) {
  const aiStudioPercent = formatUsagePercent(percentOfMonthlyLimit(aiStudioBillableUsd));
  const smartFeedPercent = formatUsagePercent(percentOfMonthlyLimit(smartFeedBillableUsd));

  return (
    <View style={styles.dropdownWrap}>
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [
          styles.dropdownHeader,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : `${colors.primary}08`,
            borderColor: expanded ? `${statusColor}33` : colors.borderLight,
          },
          pressed && styles.sourceHeaderPressed,
        ]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel="AI Studio and Smart Feed usage breakdown"
      >
        <View style={styles.dropdownHeaderMain}>
          <View style={[styles.sourceIconWrap, { backgroundColor: `${statusColor}18` }]}>
            <Ionicons name="pie-chart-outline" size={13} color={statusColor} />
          </View>
          <View style={styles.dropdownHeaderText}>
            <Text style={[styles.dropdownTitle, { color: colors.text }]}>Usage breakdown</Text>
            <Text style={[styles.dropdownSubtitle, { color: colors.textTertiary }]} numberOfLines={1}>
              AI Studio {aiStudioPercent} · Smart Feed {smartFeedPercent}
            </Text>
          </View>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={colors.textTertiary}
        />
      </Pressable>

      {expanded ? (
        <UsageBreakdownBody
          aiStudioBillableUsd={aiStudioBillableUsd}
          smartFeedBillableUsd={smartFeedBillableUsd}
          aiStudioModels={aiStudioModels}
          smartFeedModels={smartFeedModels}
          colors={colors}
          isDark={isDark}
          statusColor={statusColor}
          size="compact"
        />
      ) : null}
    </View>
  );
}

export function PremiumAiUsageBar({ usage, loading, showDetail = false }: PremiumAiUsageBarProps) {
  const { colors, isDark } = useTheme();
  const [breakdownOpen, setBreakdownOpen] = useState(showDetail);
  const size: UsageBarSize = showDetail ? 'large' : 'compact';
  const large = size === 'large';

  const aiStudioModels = useMemo(
    () => sortModelRows((usage?.model_breakdown ?? []).filter((row) => row.source === 'chat')),
    [usage?.model_breakdown],
  );
  const smartFeedModels = useMemo(
    () => sortModelRows((usage?.model_breakdown ?? []).filter((row) => row.source === 'smartfeed')),
    [usage?.model_breakdown],
  );

  if (loading && !usage) {
    return (
      <View
        style={[
          styles.card,
          large ? styles.cardLarge : null,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.surface,
            borderColor: colors.borderLight,
          },
        ]}
      >
        <ActivityIndicator size={large ? 'large' : 'small'} color={colors.primary} />
      </View>
    );
  }

  if (!usage) return null;

  const percent = Math.min(100, Math.max(0, usage.percent_used));
  const status = getPremiumAiUsageStatus(percent, usage.is_exhausted);
  const statusColor =
    status === 'exhausted' ? colors.error : status === 'warning' ? colors.warning : colors.primary;
  const trackColor = isDark ? 'rgba(255,255,255,0.1)' : `${colors.primary}16`;
  const statusLabel = premiumAiUsageStatusLabel(status);

  return (
    <View
      style={[
        styles.card,
        large ? styles.cardLarge : null,
        {
          backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.surface,
          borderColor: status === 'exhausted' ? `${colors.error}44` : `${colors.primary}28`,
        },
        large
          ? Platform.select({
              ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 12 },
                shadowOpacity: isDark ? 0.35 : 0.08,
                shadowRadius: 24,
              },
              default: { elevation: 4 },
            })
          : null,
      ]}
    >
      <View
        style={[
          styles.cardGlow,
          large ? styles.cardGlowLarge : null,
          { backgroundColor: statusColor },
        ]}
        pointerEvents="none"
      />

      {large ? (
        <View style={styles.heroBlock}>
          <View style={[styles.heroBadge, { backgroundColor: `${statusColor}20` }]}>
            <Ionicons name="sparkles" size={28} color={statusColor} />
          </View>
          <Text style={[styles.heroTitle, { color: colors.text }]}>Pro AI</Text>
          <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>This month</Text>

          <View style={[styles.statusChip, { backgroundColor: `${statusColor}18`, borderColor: `${statusColor}44` }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusChipText, { color: statusColor }]}>{statusLabel}</Text>
          </View>

          <Text style={[styles.heroPercent, { color: statusColor }]}>{formatUsagePercent(percent)}</Text>
          <Text style={[styles.heroUsedLabel, { color: colors.textTertiary }]}>USED</Text>

          <UsageMeter percent={percent} color={statusColor} trackColor={trackColor} height={20} />

          <Text style={[styles.heroAmountRow, { color: colors.text }]}>
            {formatBillableUsd(usage.billable_used_usd)}
            <Text style={{ color: colors.textTertiary }}> / {formatBillableUsd(usage.billable_limit_usd)}</Text>
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.mainHeader}>
            <View style={styles.mainTitleBlock}>
              <View style={[styles.mainBadge, { backgroundColor: `${statusColor}18` }]}>
                <Ionicons name="sparkles" size={14} color={statusColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.mainTitle, { color: colors.text }]}>Pro AI</Text>
                <Text style={[styles.mainSubtitle, { color: colors.textTertiary }]}>This month</Text>
              </View>
            </View>

            <View style={styles.mainPercentBlock}>
              <Text style={[styles.mainPercent, { color: statusColor }]}>{formatUsagePercent(percent)}</Text>
              <Text style={[styles.usedLabel, { color: colors.textTertiary }]}>USED</Text>
            </View>
          </View>

          <UsageMeter percent={percent} color={statusColor} trackColor={trackColor} height={8} />
        </>
      )}

      {!showDetail && status === 'exhausted' ? (
        <Text style={[styles.notice, { color: colors.error }]}>
          AI Studio and Smart Feed AI are paused until next month.
        </Text>
      ) : !showDetail && status === 'warning' ? (
        <Text style={[styles.notice, { color: colors.warning }]}>
          You are close to your monthly Pro AI limit.
        </Text>
      ) : null}

      {showDetail ? (
        <UsageBreakdownBody
          aiStudioBillableUsd={usage.ai_studio_billable_usd}
          smartFeedBillableUsd={usage.smartfeed_billable_usd}
          aiStudioModels={aiStudioModels}
          smartFeedModels={smartFeedModels}
          colors={colors}
          isDark={isDark}
          statusColor={statusColor}
          size={size}
        />
      ) : (
        <UsageBreakdownDropdown
          expanded={breakdownOpen}
          onToggle={() => setBreakdownOpen((open) => !open)}
          aiStudioBillableUsd={usage.ai_studio_billable_usd}
          smartFeedBillableUsd={usage.smartfeed_billable_usd}
          aiStudioModels={aiStudioModels}
          smartFeedModels={smartFeedModels}
          colors={colors}
          isDark={isDark}
          statusColor={statusColor}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
    overflow: 'hidden',
  },
  cardLarge: {
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    gap: Spacing.lg,
    minHeight: 420,
  },
  cardGlow: {
    position: 'absolute',
    top: -36,
    right: -24,
    width: 96,
    height: 96,
    borderRadius: 48,
    opacity: 0.08,
  },
  cardGlowLarge: {
    top: -80,
    right: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    opacity: 0.12,
  },
  heroBlock: {
    alignItems: 'center',
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    gap: Spacing.xs,
  },
  heroBadge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  heroTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  heroSubtitle: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginBottom: Spacing.sm,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.sm,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusChipText: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  heroPercent: {
    fontSize: 56,
    fontWeight: '900',
    letterSpacing: -2,
    lineHeight: 60,
    marginTop: Spacing.xs,
  },
  heroUsedLabel: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: Spacing.md,
  },
  heroAmountRow: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    marginTop: Spacing.md,
    letterSpacing: -0.2,
  },
  mainHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  mainTitleBlock: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minWidth: 0,
  },
  mainBadge: {
    width: 30,
    height: 30,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mainTitle: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  mainSubtitle: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    marginTop: 1,
  },
  mainPercentBlock: {
    alignItems: 'flex-end',
    gap: 4,
  },
  mainPercent: {
    fontSize: FontSize.xl,
    fontWeight: '900',
    letterSpacing: -0.6,
    lineHeight: 24,
  },
  usedLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  meterTrack: {
    width: '100%',
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
  },
  notice: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    lineHeight: 16,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  sectionDividerLarge: {
    marginVertical: Spacing.sm,
  },
  dropdownWrap: {
    gap: Spacing.sm,
  },
  dropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dropdownHeaderMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minWidth: 0,
  },
  dropdownHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  dropdownTitle: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  dropdownSubtitle: {
    fontSize: 10,
    fontWeight: '600',
  },
  dropdownBody: {
    gap: Spacing.sm,
    paddingTop: 2,
  },
  dropdownBodyLarge: {
    gap: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  sourceBlock: {
    gap: 7,
  },
  sourceBlockLarge: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
  },
  sourceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sourceHeaderPressed: {
    opacity: 0.72,
  },
  sourceTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  sourceIconWrap: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceIconWrapLarge: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.lg,
  },
  sourceTitle: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.15,
    flex: 1,
  },
  sourceTitleLarge: {
    fontSize: FontSize.lg,
    letterSpacing: -0.2,
  },
  sourceAmount: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginTop: 2,
  },
  sourcePercent: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  sourcePercentLarge: {
    fontSize: FontSize.xxl,
    fontWeight: '900',
    letterSpacing: -0.8,
  },
  modelList: {
    gap: 8,
    marginTop: 2,
  },
  modelListLarge: {
    gap: Spacing.md,
    marginTop: Spacing.sm,
  },
  modelRow: {
    gap: 4,
  },
  modelRowLarge: {
    gap: 6,
  },
  modelLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modelDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  modelDotLarge: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  modelName: {
    flex: 1,
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  modelNameLarge: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  modelPercent: {
    fontSize: FontSize.xs,
    fontWeight: '800',
  },
  modelPercentLarge: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  emptySource: {
    fontSize: FontSize.xs,
    fontStyle: 'italic',
  },
  emptySourceLarge: {
    fontSize: FontSize.sm,
  },
});
