import { StackActions, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { suspendSmartFeedVideoStream } from '../contexts/SmartFeedVideoActiveContext';
import type { QuestionWithAnswers } from '../types/database';
import type { SmartFeedPostFocusReturnTo } from './smartFeedPostFocus';
import { navigationRef } from '../navigation/navigationRef';

type OpenPostNavigation = Pick<NavigationProp<ParamListBase>, 'navigate'> & {
  push?: (name: string, params?: Record<string, unknown>) => void;
};

/** Open a post on the native stack (`SmartFeedPostDetail` for text/photo, `SmartFeedVideoDetail` for video). */
export function openPostInApp(
  navigation: OpenPostNavigation,
  post: QuestionWithAnswers,
  options?: {
    seedPosts?: QuestionWithAnswers[];
    initialPositionMs?: number;
    returnTo?: SmartFeedPostFocusReturnTo;
    asCard?: boolean;
    initialOpenAdvices?: boolean;
  },
): void {
  if (post.video_url && !options?.asCard) {
    // Avoid dual AVPlayers (feed card + scroll) for the same clip.
    suspendSmartFeedVideoStream();
    const params = {
      post,
      initialPositionMs: options?.initialPositionMs ?? 0,
      seedPosts: options?.seedPosts,
      ...(options?.initialOpenAdvices ? { initialOpenAdvices: true } : {}),
    };
    if (navigationRef.isReady()) {
      navigationRef.dispatch(StackActions.push('SmartFeedVideoDetail', params));
    } else if (typeof navigation.push === 'function') {
      navigation.push('SmartFeedVideoDetail', params);
    } else {
      navigation.navigate('SmartFeedVideoDetail', params);
    }
    return;
  }

  const params = {
    post,
    ...(options?.initialOpenAdvices ? { initialOpenAdvices: true } : {}),
  };
  if (navigationRef.isReady()) {
    navigationRef.dispatch(StackActions.push('SmartFeedPostDetail', params));
  } else if (typeof navigation.push === 'function') {
    navigation.push('SmartFeedPostDetail', params);
  } else {
    navigation.navigate('SmartFeedPostDetail', params);
  }
}
