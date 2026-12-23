import type { NavigatorScreenParams } from '@react-navigation/native';
import type { QuestionWithAnswers } from '../types/database';

export type ChatStackParamList = {
  Messages: undefined;
  ChatThread: {
    peerId: string;
    peerName: string;
    accentColor: string;
    peerAvatarUrl?: string | null;
    peerIsPremium?: boolean;
    conversationId?: string;
  };
  NewChat: undefined;
};

export type MainTabParamList = {
  SmartFeed: undefined;
  AIStudio:
    | {
        prefillImageUrl?: string;
        prefillVideoUrl?: string;
        prefillVideoThumbnailUrl?: string | null;
        prefillVideoDurationSec?: number | null;
        prefillText?: string;
        sourceAuthorName?: string;
        sourceAuthorAvatarUrl?: string | null;
        sourcePost?: QuestionWithAnswers;
        prefillNonce?: number;
      }
    | undefined;
  Chat: NavigatorScreenParams<ChatStackParamList> | undefined;
  Notifications: undefined;
};

export type LegalDocumentId = 'privacy' | 'terms';

export type AuthStackParamList = {
  Auth: undefined;
  EmailAuth: { initialMode?: 'signin' | 'signup'; initialEmail?: string } | undefined;
  LegalDocument: { document: LegalDocumentId };
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList>;
  /** Full-screen text/photo post detail pushed on the native stack (native swipe-back). */
  SmartFeedPostDetail: {
    post: QuestionWithAnswers;
    initialOpenAdvices?: boolean;
  };
  /** Full-screen video opened from Smart Feed card tap. */
  SmartFeedVideoDetail: {
    post: QuestionWithAnswers;
    /** Seek to this position (ms) when the video starts playing. */
    initialPositionMs?: number;
    /** Smart Feed snapshot for horizontal video paging context. */
    seedPosts?: QuestionWithAnswers[];
    initialOpenAdvices?: boolean;
  };
  CreateQuestion: undefined;
  UserProfile: {
    userId: string;
    initialTab?: 'posts' | 'saved' | 'followers' | 'following';
  };
  EditProfile: undefined;
  Settings: undefined;
  BlockedPeople: undefined;
  Search: {
    initialQuery?: string;
    initialTab?: 'users' | 'posts';
    /** Opened from Smart Feed profile drawer or header — show explicit back control. */
    fromProfileNav?: boolean;
  };
  Leaderboard: undefined;
  /** Post engagement analytics — reactions, advices, collections (author only). */
  Insights: { postId?: string };
  Usage: undefined;
  LegalDocument: { document: LegalDocumentId };
};
