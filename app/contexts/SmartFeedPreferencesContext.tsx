import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SmartFeedPreferencesContextValue {
  swipeDownToAdvice: boolean;
  setSwipeDownToAdvice: (value: boolean) => void;
  allInOneFeed: boolean;
  setAllInOneFeed: (value: boolean) => void;
}

const SmartFeedPreferencesContext = createContext<SmartFeedPreferencesContextValue>({
  swipeDownToAdvice: true,
  setSwipeDownToAdvice: () => {},
  allInOneFeed: false,
  setAllInOneFeed: () => {},
});

const SWIPE_DOWN_TO_ADVICE_KEY = '@flip_swipe_down_to_advice';
const ALL_IN_ONE_FEED_KEY = '@flip_all_in_one_smart_feed';

export function SmartFeedPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [swipeDownToAdvice, setSwipeDownToAdviceState] = useState(true);
  const [allInOneFeed, setAllInOneFeedState] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(SWIPE_DOWN_TO_ADVICE_KEY).then((stored) => {
      if (stored !== null) {
        setSwipeDownToAdviceState(stored === 'true');
      }
    });
    AsyncStorage.getItem(ALL_IN_ONE_FEED_KEY).then((stored) => {
      if (stored !== null) {
        setAllInOneFeedState(stored === 'true');
      }
    });
  }, []);

  const setSwipeDownToAdvice = useCallback((value: boolean) => {
    setSwipeDownToAdviceState(value);
    void AsyncStorage.setItem(SWIPE_DOWN_TO_ADVICE_KEY, String(value));
  }, []);

  const setAllInOneFeed = useCallback((value: boolean) => {
    setAllInOneFeedState(value);
    void AsyncStorage.setItem(ALL_IN_ONE_FEED_KEY, String(value));
  }, []);

  const value = useMemo(
    () => ({ swipeDownToAdvice, setSwipeDownToAdvice, allInOneFeed, setAllInOneFeed }),
    [swipeDownToAdvice, setSwipeDownToAdvice, allInOneFeed, setAllInOneFeed],
  );

  return (
    <SmartFeedPreferencesContext.Provider value={value}>
      {children}
    </SmartFeedPreferencesContext.Provider>
  );
}

export function useSmartFeedPreferences() {
  return useContext(SmartFeedPreferencesContext);
}
