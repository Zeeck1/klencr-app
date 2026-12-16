import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  SMART_FEED_POST_TYPES,
  SMART_FEED_POST_TYPE_LABEL,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

const SINGULAR_TYPE_LABEL: Record<SmartFeedPostType, string> = {
  text: 'Text',
  photo: 'Photo',
  video: 'Video',
};

const PLURAL_TYPE_LABEL: Record<SmartFeedPostType, string> = {
  text: 'Texts',
  photo: 'Photos',
  video: 'Videos',
};

const TYPE_ICON: Record<SmartFeedPostType, keyof typeof Ionicons.glyphMap> = {
  text: 'document-text-outline',
  photo: 'image-outline',
  video: 'videocam-outline',
};

function labelForType(type: SmartFeedPostType, count: number): string {
  return count === 1 ? SINGULAR_TYPE_LABEL[type] : PLURAL_TYPE_LABEL[type];
}

type ProfileMediaTypeTabsProps = {
  active: SmartFeedPostType;
  counts: Record<SmartFeedPostType, number>;
  onSelect: (type: SmartFeedPostType) => void;
  colors: ThemeColors;
  isDark: boolean;
  /** e.g. "posts" or "collections" for accessibility */
  itemNoun?: string;
  /** 'tabs' (default) renders 3 underline tabs; 'filter' renders a compact filter button + picker. */
  variant?: 'tabs' | 'filter';
};

export function ProfileMediaTypeTabs({
  active,
  counts,
  onSelect,
  colors,
  isDark,
  itemNoun = 'items',
  variant = 'tabs',
}: ProfileMediaTypeTabsProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  if (variant === 'filter') {
    const activeCount = counts[active];
    return (
      <>
        <View style={styles.filterBar}>
          <Text style={[styles.filterSummary, { color: colors.textSecondary }]}>
            {activeCount} {labelForType(active, activeCount)}
          </Text>
          <TouchableOpacity
            style={[
              styles.filterPillBtn,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.border,
              },
            ]}
            onPress={() => setFilterOpen(true)}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityLabel={`Filter ${itemNoun}: ${labelForType(active, activeCount)}`}
          >
            <Ionicons name="funnel-outline" size={14} color={colors.primary} />
            <Text style={[styles.filterPillText, { color: colors.text }]}>
              {PLURAL_TYPE_LABEL[active]}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <Modal
          visible={filterOpen}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setFilterOpen(false)}
        >
          <View style={styles.filterModalRoot}>
            <Pressable
              style={[styles.filterModalBackdrop, { backgroundColor: colors.overlay }]}
              onPress={() => setFilterOpen(false)}
            />
            <View
              style={[
                styles.filterModalCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.borderLight,
                },
              ]}
            >
              <Text style={[styles.filterModalTitle, { color: colors.textSecondary }]}>
                Filter {itemNoun}
              </Text>
              {SMART_FEED_POST_TYPES.map((type, idx) => {
                const selected = active === type;
                const count = counts[type];
                return (
                  <React.Fragment key={type}>
                    {idx > 0 ? (
                      <View style={[styles.filterModalDivider, { backgroundColor: colors.borderLight }]} />
                    ) : null}
                    <TouchableOpacity
                      style={[
                        styles.filterModalRow,
                        selected && {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.primary + '10',
                        },
                      ]}
                      onPress={() => {
                        setFilterOpen(false);
                        onSelect(type);
                      }}
                      activeOpacity={0.72}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected }}
                    >
                      <Ionicons
                        name={TYPE_ICON[type]}
                        size={18}
                        color={selected ? colors.primary : colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.filterModalLabel,
                          { color: selected ? colors.primary : colors.text },
                        ]}
                      >
                        {PLURAL_TYPE_LABEL[type]}
                      </Text>
                      <Text style={[styles.filterModalCount, { color: colors.textSecondary }]}>
                        {count}
                      </Text>
                      {selected ? (
                        <Ionicons name="checkmark" size={18} color={colors.primary} style={{ marginLeft: 6 }} />
                      ) : null}
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        </Modal>
      </>
    );
  }

  return (
    <View style={[styles.bar, { borderBottomColor: colors.borderLight }]}>
      {SMART_FEED_POST_TYPES.map((type) => {
        const selected = active === type;
        const count = counts[type];
        return (
          <TouchableOpacity
            key={type}
            style={styles.tab}
            onPress={() => onSelect(type)}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${count} ${SMART_FEED_POST_TYPE_LABEL[type]} ${itemNoun}`}
          >
            <View style={styles.labelRow}>
              <Text
                style={[
                  styles.count,
                  { color: selected ? colors.primary : colors.textTertiary },
                ]}
              >
                {count}
              </Text>
              <Text
                style={[
                  styles.label,
                  {
                    color: selected ? colors.text : colors.textSecondary,
                    fontWeight: selected ? '700' : '500',
                  },
                ]}
                numberOfLines={1}
              >
                {labelForType(type, count)}
              </Text>
            </View>
            <View
              style={[
                styles.indicator,
                { backgroundColor: selected ? colors.primary : 'transparent' },
              ]}
            />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    width: '100%',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
    marginBottom: Spacing.xs,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    minWidth: 0,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 4,
    paddingBottom: Spacing.sm,
  },
  count: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 13,
    letterSpacing: -0.1,
    flexShrink: 1,
  },
  indicator: {
    width: '58%',
    height: 2,
    borderRadius: 2,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs + 2,
    marginBottom: Spacing.xs,
  },
  filterSummary: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  filterPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterPillText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  filterModalRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
  },
  filterModalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  filterModalCard: {
    width: '100%',
    maxWidth: 300,
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingTop: Spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 12,
  },
  filterModalTitle: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  filterModalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm + 2,
  },
  filterModalDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.md,
  },
  filterModalLabel: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  filterModalCount: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
});
