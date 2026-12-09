import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  StyleSheet,
  Pressable,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { ProfileCoverMedia } from '../lib/profileCoverMedia';
import { useSubscription } from '../hooks/useSubscription';
import { PremiumBlueMark } from './PremiumBlueMark';
import { PremiumUpgradeModal } from './PremiumUpgradeModal';
import { PremiumAiUsageBar } from './PremiumAiUsageBar';
import { usePremiumAiUsage } from '../hooks/usePremiumAiUsage';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { APP_PREMIUM_NAME } from '../constants/appBranding';
import { SocialLabels } from '../constants/socialLabels';
import { PREMIUM_PRICE_MONTHLY, PREMIUM_TIER_LIMIT } from '../types/models';

const DRAWER_WIDTH = 280;
const ANIMATION_MS = 260;

type MenuItem = {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  danger?: boolean;
};

type SmartFeedProfileDrawerProps = {
  visible: boolean;
  onClose: () => void;
  onOpenProfile: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onOpenSaved: () => void;
  onOpenInsights: () => void;
};

export function SmartFeedProfileDrawer({
  visible,
  onClose,
  onOpenProfile,
  onOpenLeaderboard,
  onOpenSettings,
  onOpenSaved,
  onOpenInsights,
}: SmartFeedProfileDrawerProps) {
  const { colors, isDark } = useTheme();
  const { user, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const { isPremium, loading: subLoading, subscribe } = useSubscription(user?.is_premium ?? false);
  const {
    usage: premiumAiUsage,
    loading: premiumAiUsageLoading,
    refresh: refreshPremiumAiUsage,
  } = usePremiumAiUsage(isPremium);
  const slideX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(slideX, {
          toValue: 0,
          useNativeDriver: true,
          speed: 18,
          bounciness: 2,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: ANIMATION_MS,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideX, {
          toValue: -DRAWER_WIDTH,
          duration: ANIMATION_MS - 40,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: ANIMATION_MS - 40,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, slideX, backdropOpacity]);

  useEffect(() => {
    if (visible && isPremium) void refreshPremiumAiUsage();
  }, [visible, isPremium, refreshPremiumAiUsage]);

  const handleSignOut = useCallback(async () => {
    onClose();
    await signOut();
  }, [signOut, onClose]);

  const wrap = useCallback(
    (fn: () => void) => () => { onClose(); setTimeout(fn, 140); },
    [onClose],
  );

  const menuItems: MenuItem[] = [
    { key: 'profile', icon: 'person-circle-outline', label: 'Profile', onPress: wrap(onOpenProfile) },
    { key: 'insights', icon: 'analytics-outline', label: 'Insights', onPress: wrap(onOpenInsights) },
    { key: 'leaderboard', icon: 'trophy-outline', label: 'Leaderboard', onPress: wrap(onOpenLeaderboard) },
    { key: 'settings', icon: 'settings-outline', label: 'Settings', onPress: wrap(onOpenSettings) },
    { key: 'saved', icon: 'bookmark-outline', label: SocialLabels.collectionsTab, onPress: wrap(onOpenSaved) },
  ];

  const displayName = user?.display_name ?? 'You';
  const initial = displayName[0]?.toUpperCase() ?? '?';

  if (!visible && Platform.OS === 'android') return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      {/* Backdrop */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents={visible ? 'auto' : 'none'}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.52)' }]} onPress={onClose} />
      </Animated.View>

      {/* Drawer panel */}
      <Animated.View
        style={[
          styles.drawer,
          {
            transform: [{ translateX: slideX }],
            paddingTop: insets.top + Spacing.md,
            paddingBottom: Math.max(insets.bottom, Spacing.xl),
            backgroundColor: isDark ? colors.surface : colors.surfaceElevated,
            borderRightColor: colors.borderLight,
            shadowColor: isDark ? '#000' : colors.primary,
          },
        ]}
      >
        {/* Decorative glow accent */}
        <View style={[styles.accentGlow, { backgroundColor: colors.primary }]} pointerEvents="none" />

        {/* Profile header */}
        <TouchableOpacity
          style={styles.profileHeader}
          onPress={wrap(onOpenProfile)}
          activeOpacity={0.8}
        >
          <View style={styles.avatarFrame}>
            {user?.avatar_url ? (
              <ProfileCoverMedia
                uri={user.avatar_url}
                style={styles.avatarImage}
                paused={!visible}
                accessibilityLabel={`${displayName} profile photo`}
              />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: colors.primary }]}>
                <Text style={[styles.avatarInitial, { color: colors.white }]}>{initial}</Text>
              </View>
            )}
          </View>
          <View style={styles.profileInfo}>
            <View style={styles.nameRow}>
              <Text style={[styles.displayName, { color: colors.text }]} numberOfLines={1}>
                {displayName}
              </Text>
              {user?.is_premium ? <PremiumBlueMark size={15} /> : null}
            </View>
            <Text style={[styles.profileSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {user?.is_premium ? APP_PREMIUM_NAME : 'View profile →'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Divider */}
        <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

        {isPremium ? (
          <View style={styles.usageCardWrap}>
            <PremiumAiUsageBar usage={premiumAiUsage} loading={premiumAiUsageLoading} />
          </View>
        ) : null}

        {/* Menu items */}
        <ScrollView
          style={styles.menuScroll}
          contentContainerStyle={styles.menuContent}
          showsVerticalScrollIndicator={false}
        >
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={[
                styles.menuItem,
                { backgroundColor: item.danger ? colors.error + '14' : 'transparent' },
              ]}
              onPress={item.onPress}
              activeOpacity={0.7}
            >
              <View style={styles.menuIconWrap}>
                <Ionicons
                  name={item.icon}
                  size={20}
                  color={item.danger ? colors.error : colors.primary}
                />
              </View>
              <Text style={[styles.menuLabel, { color: item.danger ? colors.error : colors.text }]}>
                {item.label}
              </Text>
              <Ionicons name="chevron-forward" size={15} color={colors.textTertiary} />
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Footer — premium ad + sign out */}
        <View style={[styles.footer, { borderTopColor: colors.borderLight }]}>
          {!isPremium ? (
            <TouchableOpacity
              style={[
                styles.premiumAdCard,
                {
                  backgroundColor: isDark ? colors.primary + '16' : colors.primary + '0c',
                  borderColor: colors.primary + '44',
                },
              ]}
              onPress={() => setPremiumModalOpen(true)}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel={`Upgrade to ${APP_PREMIUM_NAME} for ${PREMIUM_PRICE_MONTHLY} dollars per month`}
            >
              <View style={styles.premiumAdTopRow}>
                <View style={styles.premiumAdBadge}>
                  <Ionicons name="sparkles" size={16} color={colors.primary} />
                </View>
                <View style={styles.premiumAdCopy}>
                  <Text style={[styles.premiumAdTitle, { color: colors.text }]}>{APP_PREMIUM_NAME}</Text>
                  <Text style={[styles.premiumAdSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                    {PREMIUM_TIER_LIMIT} questions daily · Priority AI
                  </Text>
                </View>
              </View>
              <View style={styles.premiumAdPriceRow}>
                <Text style={[styles.premiumAdPrice, { color: colors.primary }]}>
                  ${PREMIUM_PRICE_MONTHLY}
                  <Text style={[styles.premiumAdPriceMo, { color: colors.textTertiary }]}>/mo</Text>
                </Text>
                <View style={[styles.premiumAdCta, { backgroundColor: colors.primary }]}>
                  {subLoading ? (
                    <ActivityIndicator color={colors.white} size="small" />
                  ) : (
                    <>
                      <Text style={[styles.premiumAdCtaText, { color: colors.white }]}>Upgrade</Text>
                      <Ionicons name="arrow-forward" size={14} color={colors.white} />
                    </>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.signOutBtn, { backgroundColor: colors.error + '14' }]}
            onPress={handleSignOut}
            activeOpacity={0.75}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.error} />
            <Text style={[styles.signOutLabel, { color: colors.error }]}>Sign out</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>

      <PremiumUpgradeModal
        visible={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        onContinue={async () => {
          setPremiumModalOpen(false);
          await subscribe();
        }}
        loading={subLoading}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 12, height: 0 },
        shadowOpacity: 0.22,
        shadowRadius: 24,
      },
      android: { elevation: 16 },
    }),
    zIndex: 10,
    overflow: 'hidden',
  },
  accentGlow: {
    position: 'absolute',
    top: -80,
    left: -60,
    width: 200,
    height: 200,
    borderRadius: 100,
    opacity: 0.09,
    zIndex: 0,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
    zIndex: 1,
  },
  avatarFrame: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
    flexShrink: 0,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: FontSize.xl,
    fontWeight: '800',
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minWidth: 0,
  },
  displayName: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  profileSub: {
    fontSize: FontSize.sm,
    fontWeight: '500',
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.sm,
    zIndex: 1,
  },
  usageCardWrap: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    zIndex: 1,
  },
  menuScroll: {
    flex: 1,
    zIndex: 1,
  },
  menuContent: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    gap: 2,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm + 3,
    borderRadius: BorderRadius.lg,
    gap: Spacing.md,
  },
  menuIconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  menuLabel: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    gap: Spacing.md,
    zIndex: 1,
  },
  premiumAdCard: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  premiumAdTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  premiumAdBadge: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  premiumAdCopy: {
    flex: 1,
    minWidth: 0,
  },
  premiumAdTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  premiumAdSubtitle: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    lineHeight: 16,
    marginTop: 2,
  },
  premiumAdPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  premiumAdPrice: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  premiumAdPriceMo: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  premiumAdCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    minWidth: 96,
    justifyContent: 'center',
  },
  premiumAdCtaText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.lg,
  },
  signOutLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
