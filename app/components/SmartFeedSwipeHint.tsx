import React, { memo, useEffect, useRef } from 'react';
import {
  Animated,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

type SmartFeedSwipeHintProps = {
  onDismiss: () => void;
};

function SmartFeedSwipeHintComponent({ onDismiss }: SmartFeedSwipeHintProps) {
  const { isDark } = useTheme();
  const fade = useRef(new Animated.Value(0)).current;
  const nudge = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fade, {
      toValue: 1,
      duration: 420,
      useNativeDriver: true,
    }).start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(nudge, {
          toValue: 8,
          duration: 680,
          useNativeDriver: true,
        }),
        Animated.timing(nudge, {
          toValue: 0,
          duration: 680,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [fade, nudge]);

  const softText = isDark ? 'rgba(255,255,255,0.72)' : 'rgba(40,40,52,0.72)';
  const softIcon = isDark ? 'rgba(167,139,250,0.88)' : 'rgba(108,92,231,0.88)';
  const softBorder = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.62)';

  const body = (
    <>
      <Animated.View style={{ transform: [{ translateX: nudge }] }}>
        <Ionicons name="chevron-forward" size={16} color={softIcon} />
      </Animated.View>
      <Text style={[styles.label, { color: softText }]}>Swipe right for more content</Text>
    </>
  );

  const pill = Platform.OS === 'ios' ? (
    <BlurView
      intensity={isDark ? 34 : 44}
      tint={isDark ? 'dark' : 'light'}
      style={[styles.pill, { borderColor: softBorder }]}
    >
      {body}
    </BlurView>
  ) : (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: isDark ? 'rgba(24,24,34,0.88)' : 'rgba(255,255,255,0.9)',
          borderColor: softBorder,
        },
      ]}
    >
      {body}
    </View>
  );

  return (
    <Animated.View style={[styles.wrap, { opacity: fade }]} pointerEvents="box-none">
      <TouchableOpacity
        onPress={onDismiss}
        activeOpacity={0.88}
        accessibilityRole="button"
        accessibilityLabel="Swipe right for more content. Tap to dismiss."
      >
        {pill}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
});

export const SmartFeedSwipeHint = memo(SmartFeedSwipeHintComponent);
