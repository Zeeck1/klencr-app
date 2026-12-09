import AsyncStorage from '@react-native-async-storage/async-storage';

const HINT_VERSION = 1;

function swipeHintKey(userId: string) {
  return `@flip/onboarding/smart-feed-swipe/v${HINT_VERSION}/${userId}`;
}

export async function hasSeenSmartFeedSwipeHint(userId: string): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(swipeHintKey(userId));
    return value === '1';
  } catch {
    return false;
  }
}

export async function markSmartFeedSwipeHintSeen(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(swipeHintKey(userId), '1');
  } catch {
    // Non-critical — hint may show again next session.
  }
}
