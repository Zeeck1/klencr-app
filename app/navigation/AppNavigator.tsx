import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import * as SplashScreen from 'expo-splash-screen';

import { useAuth } from '../contexts/AuthContext';
import {
  SmartFeedFullViewOverlayProvider,
  useSmartFeedFullViewOverlay,
} from '../contexts/SmartFeedFullViewOverlayContext';
import { useTheme } from '../contexts/ThemeContext';
import { useUnreadNotificationCount } from '../hooks/useUnreadNotificationCount';
import { useUnreadChatCount } from '../hooks/useUnreadChatCount';
import { useChatPresenceBroadcast } from '../hooks/useChatPresence';
import { useLiveMessageNotifications } from '../hooks/useLiveMessageNotifications';
import { flushPendingPushNavigation, usePushNotifications } from '../hooks/usePushNotifications';
import { navigationRef } from './navigationRef';
import { AppLaunchLoader } from '../components/AppLaunchLoader';

import { AuthScreen } from '../screens/AuthScreen';
import { EmailAuthScreen } from '../screens/EmailAuthScreen';
import { SmartFeedScreen } from '../screens/SmartFeedScreen';
import { CreateQuestionScreen } from '../screens/CreateQuestionScreen';
import { SmartFeedPostDetailScreen } from '../screens/SmartFeedPostDetailScreen';
import { SmartFeedVideoDetailScreen } from '../screens/SmartFeedVideoDetailScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { EditProfileScreen } from '../screens/EditProfileScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { UserProfileStackScreen } from '../screens/UserProfileStackScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { LeaderboardScreen } from '../screens/LeaderboardScreen';
import { InsightsScreen } from '../screens/InsightsScreen';
import { FlipHeaderTitle } from '../components/FlipHeaderTitle';
import { FloatingTabBar } from '../components/FloatingTabBar';
import { ChatListScreen } from '../screens/ChatListScreen';
import { ChatListLiveSync } from '../components/ChatListLiveSync';
import { ChatThreadScreen } from '../screens/ChatThreadScreen';
import { NewChatScreen } from '../screens/NewChatScreen';
import { BlockedPeopleScreen } from '../screens/BlockedPeopleScreen';
import { AIStudioScreen } from '../screens/AIStudioScreen';
import { UsageScreen } from '../screens/UsageScreen';
import { LegalDocumentScreen } from '../screens/LegalDocumentScreen';

import type { RootStackParamList, ChatStackParamList, AuthStackParamList } from './types';
import { FontSize, tabBarOuterStyle } from '../constants/theme';
import { getLegalDocument } from '../constants/legalDocuments';

export type { RootStackParamList };

void SplashScreen.preventAutoHideAsync().catch(() => { });

function ChatPresenceBroadcaster() {
  useChatPresenceBroadcast();
  return null;
}

function LiveMessageNotificationListener() {
  const { user } = useAuth();
  useLiveMessageNotifications(user?.id);
  return null;
}

function PushNotificationListener() {
  const { user } = useAuth();
  usePushNotifications(user?.id);
  return null;
}

const AuthStack = createStackNavigator<AuthStackParamList>();
const NativeStack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();
const ChatStackNav = createNativeStackNavigator<ChatStackParamList>();

function ChatTab() {
  const { colors } = useTheme();
  return (
    <>
      <ChatListLiveSync />
      <ChatStackNav.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.headerBackground },
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: '700', color: colors.text, fontSize: FontSize.lg },
          headerTintColor: colors.primary,
        }}
      >
        <ChatStackNav.Screen name="Messages" component={ChatListScreen} options={{ headerShown: false }} />
        <ChatStackNav.Screen
          name="ChatThread"
          component={ChatThreadScreen}
          options={{
            headerBackTitle: '',
            headerTitleAlign: 'left',
          }}
        />
        <ChatStackNav.Screen
          name="NewChat"
          component={NewChatScreen}
          options={{
            headerTitle: 'New Message',
          }}
        />
      </ChatStackNav.Navigator>
    </>
  );
}

function SmartFeedTab({ navigation }: { navigation: any }) {
  const { user } = useAuth();
  const { openFullViewVideo } = useSmartFeedFullViewOverlay();
  return (
    <SmartFeedScreen
      userId={user?.id}
      onVideoTap={(post, positionMs) => {
        openFullViewVideo(post, positionMs);
      }}
      onUserPress={(userId) => navigation.navigate('UserProfile', { userId })}
      onCreatePress={() => navigation.navigate('CreateQuestion')}
    />
  );
}

function NotificationsTab() {
  const { user } = useAuth();
  return <NotificationsScreen userId={user?.id ?? ''} />;
}

function BlockedPeopleRoute() {
  const { user } = useAuth();
  const { colors } = useTheme();

  if (!user?.id) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return <BlockedPeopleScreen userId={user.id} />;
}

function BottomTabs() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const unreadCount = useUnreadNotificationCount(user?.id);
  const unreadChatCount = useUnreadChatCount(user?.id);

  return (
    <View style={{ flex: 1 }}>
      <SmartFeedFullViewOverlayProvider>
        <Tab.Navigator
          initialRouteName="SmartFeed"
          tabBar={(props) => <FloatingTabBar {...props} />}
          screenOptions={{
            headerShown: true,
            tabBarShowLabel: false,
            headerStyle: {
              backgroundColor: colors.headerBackground,
              shadowColor: 'transparent',
              elevation: 0,
            },
            headerTitleStyle: {
              fontWeight: '700' as const,
              fontSize: FontSize.xl,
              color: colors.text,
            },
            tabBarStyle: tabBarOuterStyle(colors),
            freezeOnBlur: true,
          }}
        >
          <Tab.Screen
            name="SmartFeed"
            component={SmartFeedTab}
            options={{
              headerShown: false,
              /** Keep video players warm so tab switches resume instead of freezing on a black frame. */
              freezeOnBlur: false,
            }}
          />
          <Tab.Screen
            name="AIStudio"
            component={AIStudioScreen}
            options={{
              headerShown: false,
              /** Studio is fullscreen; hide tab bar while this tab is focused */
              tabBarStyle: { display: 'none', height: 0 },
              /** Important when the composer keyboard is open: freezeOnBlur freezes the subtree and RN can leave bogus flex layout after tab switches. */
              freezeOnBlur: false,
            }}
          />
          <Tab.Screen
            name="Chat"
            component={ChatTab}
            options={{
              headerShown: false,
              tabBarAccessibilityLabel: 'Chat',
              tabBarBadge: unreadChatCount > 0 ? unreadChatCount : undefined,
              tabBarBadgeStyle: unreadChatCount > 0 ? { backgroundColor: '#EF4444', color: '#fff', fontSize: 11, fontWeight: '700' } : undefined,
            }}
          />
          <Tab.Screen
            name="Notifications"
            component={NotificationsTab}
            options={{
              headerTitle: () => <FlipHeaderTitle />,
              headerTitleAlign: 'center',
              tabBarBadge: unreadCount > 0 ? unreadCount : undefined,
            }}
          />
        </Tab.Navigator>
      </SmartFeedFullViewOverlayProvider>
    </View>
  );
}

export function AppNavigator() {
  const {
    session,
    initializing,
    authLoading,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    signInWithApple,
  } = useAuth();
  const { colors, isDark } = useTheme();

  useEffect(() => {
    if (initializing) return;
    SplashScreen.setOptions({ fade: true, duration: 420 });
    void SplashScreen.hideAsync().catch(() => { });
  }, [initializing]);

  const navTheme = isDark
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: colors.background, card: colors.headerBackground, text: colors.text, primary: colors.primary, border: colors.border } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.background, card: colors.headerBackground, text: colors.text, primary: colors.primary, border: colors.border } };

  if (initializing) {
    return <AppLaunchLoader />;
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={flushPendingPushNavigation}
    >
      {session ? <ChatPresenceBroadcaster /> : null}
      {session ? <LiveMessageNotificationListener /> : null}
      {session ? <PushNotificationListener /> : null}
      {!session ? (
        <AuthStack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: colors.headerBackground },
            headerShadowVisible: false,
            headerTitleStyle: { fontWeight: '700', fontSize: FontSize.lg, color: colors.text },
            headerTintColor: colors.primary,
            headerBackTitle: 'Back',
          }}
        >
          <AuthStack.Screen name="Auth" options={{ headerShown: false }}>
            {() => (
              <AuthScreen
                onSignInEmail={signInWithEmail}
                onSignUpEmail={signUpWithEmail}
                onSignInGoogle={signInWithGoogle}
                onSignInApple={signInWithApple}
                loading={authLoading}
              />
            )}
          </AuthStack.Screen>
          <AuthStack.Screen name="EmailAuth" options={{ headerShown: false }}>
            {({ route }) => (
              <EmailAuthScreen
                initialMode={route.params?.initialMode}
                initialEmail={route.params?.initialEmail}
                onSignInEmail={signInWithEmail}
                onSignUpEmail={signUpWithEmail}
                loading={authLoading}
              />
            )}
          </AuthStack.Screen>
          <AuthStack.Screen
            name="LegalDocument"
            component={LegalDocumentScreen}
            options={({ route }) => ({
              headerShown: true,
              headerTitle: getLegalDocument(route.params.document).title,
            })}
          />
        </AuthStack.Navigator>
      ) : (
        <NativeStack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: colors.headerBackground },
            headerShadowVisible: false,
            headerTitleStyle: { fontWeight: '700', fontSize: FontSize.lg, color: colors.text },
            headerTintColor: colors.primary,
            headerBackTitle: 'Back',
            animation: 'slide_from_right',
          }}
        >
          <NativeStack.Screen name="Main" component={BottomTabs} options={{ headerShown: false }} />
          <NativeStack.Screen
            name="SmartFeedPostDetail"
            component={SmartFeedPostDetailScreen}
            options={{
              headerShown: false,
              gestureEnabled: true,
              fullScreenGestureEnabled: true,
              animation: 'slide_from_right',
            }}
          />
          <NativeStack.Screen
            name="SmartFeedVideoDetail"
            component={SmartFeedVideoDetailScreen}
            options={{
              headerShown: false,
              presentation: 'transparentModal',
              animation: 'none',
              gestureEnabled: false,
            }}
          />
          <NativeStack.Screen name="CreateQuestion" component={CreateQuestionScreen} options={{ headerTitle: 'Ask a Question' }} />
          <NativeStack.Screen name="UserProfile" component={UserProfileStackScreen} options={{ headerShown: false }} />
          <NativeStack.Screen name="EditProfile" component={EditProfileScreen} options={{ headerTitle: 'Edit profile' }} />
          <NativeStack.Screen name="Settings" component={SettingsScreen} options={{ headerTitle: 'Settings' }} />
          <NativeStack.Screen
            name="BlockedPeople"
            component={BlockedPeopleRoute}
            options={{ headerShown: false }}
          />
          <NativeStack.Screen name="Search" component={SearchScreen} options={{ headerTitle: 'Search' }} />
          <NativeStack.Screen
            name="Leaderboard"
            component={LeaderboardScreen}
            options={{ headerTitle: 'Leaderboard' }}
          />
          <NativeStack.Screen
            name="Insights"
            component={InsightsScreen}
            options={{ headerTitle: 'Insights' }}
          />
          <NativeStack.Screen name="Usage" component={UsageScreen} options={{ headerTitle: 'AI usage' }} />
          <NativeStack.Screen
            name="LegalDocument"
            component={LegalDocumentScreen}
            options={({ route }) => ({
              headerTitle: getLegalDocument(route.params.document).title,
            })}
          />
        </NativeStack.Navigator>
      )}
    </NavigationContainer>
  );
}
