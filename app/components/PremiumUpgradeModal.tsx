import React, { useCallback, type ComponentProps } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { APP_PREMIUM_NAME, KLENCR_FACEBOOK_URL } from '../constants/appBranding';
import { PREMIUM_PRICE_MONTHLY, PREMIUM_FEATURES } from '../types/models';

type PremiumUpgradeModalProps = {
  visible: boolean;
  onClose: () => void;
  /** Opens Stripe checkout; parent may close the modal before or after */
  onContinue: () => void | Promise<void>;
  loading?: boolean;
};

export function PremiumUpgradeModal({
  visible,
  onClose,
  onContinue,
  loading = false,
}: PremiumUpgradeModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const maxCardHeight = Math.min(height * 0.88, 640);

  const openFacebookContact = useCallback(() => {
    void Linking.openURL(KLENCR_FACEBOOK_URL);
  }, []);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Pressable
          style={[styles.backdrop, { backgroundColor: colors.overlay }]}
          onPress={onClose}
          accessibilityLabel="Close premium offer"
        />
        <View style={styles.sheetOuter} pointerEvents="box-none">
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderLight,
                maxHeight: maxCardHeight,
              },
            ]}
          >
            <View style={[styles.cardHero, { backgroundColor: colors.primary + '10' }]}>
              <TouchableOpacity
                style={[styles.closeBtn, { backgroundColor: colors.surface + 'E6' }]}
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>

              <View style={[styles.iconRing, { borderColor: colors.primary + '35' }]}>
                <View style={[styles.iconInner, { backgroundColor: colors.primary + '22' }]}>
                  <Ionicons name="sparkles" size={32} color={colors.primary} />
                </View>
              </View>
              <Text style={[styles.title, { color: colors.text }]}>{APP_PREMIUM_NAME}</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                More questions, priority AI, and you support the app.
              </Text>
              <View style={styles.priceRow}>
                <Text style={[styles.priceMain, { color: colors.primary }]}>${PREMIUM_PRICE_MONTHLY}</Text>
                <Text style={[styles.priceMo, { color: colors.textTertiary }]}>/month</Text>
              </View>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <Text style={[styles.sectionLabel, { color: colors.text }]}>Features</Text>
              {PREMIUM_FEATURES.map((feature) => (
                <View
                  key={feature.title}
                  style={[styles.featureRow, { borderColor: colors.borderLight }]}
                >
                  <View style={[styles.featureIcon, { backgroundColor: colors.primary + '14' }]}>
                    <Ionicons
                      name={feature.icon as ComponentProps<typeof Ionicons>['name']}
                      size={20}
                      color={colors.primary}
                    />
                  </View>
                  <View style={styles.featureText}>
                    <Text style={[styles.featureTitle, { color: colors.text }]}>{feature.title}</Text>
                    <Text style={[styles.featureDesc, { color: colors.textSecondary }]}>
                      {feature.description}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={[styles.footer, { borderTopColor: colors.borderLight }]}>
              <TouchableOpacity
                style={[styles.primaryCta, { backgroundColor: colors.primary, opacity: loading ? 0.65 : 1 }]}
                onPress={() => void onContinue()}
                disabled={loading}
                activeOpacity={0.9}
              >
                {loading ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={[styles.primaryCtaText, { color: colors.white }]}>
                    Continue — ${PREMIUM_PRICE_MONTHLY}/mo
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryCta} onPress={onClose} disabled={loading}>
                <Text style={[styles.secondaryCtaText, { color: colors.textSecondary }]}>Not now</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.facebookContactBtn, { borderColor: colors.borderLight, backgroundColor: colors.surfaceElevated }]}
                onPress={openFacebookContact}
                disabled={loading}
                activeOpacity={0.85}
                accessibilityRole="link"
                accessibilityLabel="Contact klencr on Facebook"
              >
                <Ionicons name="logo-facebook" size={20} color="#1877F2" />
                <View style={styles.facebookContactTextCol}>
                  <Text style={[styles.facebookContactTitle, { color: colors.text }]}>Need help subscribing?</Text>
                  <Text style={[styles.facebookContactSub, { color: colors.textSecondary }]}>
                    Contact us on Facebook
                  </Text>
                </View>
                <Ionicons name="open-outline" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheetOuter: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  card: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardHero: {
    alignItems: 'center',
    paddingTop: Spacing.xxxl + Spacing.sm,
    paddingBottom: Spacing.xl,
    paddingHorizontal: Spacing.lg,
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconRing: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
    marginBottom: Spacing.md,
  },
  iconInner: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: FontSize.sm,
    textAlign: 'center',
    marginTop: Spacing.sm,
    lineHeight: 20,
    paddingHorizontal: Spacing.sm,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: Spacing.lg,
    gap: 2,
  },
  priceMain: {
    fontSize: FontSize.xxxl,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  priceMo: {
    fontSize: FontSize.lg,
    fontWeight: '600',
  },
  scroll: {
    maxHeight: 280,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  sectionLabel: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: Spacing.md,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.md,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  featureDesc: {
    fontSize: FontSize.sm,
    marginTop: 4,
    lineHeight: 20,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  primaryCta: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md + 2,
    borderRadius: BorderRadius.lg,
    minHeight: 52,
  },
  primaryCtaText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  secondaryCta: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  secondaryCtaText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  facebookContactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.xs,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  facebookContactTextCol: {
    flex: 1,
    minWidth: 0,
  },
  facebookContactTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  facebookContactSub: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
});
