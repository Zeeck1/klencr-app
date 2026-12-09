import React, { createContext, useCallback, useContext, useState, type ComponentProps } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { APP_NAME, APP_PREMIUM_NAME, APP_PREMIUM_MARK_BLUE } from '../constants/appBranding';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { PREMIUM_FEATURES } from '../types/models';

type PremiumBlueMarkInfoContextValue = {
  open: () => void;
};

const PremiumBlueMarkInfoContext = createContext<PremiumBlueMarkInfoContextValue>({
  open: () => {},
});

export function usePremiumBlueMarkInfo(): PremiumBlueMarkInfoContextValue {
  return useContext(PremiumBlueMarkInfoContext);
}

function PremiumBlueMarkInfoSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const maxCardHeight = Math.min(height * 0.78, 520);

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
          accessibilityLabel="Close"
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
            <View style={[styles.hero, { backgroundColor: APP_PREMIUM_MARK_BLUE + '14' }]}>
              <TouchableOpacity
                style={[styles.closeBtn, { backgroundColor: colors.surface + 'E6' }]}
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <View style={[styles.markRing, { borderColor: APP_PREMIUM_MARK_BLUE + '40' }]}>
                <Ionicons name="checkmark-circle" size={40} color={APP_PREMIUM_MARK_BLUE} />
              </View>
              <Text style={[styles.title, { color: colors.text }]}>{APP_PREMIUM_NAME} blue mark</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                The blue check appears next to {APP_PREMIUM_NAME} subscribers across posts, chat, profiles,
                and the feed. It highlights Pro members — it is not government or identity verification.
              </Text>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <Text style={[styles.sectionLabel, { color: colors.text }]}>What Pro includes</Text>
              {PREMIUM_FEATURES.map((feature) => (
                <View
                  key={feature.title}
                  style={[styles.featureRow, { borderColor: colors.borderLight }]}
                >
                  <View style={[styles.featureIcon, { backgroundColor: colors.primary + '12' }]}>
                    <Ionicons
                      name={feature.icon as ComponentProps<typeof Ionicons>['name']}
                      size={18}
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
                style={[styles.gotItBtn, { backgroundColor: colors.primary }]}
                onPress={onClose}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel="Got it"
              >
                <Text style={[styles.gotItText, { color: colors.white }]}>Got it</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function PremiumBlueMarkInfoProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);

  return (
    <PremiumBlueMarkInfoContext.Provider value={{ open }}>
      {children}
      <PremiumBlueMarkInfoSheet visible={visible} onClose={close} />
    </PremiumBlueMarkInfoContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheetOuter: {
    flex: 1,
    justifyContent: 'center',
  },
  card: {
    borderRadius: BorderRadius.xl + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  hero: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.md,
    alignItems: 'center',
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  markRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  subtitle: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '500',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  sectionLabel: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    marginBottom: Spacing.sm,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  featureText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  featureTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  featureDesc: {
    fontSize: FontSize.xs,
    lineHeight: 17,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  gotItBtn: {
    borderRadius: BorderRadius.full,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  gotItText: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
});
