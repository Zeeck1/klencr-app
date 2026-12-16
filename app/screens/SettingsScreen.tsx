import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, ActivityIndicator, Switch, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSubscription } from '../hooks/useSubscription';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useVideoAutoPlay } from '../contexts/VideoAutoPlayContext';
import { useSmartFeedPreferences } from '../contexts/SmartFeedPreferencesContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { APP_PREMIUM_NAME, APP_VERSION_LABEL } from '../constants/appBranding';
import { PREMIUM_PRICE_MONTHLY } from '../types/models';
import { Ionicons } from '@expo/vector-icons';
import { PremiumUpgradeModal } from '../components/PremiumUpgradeModal';
import type { RootStackParamList } from '../navigation/types';
import { updateProfile } from '../lib/api';

export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, signOut, refreshUser } = useAuth();
  const { colors, mode, setMode } = useTheme();
  const { autoPlayVideo, setAutoPlayVideo } = useVideoAutoPlay();
  const { swipeDownToAdvice, setSwipeDownToAdvice, allInOneFeed, setAllInOneFeed } =
    useSmartFeedPreferences();
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [dmPrefLoading, setDmPrefLoading] = useState(false);
  const [followListsPrefLoading, setFollowListsPrefLoading] = useState(false);
  const [savedPostsPrefLoading, setSavedPostsPrefLoading] = useState(false);
  const { isPremium, loading: subLoading, subscribe } = useSubscription(user?.is_premium ?? false);

  if (!user) {
    return null;
  }

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: signOut },
    ]);
  };

  const themeOptions: { key: 'light' | 'dark' | 'system'; label: string; icon: string }[] = [
    { key: 'light', label: 'Light', icon: 'sunny' },
    { key: 'dark', label: 'Dark', icon: 'moon' },
    { key: 'system', label: 'System', icon: 'phone-portrait' },
  ];

  return (
    <>
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: Spacing.xxl, paddingBottom: 100 }}>
        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.sm }}>
          Account
        </Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('EditProfile')}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            marginBottom: Spacing.xs,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.md,
            }}
          >
            <Ionicons name="person-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Profile information</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 }}>Name and email shown on your profile</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => navigation.navigate('Usage')}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            marginTop: Spacing.xs,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.md,
            }}
          >
            <Ionicons name="analytics-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>AI usage</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 }}>
              Monthly Pro AI allowance status
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
        </TouchableOpacity>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>Messages</Text>
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Block incoming messages</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              Others can’t message you, even if they hooked you. You can still send messages to people who allow it.
            </Text>
          </View>
          <Switch
            value={!!user.incoming_messages_disabled}
            onValueChange={async (v) => {
              setDmPrefLoading(true);
              try {
                await updateProfile({ incoming_messages_disabled: v });
                await refreshUser();
              } catch (e) {
                Alert.alert('Error', e instanceof Error ? e.message : 'Could not update this setting');
              } finally {
                setDmPrefLoading(false);
              }
            }}
            disabled={dmPrefLoading}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>
        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.lg }}>
          Privacy
        </Text>
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>{SocialLabels.privateHookLists}</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              {SocialLabels.privateHookListsDesc}
            </Text>
          </View>
          <Switch
            value={!!user.follow_lists_hidden}
            onValueChange={async (v) => {
              setFollowListsPrefLoading(true);
              try {
                await updateProfile({ follow_lists_hidden: v });
                await refreshUser();
              } catch (e) {
                Alert.alert('Error', e instanceof Error ? e.message : 'Could not update this setting');
              } finally {
                setFollowListsPrefLoading(false);
              }
            }}
            disabled={followListsPrefLoading}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>

        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            marginTop: Spacing.sm,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>{SocialLabels.privateCollectedPosts}</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              {SocialLabels.privateCollectedPostsDesc}
            </Text>
          </View>
          <Switch
            value={!!user.saved_posts_hidden}
            onValueChange={async (v) => {
              setSavedPostsPrefLoading(true);
              try {
                await updateProfile({ saved_posts_hidden: v });
                await refreshUser();
              } catch (e) {
                Alert.alert('Error', e instanceof Error ? e.message : 'Could not update this setting');
              } finally {
                setSavedPostsPrefLoading(false);
              }
            }}
            disabled={savedPostsPrefLoading}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>

        <TouchableOpacity
          onPress={() => navigation.navigate('BlockedPeople')}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            marginTop: Spacing.sm,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.md,
            }}
          >
            <Ionicons name="ban-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Blocked people</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 }}>
              View and unblock accounts you’ve blocked
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
        </TouchableOpacity>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>Appearance</Text>
        <View style={{ backgroundColor: colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.lg }}>
          <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
            {themeOptions.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => setMode(opt.key)}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  paddingVertical: Spacing.md,
                  borderRadius: BorderRadius.md,
                  backgroundColor: mode === opt.key ? colors.primary + '20' : colors.borderLight,
                  borderWidth: mode === opt.key ? 1.5 : 0,
                  borderColor: colors.primary,
                }}
              >
                <Ionicons name={opt.icon as any} size={22} color={mode === opt.key ? colors.primary : colors.textTertiary} />
                <Text style={{ fontSize: FontSize.sm, fontWeight: '600', color: mode === opt.key ? colors.primary : colors.textSecondary, marginTop: Spacing.xs }}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>
          Video
        </Text>
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.xs,
            }}
          >
            <Ionicons name="play-circle-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Auto Play Video</Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              {autoPlayVideo
                ? 'Videos play automatically in the feed. Tap a playing video to open full screen.'
                : 'Videos are paused by default. Tap the play button to open in full screen.'}
            </Text>
          </View>
          <Switch
            value={autoPlayVideo}
            onValueChange={setAutoPlayVideo}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>
          Smart Feed
        </Text>
        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.xs,
            }}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>
              Swipe to Open Advice
            </Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              {swipeDownToAdvice
                ? 'Scroll down on a Smart Feed card to open the Advice section automatically.'
                : 'Off. Tap the Advice button on a card to open Advice.'}
            </Text>
          </View>
          <Switch
            value={swipeDownToAdvice}
            onValueChange={setSwipeDownToAdvice}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>

        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: BorderRadius.lg,
            padding: Spacing.lg,
            marginTop: Spacing.sm,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: Spacing.xs,
            }}
          >
            <Ionicons name="shuffle-outline" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>
              All-in-One Smart Feed
            </Text>
            <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.xs, lineHeight: 20 }}>
              {allInOneFeed
                ? 'Text, Photo, and Videos are combined in random order in Smart Feed.'
                : 'Off. Browse Text, Photo, and Videos in separate tabs.'}
            </Text>
          </View>
          <Switch
            value={allInOneFeed}
            onValueChange={setAllInOneFeed}
            trackColor={{ false: colors.borderLight, true: colors.primary + '99' }}
            thumbColor={colors.white}
          />
        </View>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>Subscription</Text>
        <View style={{ backgroundColor: colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.lg }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text }}>{isPremium ? 'Premium Plan' : 'Free Plan'}</Text>
              <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: 2 }}>
                {isPremium ? `5 questions per day` : '1 question per day'}
              </Text>
            </View>
            <View style={{ borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, backgroundColor: isPremium ? colors.success + '20' : colors.borderLight }}>
              <Text style={{ fontSize: FontSize.xs, fontWeight: '600', color: isPremium ? colors.success : colors.textSecondary }}>{isPremium ? 'Active' : 'Current'}</Text>
            </View>
          </View>
          {!isPremium && (
            <>
              <View style={{ marginTop: Spacing.lg, paddingTop: Spacing.lg, borderTopWidth: 1, borderTopColor: colors.borderLight }}>
                <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text }}>Upgrade to Premium</Text>
                <Text style={{ fontSize: FontSize.xxl, fontWeight: '800', color: colors.primary, marginTop: Spacing.xs }}>${PREMIUM_PRICE_MONTHLY}/month</Text>
                <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginTop: Spacing.md, lineHeight: 20 }}>
                  See every {APP_PREMIUM_NAME} feature and subscribe in one place.
                </Text>
              </View>
              <TouchableOpacity
                style={{
                  backgroundColor: colors.primary,
                  borderRadius: BorderRadius.md,
                  paddingVertical: Spacing.lg,
                  alignItems: 'center',
                  marginTop: Spacing.lg,
                  opacity: subLoading ? 0.5 : 1,
                }}
                onPress={() => setPremiumModalOpen(true)}
                disabled={subLoading}
              >
                {subLoading ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={{ color: colors.white, fontWeight: '700', fontSize: FontSize.md }}>
                    Upgrade Now — ${PREMIUM_PRICE_MONTHLY}/mo
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>

        <Text style={{ fontSize: FontSize.lg, fontWeight: '700', color: colors.text, marginBottom: Spacing.md, marginTop: Spacing.xl }}>
          Legal
        </Text>
        <View style={{ backgroundColor: colors.surface, borderRadius: BorderRadius.lg, overflow: 'hidden' }}>
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: Spacing.lg,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.borderLight,
            }}
            onPress={() => navigation.navigate('LegalDocument', { document: 'terms' })}
            activeOpacity={0.75}
          >
            <Text style={{ flex: 1, fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Terms of Service</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: Spacing.lg,
            }}
            onPress={() => navigation.navigate('LegalDocument', { document: 'privacy' })}
            activeOpacity={0.75}
          >
            <Text style={{ flex: 1, fontSize: FontSize.md, fontWeight: '600', color: colors.text }}>Privacy Policy</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={{
            marginTop: Spacing.xxl,
            paddingVertical: Spacing.lg,
            alignItems: 'center',
            borderWidth: 1,
            borderColor: colors.error + '50',
            borderRadius: BorderRadius.md,
          }}
          onPress={handleSignOut}
        >
          <Text style={{ color: colors.error, fontWeight: '600', fontSize: FontSize.md }}>Sign Out</Text>
        </TouchableOpacity>
        <Text style={{ textAlign: 'center', color: colors.textTertiary, fontSize: FontSize.xs, marginTop: Spacing.xl }}>{APP_VERSION_LABEL}</Text>
      </ScrollView>

      <PremiumUpgradeModal
        visible={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        onContinue={async () => {
          setPremiumModalOpen(false);
          await subscribe();
        }}
        loading={subLoading}
      />
    </>
  );
}
