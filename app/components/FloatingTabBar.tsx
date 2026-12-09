import React, { useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing } from '../constants/theme';

const TAB_ICON: Record<string, { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }> = {
  SmartFeed: { active: 'home', inactive: 'home-outline' },
  AIStudio: { active: 'sparkles', inactive: 'sparkles-outline' },
  Chat: { active: 'chatbubbles', inactive: 'chatbubbles-outline' },
  Notifications: { active: 'notifications', inactive: 'notifications-outline' },
};

const TAB_ACCESSIBILITY_LABEL: Record<string, string> = {
  SmartFeed: 'Smart Feed',
  AIStudio: 'AI Studio',
  Chat: 'Chat',
  Notifications: 'Notifications',
};

const LEFT_TAB_ORDER = ['SmartFeed', 'AIStudio'] as const;
const RIGHT_TAB_ORDER = ['Chat', 'Notifications'] as const;

const TAB_ITEM_MIN_HEIGHT = 40;
const CENTER_BTN_SIZE = 52;

/** Pill + inner padding; center button may extend slightly above the pill. */
export const FLOATING_TAB_BAR_BODY_HEIGHT = 3 + CENTER_BTN_SIZE + 3;

function flattenStyle(style: StyleProp<ViewStyle> | undefined): ViewStyle {
  if (!style) return {};
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((s) => flattenStyle(s)));
  }
  return StyleSheet.flatten(style) ?? {};
}

function TabIconButton({
  routeName,
  focused,
  badge,
  onPress,
  onLongPress,
  a11yLabel,
}: {
  routeName: string;
  focused: boolean;
  badge?: number | string | boolean;
  onPress: () => void;
  onLongPress: () => void;
  a11yLabel: string;
}) {
  const { colors } = useTheme();
  const icons = TAB_ICON[routeName];
  const iconColor = focused ? colors.primary : colors.textTertiary;
  const showBadge = badge !== undefined && badge !== null && badge !== false && badge !== 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      accessibilityLabel={a11yLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.tabItem,
        focused ? { backgroundColor: colors.primary + '18' } : null,
        pressed ? styles.tabItemPressed : null,
      ]}
    >
      <View style={styles.iconWrap}>
        <Ionicons
          name={focused && icons ? icons.active : icons?.inactive ?? 'ellipse-outline'}
          size={22}
          color={iconColor}
        />
        {showBadge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {typeof badge === 'number' && badge > 99 ? '99+' : String(badge)}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const focusedRoute = state.routes[state.index];
  const focusedOptions = descriptors[focusedRoute.key].options;
  const mergedBarStyle = flattenStyle(focusedOptions.tabBarStyle);

  if (mergedBarStyle.display === 'none' || mergedBarStyle.height === 0) {
    return null;
  }

  const outerOpacity = mergedBarStyle.opacity ?? 1;
  const pointerEvents = mergedBarStyle.pointerEvents ?? (outerOpacity === 0 ? 'none' : 'auto');
  const bottomPad = insets.bottom > 0 ? Math.max(insets.bottom - 6, 4) : 2;

  const routeByName = Object.fromEntries(state.routes.map((r) => [r.name, r]));

  const openCreateQuestion = useCallback(() => {
    const parent = navigation.getParent();
    if (parent) {
      parent.navigate('CreateQuestion');
    }
  }, [navigation]);

  const renderTab = (name: string) => {
    const route = routeByName[name];
    if (!route) return null;
    const index = state.routes.indexOf(route);
    const { options } = descriptors[route.key];
    const focused = state.index === index;
    const a11yLabel =
      options.tabBarAccessibilityLabel ??
      TAB_ACCESSIBILITY_LABEL[name] ??
      name;

    const onPress = () => {
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        navigation.navigate(route.name, route.params);
      }
    };

    return (
      <TabIconButton
        key={route.key}
        routeName={name}
        focused={focused}
        badge={options.tabBarBadge}
        onPress={onPress}
        onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
        a11yLabel={String(a11yLabel)}
      />
    );
  };

  return (
    <View
      style={[
        styles.outer,
        {
          paddingBottom: bottomPad,
          opacity: outerOpacity,
          pointerEvents: pointerEvents as 'auto' | 'none' | 'box-none',
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          {
            backgroundColor: colors.tabBarBackground,
            borderColor: colors.borderLight,
            shadowColor: colors.black,
          },
        ]}
      >
        <View style={styles.sideGroup}>
          {LEFT_TAB_ORDER.map(renderTab)}
        </View>

        <Pressable
          onPress={openCreateQuestion}
          accessibilityRole="button"
          accessibilityLabel="Ask a question"
          style={({ pressed }) => [styles.centerSlot, pressed && styles.centerPressed]}
        >
          <View
            style={[
              styles.centerBtn,
              {
                backgroundColor: colors.primary,
                borderColor: colors.tabBarBackground,
                shadowColor: colors.primary,
              },
            ]}
          >
            <Ionicons name="add" size={28} color={colors.white} />
          </View>
        </Pressable>

        <View style={styles.sideGroup}>
          {RIGHT_TAB_ORDER.map(renderTab)}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: 0,
    backgroundColor: 'transparent',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    borderRadius: 9999,
    paddingHorizontal: 4,
    paddingBottom: 3,
    paddingTop: 6,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: TAB_ITEM_MIN_HEIGHT + 9,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.18,
        shadowRadius: 16,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  sideGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    minWidth: 0,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 2,
    borderRadius: 9999,
    minHeight: TAB_ITEM_MIN_HEIGHT,
    maxWidth: 72,
  },
  tabItemPressed: {
    opacity: 0.88,
  },
  iconWrap: {
    position: 'relative',
  },
  centerSlot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 2,
    marginTop: -14,
    minWidth: 64,
  },
  centerPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.96 }],
  },
  centerBtn: {
    width: CENTER_BTN_SIZE,
    height: CENTER_BTN_SIZE,
    borderRadius: CENTER_BTN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.35,
        shadowRadius: 10,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
  },
});
