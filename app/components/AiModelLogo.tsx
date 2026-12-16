import React from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import {
  AI_MODEL_LOGO_SOURCES,
  getAiModelLogoBackdrop,
  getAiModelLogoBorderColor,
  getAiModelLogoShadow,
} from '../constants/aiModelLogos';
import type { AiModelName } from '../types/models';

const GEMINI_SPARK_PATH =
  'M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z';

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
      {model === 'gemini' ? (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Defs>
            <LinearGradient id="geminiGrad0" x1="7" y1="15.5" x2="11" y2="12" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#08B962" stopOpacity="1" />
              <Stop offset="1" stopColor="#08B962" stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id="geminiGrad1" x1="8" y1="5.5" x2="11.5" y2="11" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#F94543" stopOpacity="1" />
              <Stop offset="1" stopColor="#F94543" stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id="geminiGrad2" x1="3.5" y1="13.5" x2="17.5" y2="12" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FABC12" stopOpacity="1" />
              <Stop offset="0.46" stopColor="#FABC12" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Path d={GEMINI_SPARK_PATH} fill="#3186FF" />
          <Path d={GEMINI_SPARK_PATH} fill="url(#geminiGrad0)" />
          <Path d={GEMINI_SPARK_PATH} fill="url(#geminiGrad1)" />
          <Path d={GEMINI_SPARK_PATH} fill="url(#geminiGrad2)" />
        </Svg>
      ) : (
        <Image
          source={AI_MODEL_LOGO_SOURCES[model]}
          style={{ width: size, height: size }}
          contentFit="contain"
          accessibilityIgnoresInvertColors
        />
      )}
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
