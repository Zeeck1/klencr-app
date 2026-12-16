import React, { useCallback, useEffect, useRef } from 'react';
import {
  useNavigation,
  useRoute,
  useIsFocused,
  useFocusEffect,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { SmartFeedFullViewVideoSheet } from '../components/SmartFeedFullViewVideoSheet';
import { suspendSmartFeedVideoStream } from '../contexts/SmartFeedVideoActiveContext';
import type { RootStackParamList } from '../navigation/types';
import { setSmartFeedVideoHandoff } from '../lib/smartFeedVideoHandoff';
import { getSharedVideoPlayerCurrentTimeMs } from '../lib/sharedVideoPlayerPool';

type SmartFeedVideoDetailRoute = RouteProp<RootStackParamList, 'SmartFeedVideoDetail'>;
type Nav = NativeStackNavigationProp<RootStackParamList, 'SmartFeedVideoDetail'>;

export function SmartFeedVideoDetailScreen() {
  const route = useRoute<SmartFeedVideoDetailRoute>();
  const navigation = useNavigation<Nav>();
  const isFocused = useIsFocused();
  const { post, initialPositionMs = 0, seedPosts, initialOpenAdvices = false } = route.params;
  const returningToSmartFeed = Boolean(seedPosts && seedPosts.length > 0);
  const handoffPersistedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (returningToSmartFeed) {
        suspendSmartFeedVideoStream();
      }
      handoffPersistedRef.current = false;
    }, [returningToSmartFeed]),
  );

  const persistHandoff = useCallback(
    (fallbackMs?: number) => {
      if (!returningToSmartFeed || handoffPersistedRef.current) return;
      handoffPersistedRef.current = true;
      const liveMs =
        getSharedVideoPlayerCurrentTimeMs(post.video_url) ?? fallbackMs ?? initialPositionMs;
      setSmartFeedVideoHandoff(post.id, liveMs);
    },
    [initialPositionMs, post.id, post.video_url, returningToSmartFeed],
  );

  useEffect(() => {
    if (!returningToSmartFeed) return undefined;
    return navigation.addListener('beforeRemove', () => persistHandoff());
  }, [navigation, persistHandoff, returningToSmartFeed]);

  const handleFinishClose = useCallback(
    (lastPositionMs: number) => {
      persistHandoff(lastPositionMs);
      navigation.goBack();
    },
    [navigation, persistHandoff],
  );

  const handleOpenUserProfile = useCallback(
    (userId: string) => {
      navigation.push('UserProfile', { userId });
    },
    [navigation],
  );

  const handleImmediateExit = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <SmartFeedFullViewVideoSheet
      post={post}
      initialPositionMs={initialPositionMs}
      isFocused={isFocused}
      keepPlayingOnClose={returningToSmartFeed}
      onFinishClose={handleFinishClose}
      onOpenUserProfile={handleOpenUserProfile}
      onPostDeleted={handleImmediateExit}
      onAuthorBlocked={handleImmediateExit}
      initialOpenAdvices={initialOpenAdvices}
    />
  );
}
