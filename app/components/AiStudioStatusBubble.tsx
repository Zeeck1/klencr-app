import React, { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import type { ThemeColors } from '../constants/theme';
import { FontSize } from '../constants/theme';

export type AiStudioStatusPhase = 'thinking' | 'showingResults';

type AiStudioStatusBubbleProps = {
  phase: AiStudioStatusPhase;
  isDark: boolean;
  colors: ThemeColors;
};

function StatusDots({ isDark }: { isDark: boolean }) {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const pulse = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, { toValue: 1, duration: 380, useNativeDriver: true }),
          Animated.timing(anim, { toValue: 0.35, duration: 380, useNativeDriver: true }),
        ]),
      );
    const a1 = pulse(dot1, 0);
    const a2 = pulse(dot2, 140);
    const a3 = pulse(dot3, 280);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [dot1, dot2, dot3]);

  const dotBg = isDark ? 'rgba(255,255,255,0.38)' : 'rgba(60,60,67,0.32)';

  return (
    <View style={styles.dotsRow}>
      {[dot1, dot2, dot3].map((opacity, i) => (
        <Animated.View
          key={i}
          style={[styles.dot, { backgroundColor: dotBg, opacity }]}
        />
      ))}
    </View>
  );
}

export function AiStudioStatusBubble({ phase, isDark, colors }: AiStudioStatusBubbleProps) {
  const isThinking = phase === 'thinking';
  const label = isThinking ? 'Thinking' : 'Showing results';
  const textColor = isDark ? 'rgba(255,255,255,0.42)' : colors.textTertiary;

  return (
    <View style={styles.wrap} accessibilityRole="text" accessibilityLabel={label}>
      <Text style={[styles.label, { color: textColor }]}>{label}</Text>
      {isThinking ? <StatusDots isDark={isDark} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
