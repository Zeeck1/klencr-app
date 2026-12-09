import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import {
  SMART_FEED_POST_TYPES,
  SMART_FEED_POST_TYPE_LABEL,
  type SmartFeedPostType,
} from '../lib/smartFeedPostType';
import { Spacing } from '../constants/theme';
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
};

export function ProfileMediaTypeTabs({
  active,
  counts,
  onSelect,
  colors,
  itemNoun = 'items',
}: ProfileMediaTypeTabsProps) {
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
});
