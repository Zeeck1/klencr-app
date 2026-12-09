import Toast from 'react-native-toast-message';

export function showCopiedToast(message = 'Copied to clipboard'): void {
  Toast.show({
    type: 'copied',
    text1: message,
    position: 'bottom',
    bottomOffset: 108,
    visibilityTime: 2000,
  });
}
