import type { ComponentType } from 'react';
import type { Gesture } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';
import type { AiAnswer } from '../types/database';
import type { AiModelName } from '../types/models';

export type ImageViewerSplitSheetProps = {
  postId: string;
  adviceCount: number;
  aiAnswers?: AiAnswer[];
  initialTab?: 'advice' | 'ai_responses';
  initialModel?: AiModelName | null;
  presentation?: 'inline' | 'sheet';
  sheetHost?: 'modal' | 'overlay';
  sheetScrollOffsetY?: SharedValue<number>;
  sheetHeaderPanGesture?: ReturnType<typeof Gesture.Pan>;
  sheetScrollDismissGesture?: ReturnType<typeof Gesture.Pan>;
  onClose?: () => void;
  onUserPress?: (userId: string) => void;
};

let registeredComponent: ComponentType<ImageViewerSplitSheetProps> | null = null;

export function registerImageViewerSplitSheet(comp: ComponentType<ImageViewerSplitSheetProps>) {
  registeredComponent = comp;
}

export function getImageViewerSplitSheet(): ComponentType<ImageViewerSplitSheetProps> | null {
  return registeredComponent;
}
