import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet, Linking, TouchableOpacity } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { getLegalDocument } from '../constants/legalDocuments';
import { KLENCR_FACEBOOK_URL } from '../constants/appBranding';
import type { RootStackParamList } from '../navigation/types';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';

export function LegalDocumentScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'LegalDocument'>>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const documentId = route.params?.document ?? 'terms';
  const doc = useMemo(() => getLegalDocument(documentId), [documentId]);

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + Spacing.xxl },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.title, { color: colors.text }]}>{doc.title}</Text>
      <Text style={[styles.meta, { color: colors.textTertiary }]}>
        Effective {doc.effectiveDate} · Last updated {doc.lastUpdated}
      </Text>

      <Text style={[styles.intro, { color: colors.textSecondary }]}>{doc.intro}</Text>

      {doc.sections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{section.title}</Text>
          <Text style={[styles.sectionBody, { color: colors.textSecondary }]}>{section.body}</Text>
        </View>
      ))}

      <TouchableOpacity
        style={[
          styles.contactCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderLight,
          },
        ]}
        onPress={() => void Linking.openURL(KLENCR_FACEBOOK_URL)}
        activeOpacity={0.85}
        accessibilityRole="link"
        accessibilityLabel="Contact klencr on Facebook"
      >
        <Text style={[styles.contactTitle, { color: colors.text }]}>Need help?</Text>
        <Text style={[styles.contactSub, { color: colors.primary }]}>Contact us on Facebook</Text>
      </TouchableOpacity>

      <Text style={[styles.footer, { color: colors.textTertiary }]}>{doc.footer}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  meta: {
    fontSize: FontSize.xs,
    marginTop: Spacing.xs,
    marginBottom: Spacing.lg,
  },
  intro: {
    fontSize: FontSize.md,
    lineHeight: 22,
    marginBottom: Spacing.xl,
  },
  section: {
    marginBottom: Spacing.xl,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    marginBottom: Spacing.sm,
  },
  sectionBody: {
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
  contactCard: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  contactTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  contactSub: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginTop: 4,
  },
  footer: {
    fontSize: FontSize.xs,
    lineHeight: 18,
    textAlign: 'center',
  },
});
