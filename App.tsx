import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableFreeze } from 'react-native-screens';

enableFreeze(true);
import { StyleSheet } from 'react-native';
import Toast from 'react-native-toast-message';
import { ThemeProvider, useTheme } from './app/contexts/ThemeContext';
import { VideoAutoPlayProvider } from './app/contexts/VideoAutoPlayContext';
import { SmartFeedPreferencesProvider } from './app/contexts/SmartFeedPreferencesContext';
import { AuthProvider } from './app/contexts/AuthContext';
import { AppNavigator } from './app/navigation/AppNavigator';
import { PremiumBlueMarkInfoProvider } from './app/components/PremiumBlueMarkInfoModal';
import { useAppUsageTimeTracker } from './app/hooks/useAppUsageTimeTracker';
import { warmVideoSubsystem } from './app/lib/videoPrefetch';
import { toastConfig } from './app/lib/toastConfig';
import { configurePushNotificationHandler } from './app/lib/pushNotifications';

configurePushNotificationHandler();

// Warm the audio session and video cache directory at module load time —
// before any screen mounts — so the first video plays without a cold-start stall.
warmVideoSubsystem();

function AppContent() {
  const { isDark } = useTheme();
  useAppUsageTimeTracker();

  return (
    <GestureHandlerRootView style={styles.container}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <PremiumBlueMarkInfoProvider>
        <AppNavigator />
      </PremiumBlueMarkInfoProvider>
      <Toast config={toastConfig} />
    </GestureHandlerRootView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <VideoAutoPlayProvider>
          <SmartFeedPreferencesProvider>
            <AuthProvider>
              <AppContent />
            </AuthProvider>
          </SmartFeedPreferencesProvider>
        </VideoAutoPlayProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
