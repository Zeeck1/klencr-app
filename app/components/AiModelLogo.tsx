import React from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import {
  AI_MODEL_LOGO_SOURCES,
  getAiModelLogoBackdrop,
  getAiModelLogoBorderColor,
  getAiModelLogoShadow,
} from '../constants/aiModelLogos';
import type { AiModelName } from '../types/models';

type AiModelLogoProps = {
  model: AiModelName;
  size?: number;
  isDark: boolean;
  style?: ViewStyle;
  /** When true, renders a circular frame; otherwise slightly rounded square. */
  circular?: boolean;
};

/**
 * Renders an AI vendor logo on a high-contrast pad so marks stay visible in dark and light UI.
 */
export function AiModelLogo({
  model,
  size = 40,
  isDark,
  style,
  circular = true,
}: AiModelLogoProps) {
  const pad = Math.round(size * 1.28);
  const radius = circular ? pad / 2 : Math.round(pad * 0.22);

  return (
    <View
      style={[
        styles.frame,
        getAiModelLogoShadow(isDark),
        {
          width: pad,
          height: pad,
          borderRadius: radius,
          backgroundColor: getAiModelLogoBackdrop(isDark),
          borderColor: getAiModelLogoBorderColor(isDark),
        },
        style,
      ]}
    >
      <Image
        source={AI_MODEL_LOGO_SOURCES[model]}
        style={{ width: size, height: size }}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
