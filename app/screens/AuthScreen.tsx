import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { APP_NAME } from '../constants/appBranding';
import { FontSize, Spacing } from '../constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { loadSuggestedGoogleAccount, type SuggestedGoogleAccount } from '../lib/googleSignIn';
import {
  loadLastUsedAccount,
  type LastUsedAccount,
  type LastUsedAuthProvider,
} from '../lib/lastUsedAccount';
import type { AuthStackParamList } from '../navigation/types';

const KLENCR_LOGO = require('../../assets/images/klencr-logo.png');
const AUTO_SPIN_INTERVAL_MS = 4000;

interface AuthScreenProps {
  onSignInEmail?: (email: string, password: string) => void;
  onSignUpEmail?: (email: string, password: string) => void;
  onSignInGoogle: (opts?: { preferDirect?: boolean; loginHintEmail?: string | null }) => void;
  onSignInApple: () => void;
  loading: boolean;
}

type IconOnlyBtnProps = {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
};

function IconOnlyButton({
  icon,
  iconColor,
  onPress,
  disabled,
  accessibilityLabel,
}: IconOnlyBtnProps) {
  return (
    <TouchableOpacity
      style={[styles.iconTile, disabled && styles.iconTileDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons name={icon} size={24} color={iconColor} />
    </TouchableOpacity>
  );
}

type DialReelProps = {
  progress: Animated.Value;
  dragX: Animated.Value;
  direction: 1 | -1;
  travelPx: number;
  height: number;
  children: React.ReactNode;
};

const RULER_TICKS = Array.from({ length: 17 }, (_, i) => i);

/** Horizontal Dial / Ruler Picker viewport alternating one face at a time. */
function HorizontalDialReel({
  progress,
  dragX,
  direction,
  travelPx,
  height,
  children,
}: DialReelProps) {
  const dialTranslateX = progress.interpolate({
    inputRange: [0, 0.44, 0.45, 0.48, 1],
    outputRange: [
      0,
      direction * travelPx,
      direction * travelPx,
      -direction * travelPx,
      0,
    ],
  });

  const dialRotateY = progress.interpolate({
    inputRange: [0, 0.44, 0.45, 0.48, 1],
    outputRange: [
      '0deg',
      `${direction * 52}deg`,
      `${direction * 52}deg`,
      `${direction * -52}deg`,
      '0deg',
    ],
  });

  const dialScale = progress.interpolate({
    inputRange: [0, 0.44, 0.48, 0.8, 1],
    outputRange: [1, 0.82, 0.82, 1.03, 1],
  });

  const dialOpacity = progress.interpolate({
    inputRange: [0, 0.36, 0.44, 0.48, 0.56, 1],
    outputRange: [1, 0.35, 0, 0, 0.35, 1],
  });

  const dragRotateY = dragX.interpolate({
    inputRange: [-60, 0, 60],
    outputRange: ['-22deg', '0deg', '22deg'],
    extrapolate: 'clamp',
  });

  const rulerTickSlideX = progress.interpolate({
    inputRange: [0, 0.44, 0.48, 1],
    outputRange: [0, direction * 28, -direction * 28, 0],
  });

  return (
    <View style={styles.dialContainer}>
      <View style={[styles.reelViewport, { height }]}>
        <Animated.View
          style={{
            opacity: dialOpacity,
            transform: [
              { perspective: 900 },
              { translateX: dialTranslateX },
              { translateX: dragX },
              { rotateY: dialRotateY },
              { rotateY: dragRotateY },
              { scale: dialScale },
            ],
          }}
        >
          {children}
        </Animated.View>
      </View>

      {/* Precision horizontal ruler strip */}
      <View style={styles.rulerStrip} pointerEvents="none">
        <Animated.View
          style={[
            styles.rulerTicksRow,
            {
              transform: [{ translateX: rulerTickSlideX }, { translateX: dragX }],
            },
          ]}
        >
          {RULER_TICKS.map((idx) => (
            <View
              key={idx}
              style={[
                styles.rulerTick,
                idx % 4 === 0 ? styles.rulerTickMajor : styles.rulerTickMinor,
              ]}
            />
          ))}
        </Animated.View>
        <View style={styles.rulerCenterPointer} />
      </View>
    </View>
  );
}

export function AuthScreen({ onSignInGoogle, onSignInApple, loading }: AuthScreenProps) {
  const navigation = useNavigation<StackNavigationProp<AuthStackParamList, 'Auth'>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [isSignUp, setIsSignUp] = useState(false);
  const [activeFace, setActiveFace] = useState<'wordmark' | 'logo'>('wordmark');
  const [spinDir, setSpinDir] = useState<1 | -1>(1);
  const [googleAccount, setGoogleAccount] = useState<SuggestedGoogleAccount | null>(null);
  const [lastUsed, setLastUsed] = useState<LastUsedAccount | null>(null);

  const dialSpin = useRef(new Animated.Value(0)).current;
  const dragX = useRef(new Animated.Value(0)).current;
  const isSpinningRef = useRef(false);
  const autoSpinTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadSuggestedGoogleAccount().then((account) => {
      if (!cancelled) setGoogleAccount(account);
    });
    void loadLastUsedAccount().then((saved) => {
      if (!cancelled) setLastUsed(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const runDialSpin = useCallback(() => {
    if (isSpinningRef.current) return;
    isSpinningRef.current = true;
    dialSpin.setValue(0);

    Animated.timing(dialSpin, {
      toValue: 0.44,
      duration: 210,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished: exitDone }) => {
      if (!exitDone) {
        dialSpin.setValue(0);
        isSpinningRef.current = false;
        return;
      }
      // Swap active face cleanly while out of view, then slide in from opposite side of the ruler.
      setActiveFace((prev) => (prev === 'wordmark' ? 'logo' : 'wordmark'));
      dialSpin.setValue(0.48);
      Animated.timing(dialSpin, {
        toValue: 1,
        duration: 460,
        easing: Easing.out(Easing.back(1.35)),
        useNativeDriver: true,
      }).start(() => {
        dialSpin.setValue(0);
        isSpinningRef.current = false;
      });
    });
  }, [dialSpin]);

  const scheduleAutoSpin = useCallback(() => {
    if (autoSpinTimerRef.current) {
      clearInterval(autoSpinTimerRef.current);
    }
    autoSpinTimerRef.current = setInterval(() => {
      setSpinDir(-1);
      requestAnimationFrame(() => runDialSpin());
    }, AUTO_SPIN_INTERVAL_MS);
  }, [runDialSpin]);

  useEffect(() => {
    scheduleAutoSpin();
    return () => {
      if (autoSpinTimerRef.current) {
        clearInterval(autoSpinTimerRef.current);
        autoSpinTimerRef.current = null;
      }
    };
  }, [scheduleAutoSpin]);

  const triggerManualSpin = useCallback(
    (dir: 1 | -1 = -1) => {
      setSpinDir(dir);
      scheduleAutoSpin();
      requestAnimationFrame(() => runDialSpin());
    },
    [runDialSpin, scheduleAutoSpin],
  );

  const dialPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_evt, gesture) => {
          const clamped = Math.max(-52, Math.min(52, gesture.dx * 0.55));
          dragX.setValue(clamped);
        },
        onPanResponderRelease: (_evt, gesture) => {
          Animated.spring(dragX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 22,
            bounciness: 6,
          }).start();
          const dir: 1 | -1 = gesture.dx > 12 || gesture.vx > 0.25 ? 1 : -1;
          triggerManualSpin(dir);
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 22,
            bounciness: 6,
          }).start();
        },
      }),
    [dragX, triggerManualSpin],
  );

  const wordmarkWidth = Math.min(340, Math.max(240, windowWidth - Spacing.xl * 2));
  const wordmarkHeight = Math.round(wordmarkWidth * 0.34);
  const reelSlotHeight = Math.max(132, wordmarkHeight + 16);

  const providerIconFor = (
    provider: LastUsedAuthProvider,
  ): React.ComponentProps<typeof Ionicons>['name'] => {
    if (provider === 'google') return 'logo-google';
    if (provider === 'apple') return 'logo-apple';
    return 'mail';
  };

  const providerLabelFor = (provider: LastUsedAuthProvider): string => {
    if (provider === 'google') return 'Google';
    if (provider === 'apple') return 'Apple';
    return 'Email';
  };

  const handleLastUsedPress = () => {
    if (!lastUsed || loading) return;
    if (lastUsed.provider === 'google') {
      onSignInGoogle({ preferDirect: true, loginHintEmail: lastUsed.email });
      return;
    }
    if (lastUsed.provider === 'apple') {
      onSignInApple();
      return;
    }
    navigation.navigate('EmailAuth', {
      initialMode: 'signin',
      initialEmail: lastUsed.email ?? undefined,
    });
  };

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + Spacing.lg,
          paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.md,
        },
      ]}
    >
      <View style={styles.centerStage}>
        {/* Single-slot Horizontal Dial / Ruler Picker alternating between klencr wordmark and logo */}
        <View
          style={styles.wordmarkWrap}
          accessible
          accessibilityRole="button"
          accessibilityLabel={`${APP_NAME} — tap or swipe horizontally to spin`}
          {...dialPanResponder.panHandlers}
        >
          <HorizontalDialReel
            progress={dialSpin}
            dragX={dragX}
            direction={spinDir}
            travelPx={90}
            height={reelSlotHeight}
          >
            {activeFace === 'wordmark' ? (
              <Svg width={wordmarkWidth} height={wordmarkHeight} viewBox="0 0 340 116">
                <Defs>
                  <LinearGradient id="klencrMetallic" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor="#8E94A4" />
                    <Stop offset="0.32" stopColor="#ECEDF2" />
                    <Stop offset="0.48" stopColor="#FFFFFF" />
                    <Stop offset="0.68" stopColor="#7C8190" />
                    <Stop offset="1" stopColor="#2E323D" />
                  </LinearGradient>
                </Defs>
                <SvgText
                  x="170"
                  y="90"
                  textAnchor="middle"
                  fill="url(#klencrMetallic)"
                  fontSize="94"
                  fontWeight="900"
                  letterSpacing="-5"
                >
                  {APP_NAME}
                </SvgText>
              </Svg>
            ) : (
              <Image
                source={KLENCR_LOGO}
                style={styles.topLogo}
                contentFit="contain"
                accessibilityElementsHidden
              />
            )}
          </HorizontalDialReel>
        </View>

        <Text style={styles.modeIndicator}>{isSignUp ? 'Sign up' : 'Sign in'}</Text>

        {/* Single row of 3 icon-only buttons: Google, Apple, Email */}
        <View style={styles.iconsRow}>
          <IconOnlyButton
            icon="logo-google"
            iconColor="#E5E7EB"
            onPress={() => onSignInGoogle()}
            disabled={loading}
            accessibilityLabel={
              googleAccount
                ? `${isSignUp ? 'Sign up' : 'Sign in'} with Google as ${googleAccount.email}`
                : `${isSignUp ? 'Sign up' : 'Sign in'} with Google`
            }
          />
          <IconOnlyButton
            icon="logo-apple"
            iconColor="#F3F4F6"
            onPress={onSignInApple}
            disabled={loading}
            accessibilityLabel={`${isSignUp ? 'Sign up' : 'Sign in'} with Apple`}
          />
          <IconOnlyButton
            icon="mail"
            iconColor="#E5E7EB"
            onPress={() =>
              navigation.navigate('EmailAuth', { initialMode: isSignUp ? 'signup' : 'signin' })
            }
            disabled={loading}
            accessibilityLabel={`${isSignUp ? 'Sign up' : 'Sign in'} with Email`}
          />
        </View>

        {loading ? (
          <ActivityIndicator color="#9CA3AF" style={styles.loadingSpinner} />
        ) : null}

        {!isSignUp && lastUsed ? (
          <TouchableOpacity
            style={[styles.lastUsedCard, loading && styles.iconTileDisabled]}
            onPress={handleLastUsedPress}
            disabled={loading}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={`Last used account ${lastUsed.displayName ?? lastUsed.email ?? providerLabelFor(lastUsed.provider)} via ${providerLabelFor(lastUsed.provider)}`}
          >
            {lastUsed.avatarUrl ? (
              <Image
                source={{ uri: lastUsed.avatarUrl }}
                style={styles.lastUsedAvatar}
                contentFit="cover"
              />
            ) : (
              <View style={styles.lastUsedAvatarPlaceholder}>
                <Ionicons
                  name={providerIconFor(lastUsed.provider)}
                  size={16}
                  color="#E5E7EB"
                />
              </View>
            )}
            <View style={styles.lastUsedCopy}>
              <Text style={styles.lastUsedEyebrow} numberOfLines={1}>
                LAST USED ACCOUNT
              </Text>
              <Text style={styles.lastUsedPrimary} numberOfLines={1}>
                {lastUsed.displayName || lastUsed.email || providerLabelFor(lastUsed.provider)}
              </Text>
            </View>
            <View style={styles.lastUsedProviderBadge}>
              <Ionicons
                name={providerIconFor(lastUsed.provider)}
                size={13}
                color="#D1D5DB"
              />
              <Ionicons name="chevron-forward" size={14} color="#7C8090" />
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Divider bar + inline mode toggle */}
        <View style={styles.brBar} />
        <View style={styles.signupPromptRow}>
          <Text style={styles.signupPromptText}>
            {isSignUp ? 'Have an account? ' : 'No account? '}
          </Text>
          <TouchableOpacity
            onPress={() => setIsSignUp((v) => !v)}
            disabled={loading}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={isSignUp ? 'Sign in' : 'Sign up'}
          >
            <Text style={styles.signupLinkText}>{isSignUp ? 'Sign in' : 'Sign up'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Bottom edge legal agreement */}
      <Text style={styles.legalText}>
        By continuing, you agree to our{' '}
        <Text
          style={styles.legalLink}
          onPress={() => navigation.navigate('LegalDocument', { document: 'terms' })}
        >
          Terms of Service
        </Text>
        {' '}and{' '}
        <Text
          style={styles.legalLink}
          onPress={() => navigation.navigate('LegalDocument', { document: 'privacy' })}
        >
          Privacy Policy
        </Text>
        .
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090D',
    paddingHorizontal: Spacing.xl,
    justifyContent: 'space-between',
  },
  centerStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
  },
  dialContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelViewport: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  rulerStrip: {
    width: 172,
    height: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 2,
    position: 'relative',
  },
  rulerTicksRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  rulerTick: {
    width: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  rulerTickMajor: {
    height: 10,
    backgroundColor: 'rgba(255,255,255,0.34)',
  },
  rulerTickMinor: {
    height: 5,
  },
  rulerCenterPointer: {
    position: 'absolute',
    bottom: 0,
    width: 2,
    height: 14,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  topLogo: {
    width: 118,
    height: 118,
  },
  modeIndicator: {
    color: '#7C8090',
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: Spacing.md + 2,
  },
  iconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.lg,
  },
  iconTile: {
    width: 66,
    height: 58,
    borderRadius: 16,
    backgroundColor: '#101016',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileDisabled: {
    opacity: 0.45,
  },
  loadingSpinner: {
    marginTop: Spacing.md,
  },
  lastUsedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 278,
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#101016',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    gap: Spacing.sm + 2,
  },
  lastUsedAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  lastUsedAvatarPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#191922',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lastUsedCopy: {
    flex: 1,
    minWidth: 0,
  },
  lastUsedEyebrow: {
    color: '#7C8090',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 1,
  },
  lastUsedPrimary: {
    color: '#F3F4F6',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  lastUsedProviderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  brBar: {
    width: 180,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginTop: Spacing.xl,
    marginBottom: Spacing.md + 2,
  },
  signupPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  signupPromptText: {
    color: '#767B8E',
    fontSize: FontSize.sm,
  },
  signupLinkText: {
    color: '#E5E7EB',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  legalText: {
    color: '#5C6070',
    fontSize: FontSize.xs,
    lineHeight: 17,
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
  },
  legalLink: {
    color: '#9CA3AF',
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
