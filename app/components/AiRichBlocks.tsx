import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  AiCalloutData,
  AiCalloutTone,
  AiChecklistItem,
  AiExpandableSectionItem,
  AiStatItem,
} from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

/* ── Expandable / Accordion Sections ──────────────────────────────────────── */

type AiExpandableBlockProps = {
  items: AiExpandableSectionItem[];
  isDark: boolean;
  colors: ThemeColors;
  renderContent: (content: string) => React.ReactNode;
};

function ExpandableAccordionItem({
  item,
  isDark,
  colors,
  renderContent,
}: {
  item: AiExpandableSectionItem;
  isDark: boolean;
  colors: ThemeColors;
  renderContent: (content: string) => React.ReactNode;
}) {
  const [open, setOpen] = useState(Boolean(item.defaultOpen));
  const bg = isDark ? 'rgba(255,255,255,0.05)' : colors.surface;
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;

  return (
    <View style={[styles.accordionCard, { backgroundColor: bg, borderColor }]}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        style={({ pressed }) => [styles.accordionHeader, { opacity: pressed ? 0.78 : 1 }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={item.title}
      >
        <Text style={[styles.accordionTitle, { color: colors.text }]} numberOfLines={2}>
          {item.title}
        </Text>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={17}
          color={colors.textSecondary}
        />
      </Pressable>
      {open ? (
        <View
          style={[
            styles.accordionBody,
            { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight },
          ]}
        >
          {renderContent(item.content)}
        </View>
      ) : null}
    </View>
  );
}

export function AiExpandableBlock({
  items,
  isDark,
  colors,
  renderContent,
}: AiExpandableBlockProps) {
  if (items.length === 0) return null;
  return (
    <View style={styles.accordionStack}>
      {items.map((item, idx) => (
        <ExpandableAccordionItem
          key={`${item.title}-${idx}`}
          item={item}
          isDark={isDark}
          colors={colors}
          renderContent={renderContent}
        />
      ))}
    </View>
  );
}

/* ── Callout / Alert Banner ───────────────────────────────────────────────── */

const CALLOUT_META: Record<
  AiCalloutTone,
  { icon: keyof typeof Ionicons.glyphMap; label: string; accent: string }
> = {
  info: { icon: 'information-circle-outline', label: 'Note', accent: '#3B82F6' },
  tip: { icon: 'bulb-outline', label: 'Tip', accent: '#10B981' },
  important: { icon: 'sparkles-outline', label: 'Important', accent: '#8B5CF6' },
  warning: { icon: 'warning-outline', label: 'Warning', accent: '#F59E0B' },
  caution: { icon: 'alert-circle-outline', label: 'Caution', accent: '#EF4444' },
};

export function AiCalloutCard({
  callout,
  isDark,
  colors,
  renderContent,
}: {
  callout: AiCalloutData;
  isDark: boolean;
  colors: ThemeColors;
  renderContent?: (content: string) => React.ReactNode;
}) {
  const meta = CALLOUT_META[callout.tone] ?? CALLOUT_META.info;
  const bg = meta.accent + (isDark ? '1C' : '12');
  const border = meta.accent + (isDark ? '44' : '36');

  return (
    <View
      style={[
        styles.calloutCard,
        {
          backgroundColor: bg,
          borderColor: border,
          borderLeftColor: meta.accent,
        },
      ]}
    >
      <View style={styles.calloutHeader}>
        <Ionicons name={meta.icon} size={15} color={meta.accent} />
        <Text style={[styles.calloutTitle, { color: meta.accent }]}>
          {callout.title || meta.label}
        </Text>
      </View>
      {renderContent ? (
        renderContent(callout.content)
      ) : (
        <Text style={[styles.calloutBody, { color: colors.text }]}>{callout.content}</Text>
      )}
    </View>
  );
}

/* ── KPI / Metric Stat Grid ───────────────────────────────────────────────── */

export function AiStatsGrid({
  items,
  isDark,
  colors,
}: {
  items: AiStatItem[];
  isDark: boolean;
  colors: ThemeColors;
}) {
  if (items.length === 0) return null;
  const bg = isDark ? 'rgba(255,255,255,0.05)' : colors.surface;
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;

  return (
    <View style={styles.statsGrid}>
      {items.map((item, idx) => {
        const trendColor =
          item.trend === 'up'
            ? colors.success
            : item.trend === 'down'
              ? colors.error
              : colors.textTertiary;
        const trendIcon: keyof typeof Ionicons.glyphMap | null =
          item.trend === 'up'
            ? 'trending-up-outline'
            : item.trend === 'down'
              ? 'trending-down-outline'
              : null;

        return (
          <View
            key={`${item.label}-${idx}`}
            style={[
              styles.statCard,
              items.length === 1 && styles.statCardFull,
              { backgroundColor: bg, borderColor },
            ]}
          >
            <Text style={[styles.statLabel, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.label}
            </Text>
            <Text style={[styles.statValue, { color: colors.text }]} numberOfLines={1}>
              {item.value}
            </Text>
            {item.change ? (
              <View style={styles.statChangeRow}>
                {trendIcon ? <Ionicons name={trendIcon} size={12} color={trendColor} /> : null}
                <Text style={[styles.statChange, { color: trendColor }]} numberOfLines={1}>
                  {item.change}
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/* ── Interactive Checklist ────────────────────────────────────────────────── */

export function AiChecklistCard({
  items,
  isDark,
  colors,
}: {
  items: AiChecklistItem[];
  isDark: boolean;
  colors: ThemeColors;
}) {
  const { fontScale } = useWindowDimensions();
  const effectiveScale = Math.max(0.85, Math.min(fontScale || 1, 1.45));
  const checkLineSlotHeight = Math.round(21 * effectiveScale);
  const checkboxSize = Math.round(18 * Math.min(effectiveScale, 1.25));
  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() => {
    const init: Record<number, boolean> = {};
    items.forEach((item, idx) => {
      init[idx] = item.checked;
    });
    return init;
  });

  if (items.length === 0) return null;

  const toggle = (idx: number) => {
    setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <View style={styles.checklistWrap}>
      {items.map((item, idx) => {
        const checked = checkedMap[idx] ?? item.checked;
        return (
          <Pressable
            key={`chk-${idx}`}
            onPress={() => toggle(idx)}
            style={({ pressed }) => [styles.checkRow, { opacity: pressed ? 0.78 : 1 }]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel={item.text}
          >
            <View style={[styles.checkboxSlot, { height: checkLineSlotHeight }]}>
              <View
                style={[
                  styles.checkbox,
                  {
                    width: checkboxSize,
                    height: checkboxSize,
                    backgroundColor: checked ? colors.primary : 'transparent',
                    borderColor: checked
                      ? colors.primary
                      : isDark
                        ? 'rgba(255,255,255,0.32)'
                        : colors.border,
                  },
                ]}
              >
                {checked ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
              </View>
            </View>
            <Text
              style={[
                styles.checkText,
                {
                  color: checked ? colors.textTertiary : colors.text,
                  textDecorationLine: checked ? 'line-through' : 'none',
                },
              ]}
            >
              {item.text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  accordionStack: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    gap: Spacing.xs + 2,
  },
  accordionCard: {
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 3,
  },
  accordionTitle: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  accordionBody: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  calloutCard: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: 4,
  },
  calloutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calloutTitle: {
    fontSize: FontSize.xs + 1,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  calloutBody: {
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 120,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: 2,
  },
  statCardFull: {
    flexBasis: '100%',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  statValue: {
    fontSize: FontSize.lg + 1,
    fontWeight: '800',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  statChangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 1,
  },
  statChange: {
    fontSize: 11,
    fontWeight: '700',
  },
  checklistWrap: {
    marginTop: Spacing.xs + 2,
    marginBottom: Spacing.xs,
    gap: 7,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  checkboxSlot: {
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  checkbox: {
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkText: {
    flex: 1,
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
});
