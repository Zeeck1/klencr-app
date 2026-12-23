import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

/** Light tactile feedback when opening panels/sheets (e.g. Advice bar). */
export function triggerLightHaptic(): void {
  if (Platform.OS === 'web') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Crisp selection feedback when toggling reaction or like icons. */
export function triggerSelectionHaptic(): void {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync().catch(() => {});
}
