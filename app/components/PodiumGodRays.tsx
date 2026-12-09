import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

type Props = {
  /** Theme primary — soft glow behind 1st place only (no line rays). */
  primaryColor: string;
  isDark: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Soft radial highlight for #1 — line-spread rays removed per design. */
export function PodiumGodRays({ primaryColor, isDark, style }: Props) {
  return (
    <View style={[styles.wrap, style]} pointerEvents="none" accessibilityElementsHidden>
      <Svg width="100%" height="100%" viewBox="0 0 100 90" preserveAspectRatio="xMidYMin meet">
        <Defs>
          <RadialGradient id="podiumGodCore" cx="50%" cy="8%" rx="52%" ry="42%">
            <Stop offset="0%" stopColor={primaryColor} stopOpacity={isDark ? 0.42 : 0.28} />
            <Stop offset="45%" stopColor={primaryColor} stopOpacity={isDark ? 0.14 : 0.09} />
            <Stop offset="100%" stopColor={primaryColor} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="50" cy="12" r="44" fill="url(#podiumGodCore)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    minHeight: 96,
  },
});
