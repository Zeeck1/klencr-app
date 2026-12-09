import React from 'react';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAuth } from '../contexts/AuthContext';
import { ProfileScreen } from './ProfileScreen';
import { openPostInApp } from '../lib/openPostInApp';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function UserProfileStackScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'UserProfile'>>();
  const navigation = useNavigation<Nav>();
  const { user } = useAuth();
  const profileUserId = route.params.userId;

  return (
    <ProfileScreen
      profileUserId={profileUserId}
      currentUserId={user?.id}
      isOwnProfile={profileUserId === user?.id}
      initialActiveTab={route.params.initialTab}
      onBackPress={() => navigation.goBack()}
      onPostPress={(post, feedPosts) => {
        openPostInApp(navigation, post, { seedPosts: feedPosts });
      }}
      onVideoTap={(post, positionMs, feedPosts) => {
        openPostInApp(navigation, post, { seedPosts: feedPosts, initialPositionMs: positionMs });
      }}
      onUserPress={(userId) => navigation.push('UserProfile', { userId })}
      onEditProfilePress={profileUserId === user?.id ? () => navigation.navigate('EditProfile') : undefined}
      onSettingsPress={profileUserId === user?.id ? () => navigation.navigate('Settings') : undefined}
      onInsightsPress={profileUserId === user?.id ? () => navigation.navigate('Insights', {}) : undefined}
      onOpenPostInsights={
        profileUserId === user?.id
          ? (postId) => navigation.navigate('Insights', { postId })
          : undefined
      }
    />
  );
}
