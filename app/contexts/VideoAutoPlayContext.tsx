import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface VideoAutoPlayContextValue {
  autoPlayVideo: boolean;
  setAutoPlayVideo: (value: boolean) => void;
}

const VideoAutoPlayContext = createContext<VideoAutoPlayContextValue>({
  autoPlayVideo: true,
  setAutoPlayVideo: () => {},
});

const STORAGE_KEY = '@flip_auto_play_video';

export function VideoAutoPlayProvider({ children }: { children: React.ReactNode }) {
  const [autoPlayVideo, setAutoPlayState] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((stored) => {
      if (stored !== null) {
        setAutoPlayState(stored === 'true');
      }
    });
  }, []);

  const setAutoPlayVideo = useCallback((value: boolean) => {
    setAutoPlayState(value);
    void AsyncStorage.setItem(STORAGE_KEY, String(value));
  }, []);

  const value = useMemo(
    () => ({ autoPlayVideo, setAutoPlayVideo }),
    [autoPlayVideo, setAutoPlayVideo],
  );

  return (
    <VideoAutoPlayContext.Provider value={value}>
      {children}
    </VideoAutoPlayContext.Provider>
  );
}

export function useVideoAutoPlay() {
  return useContext(VideoAutoPlayContext);
}
