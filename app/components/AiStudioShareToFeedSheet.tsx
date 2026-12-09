import React from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { SocialLabels } from '../constants/socialLabels';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { PostVisibility } from '../types/database';

const VISIBILITY_OPTIONS = [
  {
    v: 'public' as const,
    title: 'Public',
    sub: 'Everyone in Explore; appears on your profile.',
    icon: 'globe-outline' as const,
  },
  {
    v: 'followers' as const,
    title: SocialLabels.hooked,
    sub: 'Only accounts that hooked you (and you).',
    icon: 'people-outline' as const,
  },
  {
    v: 'private' as const,
    title: 'Private',
    sub: 'Only you — for notes or personal use.',
    icon: 'lock-closed-outline' as const,
  },
] as const;

type AiStudioShareToFeedSheetProps = {
  visible: boolean;
  visibility: PostVisibility;
  sharing: boolean;
  onClose: () => void;
  onSelectVisibility: (v: PostVisibility) => void;
  onConfirm: () => void;
};

export function AiStudioShareToFeedSheet({
  visible,
  visibility,
  sharing,
  onClose,
  onSelectVisibility,
  onConfirm,
}: AiStudioShareToFeedSheetProps) {
  const { colors } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={sharing ? undefined : onClose}>
        <Pressable
          style={[
            styles.panel,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
              shadowColor: colors.black,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Share to Smart Feed</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Your question and this AI answer will appear as a post.
            </Text>
          </View>

          <Text style={[styles.sectionTitle, { color: colors.text }]}>Who can see this post?</Text>

          {VISIBILITY_OPTIONS.map((opt) => {
            const active = visibility === opt.v;
            return (
              <TouchableOpacity
                key={opt.v}
                onPress={() => onSelectVisibility(opt.v)}
                disabled={sharing}
                style={[
                  styles.option,
                  {
                    borderColor: active ? colors.primary : colors.border,
                    backgroundColor: active ? `${colors.primary}14` : colors.background,
                  },
                ]}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${opt.title}. ${opt.sub}`}
              >
                <Ionicons
                  name={opt.icon}
                  size={22}
                  color={active ? colors.primary : colors.textTertiary}
                  style={styles.optionIcon}
                />
                <View style={styles.optionText}>
                  <Text style={[styles.optionTitle, { color: colors.text }]}>{opt.title}</Text>
                  <Text style={[styles.optionSub, { color: colors.textSecondary }]} numberOfLines={2}>
                    {opt.sub}
                  </Text>
                </View>
                {active ? (
                  <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
                ) : null}
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            style={[
              styles.shareBtn,
              {
                backgroundColor: colors.success,
                shadowColor: colors.success,
                opacity: sharing ? 0.72 : 1,
              },
            ]}
            onPress={onConfirm}
            disabled={sharing}
            activeOpacity={0.92}
            accessibilityRole="button"
            accessibilityLabel="Share to Smart Feed"
          >
            {sharing ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons
                  name={
                    visibility === 'private'
                      ? 'lock-closed-outline'
                      : visibility === 'followers'
                        ? 'people-outline'
                        : 'globe-outline'
                  }
                  size={20}
                  color={colors.white}
                  style={{ marginRight: Spacing.sm }}
                />
                <Text style={[styles.shareBtnText, { color: colors.white }]}>Share</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onClose}
            disabled={sharing}
            style={styles.cancelBtn}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  panel: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.lg,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
      },
      android: { elevation: 8 },
    }),
  },
  header: {
    marginBottom: Spacing.lg,
  },
  title: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  subtitle: {
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  sectionTitle: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginBottom: Spacing.sm,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  optionIcon: {
    marginRight: Spacing.md,
  },
  optionText: {
    flex: 1,
    minWidth: 0,
  },
  optionTitle: {
    fontSize: FontSize.md,
    fontWeight: '600',
    marginBottom: 2,
  },
  optionSub: {
    fontSize: FontSize.sm,
    lineHeight: 18,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md + 2,
    marginTop: Spacing.sm,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 8,
      },
      android: { elevation: 4 },
    }),
  },
  shareBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  cancelBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
    marginTop: Spacing.xs,
  },
  cancelText: {
    fontSize: FontSize.md,
    fontWeight: '500',
  },
});
