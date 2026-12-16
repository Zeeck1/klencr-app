import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, Spacing } from '../constants/theme';
import { PremiumBlueMark } from './PremiumBlueMark';

interface ChatThreadHeaderTitleProps {
  peerName: string;
  accentColor: string;
  peerAvatarUrl?: string | null;
  peerIsPremium?: boolean;
  /** Open the peer’s full profile (root stack). */
  onViewProfile?: () => void;
}

export function ChatThreadHeaderTitle({
  peerName,
  accentColor,
  peerAvatarUrl,
  peerIsPremium,
  onViewProfile,
}: ChatThreadHeaderTitleProps) {
  const { colors } = useTheme();

  const rowA11y =
    onViewProfile != null
      ? { accessible: false, importantForAccessibility: 'no' as const }
      : { accessibilityRole: 'header' as const };

  const content = (
    <View style={styles.row} {...rowA11y}>
      <View style={[styles.avatarRing, { borderColor: accentColor + '66' }]}>
        {peerAvatarUrl ? (
          <Image source={{ uri: peerAvatarUrl }} style={styles.avatarImg} contentFit="cover" />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: accentColor + '28' }]}>
            <Text style={[styles.avatarLetter, { color: accentColor }]}>{peerName[0]?.toUpperCase() ?? '?'}</Text>
          </View>
        )}
      </View>
      <View style={styles.nameRow}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
          {peerName}
        </Text>
        {peerIsPremium ? <PremiumBlueMark size={18} style={styles.nameBadge} /> : null}
      </View>
    </View>
  );

  if (onViewProfile) {
    return (
      <Pressable
        onPress={onViewProfile}
        style={({ pressed }) => [pressed && { opacity: 0.75 }]}
        accessibilityRole="button"
        accessibilityLabel={`View ${peerName} profile`}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    flex: 1,
    gap: Spacing.sm,
  },
  nameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 4,
  },
  name: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'left',
  },
  nameBadge: {
    flexShrink: 0,
  },
  avatarRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  avatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: FontSize.md,
    fontWeight: '800',
  },
});
