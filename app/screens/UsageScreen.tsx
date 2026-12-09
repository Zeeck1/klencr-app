import React, { useCallback, useState } from 'react';
import { View, ScrollView, ActivityIndicator, RefreshControl, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { usePremiumAiUsage } from '../hooks/usePremiumAiUsage';
import { PremiumAiUsageBar } from '../components/PremiumAiUsageBar';
import { Spacing } from '../constants/theme';

export function UsageScreen() {
  const { colors } = useTheme();
  const { usage, loading, refresh } = usePremiumAiUsage(true);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  if (loading && !usage) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />
      }
    >
      <PremiumAiUsageBar usage={usage} loading={loading} showDetail />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexGrow: 1,
    padding: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: 100,
    justifyContent: 'center',
  },
});
