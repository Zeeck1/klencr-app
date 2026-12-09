import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SmartFeedPreferencesContextValue {
  swipeDownToAdvice: boolean;
  setSwipeDownToAdvice: (value: boolean) => void;
}

const SmartFeedPreferencesContext = createContext<SmartFeedPreferencesContextValue>({
  swipeDownToAdvice: true,
  setSwipeDownToAdvice: () => {},
});

const SWIPE_DOWN_TO_ADVICE_KEY = '@flip_swipe_down_to_advice';

export function SmartFeedPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [swipeDownToAdvice, setSwipeDownToAdviceState] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(SWIPE_DOWN_TO_ADVICE_KEY).then((stored) => {
      if (stored !== null) {
        setSwipeDownToAdviceState(stored === 'true');
      }
    });
  }, []);

  const setSwipeDownToAdvice = useCallback((value: boolean) => {
    setSwipeDownToAdviceState(value);
    void AsyncStorage.setItem(SWIPE_DOWN_TO_ADVICE_KEY, String(value));
  }, []);

  const value = useMemo(
    () => ({ swipeDownToAdvice, setSwipeDownToAdvice }),
    [swipeDownToAdvice, setSwipeDownToAdvice],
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
