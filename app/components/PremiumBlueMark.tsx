import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { APP_PREMIUM_NAME, APP_PREMIUM_MARK_BLUE } from '../constants/appBranding';
import { usePremiumBlueMarkInfo } from './PremiumBlueMarkInfoModal';

/** @deprecated Use APP_PREMIUM_MARK_BLUE */
export const FLIP_PRO_MARK_BLUE = APP_PREMIUM_MARK_BLUE;

export function PremiumBlueMark({
  size = 16,
  style,
  interactive = true,
}: {
  size?: number;
  style?: object;
  /** When false, tap does not open the info popup. */
  interactive?: boolean;
}) {
  const { open } = usePremiumBlueMarkInfo();

  const mark = (
    <Ionicons name="checkmark-circle" size={size} color={APP_PREMIUM_MARK_BLUE} />
  );

  if (!interactive) {
    return (
      <View
        style={[{ justifyContent: 'center', alignItems: 'center' }, style]}
        accessibilityLabel={APP_PREMIUM_NAME}
        accessibilityRole="image"
      >
        {mark}
      </View>
    );
  }

  return (
    <Pressable
      style={({ pressed }) => [
        { justifyContent: 'center', alignItems: 'center', opacity: pressed ? 0.72 : 1 },
        style,
      ]}
      onPress={(event) => {
        event.stopPropagation();
        open();
      }}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={`About ${APP_PREMIUM_NAME} blue mark`}
      accessibilityHint="Opens a popup explaining Pro features"
    >
      {mark}
    </Pressable>
  );
}
