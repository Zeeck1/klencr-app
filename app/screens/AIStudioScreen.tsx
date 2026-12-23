import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  StyleSheet,
  Platform,
  Keyboard,
  type LayoutChangeEvent,
  ActivityIndicator,
  Alert,
  Animated,
  useWindowDimensions,
  BackHandler,
  Modal,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { getDocumentAsync } from '../lib/documentPicker';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { formatDistanceToNow } from 'date-fns';

import * as Clipboard from 'expo-clipboard';
import { parseStoredAiAnswer, sanitizeClientErrorMessage } from '../lib/aiAnswerErrors';
import { sanitizeAiResponseText } from '../lib/sanitizeAiResponseText';
import { chatMessageTextStyle } from '../lib/multilingualText';
import { showCopiedToast } from '../lib/copyToast';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import type { MainTabParamList } from '../navigation/types';
import { supabase } from '../lib/supabase';
import { askAi, fetchAiStudioResponseFeedback, fetchPostById, getAiStudioDailyQuota, saveAiStudioResponseFeedback, shareStudioTurnToFeed, uploadQuestionImage, uploadQuestionVideo, uploadQuestionVideoThumbnail } from '../lib/api';
import { pickAndPrepareVideo } from '../lib/videoUpload';
import { generateLocalVideoThumbnail } from '../lib/videoThumbnail';
import * as FileSystem from 'expo-file-system/legacy';
import { AiStudioComposerMediaPreview } from '../components/AiStudioComposerMediaPreview';
import { CachedImageViewer, makeImageViewerHeader } from '../components/ImageViewerSafeHeader';
import { Video, ResizeMode } from '../lib/expoAvCompat';
import { useSmartFeedFullViewOverlay } from '../contexts/SmartFeedFullViewOverlayContext';
import { setSmartFeedHeroRect } from '../contexts/SmartFeedVideoActiveContext';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  AI_STUDIO_DEFAULT_MODEL,
  AI_STUDIO_MODEL_ORDER,
  type AiModelName,
} from '../types/models';
import { useAiModelLabels } from '../hooks/useAiModelLabels';
import { useAiModelTier } from '../hooks/useAiModelTier';
import { usePremiumAiUsage } from '../hooks/usePremiumAiUsage';
import { useSubscription } from '../hooks/useSubscription';
import { PremiumAiUsageBar } from '../components/PremiumAiUsageBar';
import { AiModelTierSelector } from '../components/AiModelTierSelector';
import { PremiumUpgradeModal } from '../components/PremiumUpgradeModal';
import { RewardedAdsGateModal } from '../components/RewardedAdsGateModal';
import { requiresRewardedAdsForUpload, useRewardedAdsGate } from '../hooks/useRewardedAdsGate';
import type { AIAttachment, AIStudioSharedPost, AIStudioTurn, AIStudioChatSessionStored } from '../types/aiStudio';
import {
  aiStudioActiveSessionKey,
  loadAiStudioSessions,
  newSessionId,
  removeAiStudioSession,
  upsertAiStudioSession,
  deriveSessionTitle,
} from '../lib/aiStudioStorage';
import type { ThemeColors } from '../constants/theme';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { AiResponseWithLinks } from '../components/AiResponseWithLinks';
import { UserMessageBubble } from '../components/UserMessageBubble';
import { VideoPosterImage } from '../components/VideoPosterImage';
import { AiStudioStatusBubble } from '../components/AiStudioStatusBubble';
import { AiModelLogo } from '../components/AiModelLogo';
import { FlipHeaderTitle } from '../components/FlipHeaderTitle';
import { AiStudioShareToFeedSheet } from '../components/AiStudioShareToFeedSheet';
import { openPostInApp } from '../lib/openPostInApp';
import {
  abortAiStudioSpeechInput,
  isAiStudioSpeechInputAvailable,
  mergeVoiceTranscript,
  startAiStudioSpeechInput,
  stopAiStudioSpeechInput,
} from '../lib/aiStudioSpeechInput';
import type { PostVisibility, QuestionWithAnswers } from '../types/database';
import {
  defaultAiStudioDailyQuota,
  formatAiStudioDailyQuotaLabel,
  type AiStudioDailyQuota,
} from '../constants/aiStudioDailyQuota';

// ─── Constants ────────────────────────────────────────────────────────────────

const MODEL_ORDER = AI_STUDIO_MODEL_ORDER;
const DEFAULT_MODEL = AI_STUDIO_DEFAULT_MODEL;
const KLENCR_HEADER_LOGO = require('../../assets/images/Flip-logo.png');

/** Scroll distance from latest anchor for auto-follow behavior. */
const FOLLOW_LATEST_THRESHOLD = 700;
/** Hide scroll control when close enough to the real list bottom. */
const SCROLL_BOTTOM_THRESHOLD = 160;

function computeShowScrollToLatest(
  offsetY: number,
  contentHeight: number,
  layoutHeight: number,
  turnCount: number,
): boolean {
  if (turnCount <= 0 || layoutHeight <= 0) return false;

  const distanceFromBottom = contentHeight - layoutHeight - offsetY;
  return distanceFromBottom > SCROLL_BOTTOM_THRESHOLD;
}

function primaryModelForTurn(turn: AIStudioTurn): AiModelName {
  const hit = turn.selectedModels.find((m) => MODEL_ORDER.includes(m));
  return hit ?? DEFAULT_MODEL;
}

async function hydrateSharedTurns(turns: AIStudioTurn[]): Promise<AIStudioTurn[]> {
  const ids = [...new Set(turns.map((t) => t.questionId).filter(Boolean))] as string[];
  if (ids.length === 0) return turns;

  const { data, error } = await supabase
    .from('questions')
    .select('id, is_published')
    .in('id', ids);

  if (error || !data) return turns;

  const published = new Set(data.filter((q) => q.is_published).map((q) => q.id));
  return turns.map((t) =>
    t.questionId && published.has(t.questionId) ? { ...t, sharedToFeed: true } : t,
  );
}

async function hydrateTurnFeedback(turns: AIStudioTurn[]): Promise<AIStudioTurn[]> {
  const questionIds = turns.map((t) => t.questionId).filter(Boolean) as string[];
  if (questionIds.length === 0) return turns;

  const remote = await fetchAiStudioResponseFeedback(questionIds);
  if (Object.keys(remote).length === 0) return turns;

  return turns.map((turn) => {
    if (!turn.questionId) return turn;
    const remoteForTurn = remote[turn.questionId];
    if (!remoteForTurn) return turn;

    let changed = false;
    const responses = { ...turn.responses };
    for (const model of MODEL_ORDER) {
      const current = responses[model];
      const remoteFb = remoteForTurn[model];
      if (!current || !remoteFb || current.feedback) continue;
      responses[model] = { ...current, feedback: remoteFb };
      changed = true;
    }
    return changed ? { ...turn, responses } : turn;
  });
}

async function hydrateStudioTurns(turns: AIStudioTurn[]): Promise<AIStudioTurn[]> {
  const shared = await hydrateSharedTurns(turns);
  return hydrateTurnFeedback(shared);
}

const POLL_INTERVAL = 1_500;
const POLL_MAX_ATTEMPTS = 40;

function toSingleModelSet(models: AiModelName[]): Set<AiModelName> {
  const hit = models.find((m) => MODEL_ORDER.includes(m));
  return new Set([hit ?? DEFAULT_MODEL]);
}

/** Label for the model dropdown trigger */
function formatModelSelectionSummary(
  selected: Set<AiModelName>,
  labelFor: (model: AiModelName) => string,
): string {
  if (selected.size === MODEL_ORDER.length) return 'All models';
  if (selected.size === 1) {
    const id = MODEL_ORDER.find((m) => selected.has(m));
    return id ? labelFor(id) : 'Select models';
  }
  const names = MODEL_ORDER.filter((m) => selected.has(m)).map((m) => labelFor(m));
  return names.join(' · ');
}

function AttachmentPill({
  attachment,
  onRemove,
  isDark,
}: {
  attachment: AIAttachment;
  onRemove: () => void;
  isDark: boolean;
}) {
  const bg = isDark ? 'rgba(255,255,255,0.08)' : '#F2F2F7';
  const textColor = isDark ? '#E5E5EA' : '#1C1C1E';

  const icon =
    attachment.type === 'audio' ? 'mic' : 'document-attach';
  const label =
    attachment.type === 'audio'
      ? `Audio (${Math.round((attachment.durationMs ?? 0) / 1000)}s)`
      : attachment.name.length > 22
        ? attachment.name.slice(0, 20) + '…'
        : attachment.name;

  return (
    <View style={[styles.attachPill, styles.attachPillFile, { backgroundColor: bg }]}>
      <Ionicons name={icon as any} size={16} color={isDark ? '#8E8E93' : '#6B7280'} />
      <Text style={[styles.attachPillLabel, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
      <TouchableOpacity
        onPress={onRemove}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="close-circle" size={16} color={isDark ? '#FF453A' : '#EF4444'} />
      </TouchableOpacity>
    </View>
  );
}

/** Plain AI reply — left-aligned text on background, no bubble. */
function AiResponseBlock({
  model: _model,
  modelLabel,
  response,
  isDark,
  colors,
  onRetry,
  onShare,
  sharing,
  shared,
  feedback = null,
  onFeedbackChange,
}: {
  model: AiModelName;
  modelLabel: string;
  response: { text: string; loading: boolean; error?: string };
  isDark: boolean;
  colors: ThemeColors;
  onRetry?: () => void;
  onShare?: () => void;
  sharing?: boolean;
  shared?: boolean;
  feedback?: 'up' | 'down' | null;
  onFeedbackChange?: (next: 'up' | 'down' | null) => void;
}) {
  const displayResponse = useMemo(() => {
    if (response.error || response.loading || !response.text?.trim()) return response;
    const parsed = parseStoredAiAnswer(response.text);
    if (parsed.kind === 'error') {
      return { ...response, text: '', error: parsed.text };
    }
    return response;
  }, [response]);

  const textColor = isDark ? '#FFFFFF' : '#1C1C1E';
  const iconColor = isDark ? 'rgba(255,255,255,0.48)' : 'rgba(60,60,67,0.48)';
  const iconActiveColor = isDark ? '#FFFFFF' : colors.primary;

  const handleCopy = useCallback(async () => {
    if (!displayResponse.text) return;
    await Clipboard.setStringAsync(sanitizeAiResponseText(displayResponse.text));
    showCopiedToast();
  }, [displayResponse.text]);

  const aiTextStyle = useMemo(
    () => chatMessageTextStyle([styles.aiResponseText, { color: textColor }]),
    [textColor],
  );

  type DisplayPhase = 'thinking' | 'showingResults' | 'content';
  const [displayPhase, setDisplayPhase] = useState<DisplayPhase>(
    displayResponse.loading ? 'thinking' : 'content',
  );
  const wasLoadingRef = useRef(displayResponse.loading);
  const contentFadeAnim = useRef(new Animated.Value(displayResponse.loading ? 0 : 1)).current;

  useEffect(() => {
    if (displayResponse.loading) {
      wasLoadingRef.current = true;
      contentFadeAnim.setValue(0);
      setDisplayPhase('thinking');
      return;
    }
    if (displayResponse.error) {
      wasLoadingRef.current = false;
      setDisplayPhase('content');
      return;
    }
    if (!displayResponse.text?.trim()) {
      setDisplayPhase('content');
      return;
    }
    if (wasLoadingRef.current) {
      wasLoadingRef.current = false;
      setDisplayPhase('showingResults');
      const timer = setTimeout(() => setDisplayPhase('content'), 650);
      return () => clearTimeout(timer);
    }
    setDisplayPhase('content');
  }, [displayResponse.loading, displayResponse.text, displayResponse.error]);

  useEffect(() => {
    if (displayResponse.error || displayPhase !== 'content' || !displayResponse.text?.trim()) return;
    contentFadeAnim.setValue(0);
    Animated.timing(contentFadeAnim, {
      toValue: 1,
      duration: 420,
      useNativeDriver: true,
    }).start();
  }, [contentFadeAnim, displayPhase, displayResponse.error, displayResponse.text]);

  const showStatusBubble =
    !displayResponse.error && (displayPhase === 'thinking' || displayPhase === 'showingResults');
  const showContent = !displayResponse.error && displayPhase === 'content';

  return (
    <View style={styles.aiMessageBlock}>
      {showStatusBubble ? (
        <AiStudioStatusBubble
          phase={displayPhase === 'thinking' ? 'thinking' : 'showingResults'}
          isDark={isDark}
          colors={colors}
        />
      ) : null}
      {displayResponse.error ? (
        <View>
          <Text style={[styles.modelCardError, { color: colors.error }]}>{displayResponse.error}</Text>
          {onRetry ? (
            <TouchableOpacity
              onPress={onRetry}
              style={[styles.retryBtn, { borderColor: `${colors.primary}44`, backgroundColor: `${colors.primary}12` }]}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Retry"
            >
              <Ionicons name="refresh" size={14} color={colors.primary} />
              <Text style={[styles.retryBtnText, { color: colors.primary }]}>Retry</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : showContent ? (
        <Animated.View
          style={[
            styles.aiResponseFadeIn,
            {
              opacity: contentFadeAnim,
              transform: [
                {
                  translateY: contentFadeAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [10, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <AiResponseWithLinks
            text={displayResponse.text}
            isDark={isDark}
            colors={colors}
            textStyle={aiTextStyle}
          />

          <View style={styles.aiActionRow}>
            <Pressable
              onPress={() => onFeedbackChange?.(feedback === 'up' ? null : 'up')}
              hitSlop={10}
              style={styles.aiActionBtn}
              accessibilityRole="button"
              accessibilityLabel="Good response"
            >
              <Ionicons
                name={feedback === 'up' ? 'thumbs-up' : 'thumbs-up-outline'}
                size={18}
                color={feedback === 'up' ? iconActiveColor : iconColor}
              />
            </Pressable>
            <Pressable
              onPress={() => onFeedbackChange?.(feedback === 'down' ? null : 'down')}
              hitSlop={10}
              style={styles.aiActionBtn}
              accessibilityRole="button"
              accessibilityLabel="Bad response"
            >
              <Ionicons
                name={feedback === 'down' ? 'thumbs-down' : 'thumbs-down-outline'}
                size={18}
                color={feedback === 'down' ? iconActiveColor : iconColor}
              />
            </Pressable>
            <Pressable
              onPress={handleCopy}
              hitSlop={10}
              style={styles.aiActionBtn}
              accessibilityRole="button"
              accessibilityLabel="Copy response"
            >
              <Ionicons name="copy-outline" size={18} color={iconColor} />
            </Pressable>
            {onShare ? (
              <Pressable
                onPress={onShare}
                hitSlop={10}
                style={styles.aiActionBtn}
                disabled={sharing}
                accessibilityRole="button"
                accessibilityLabel={shared ? 'Shared to Smart Feed' : 'Share to Smart Feed'}
              >
                {sharing ? (
                  <ActivityIndicator size="small" color={iconColor} />
                ) : (
                  <Ionicons
                    name={shared ? 'checkmark-circle' : 'share-outline'}
                    size={18}
                    color={shared ? colors.success : iconColor}
                  />
                )}
              </Pressable>
            ) : null}
          </View>

          <Text style={[styles.aiDisclaimer, { color: isDark ? 'rgba(255,255,255,0.38)' : colors.textTertiary }]}>
            {modelLabel}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** One exchange: your message + one AI reply. */
function ChatTurnItem({
  turn,
  isDark,
  colors,
  labelFor,
  onRetryModel,
  onEditTurn,
  onShareTurn,
  onResponseFeedback,
  sharingTurnId,
}: {
  turn: AIStudioTurn;
  isDark: boolean;
  colors: ThemeColors;
  labelFor: (model: AiModelName, openrouterModelId?: string | null) => string;
  onRetryModel?: (turnId: string, questionId: string, model: AiModelName) => void;
  onEditTurn?: (turnId: string) => void;
  onShareTurn?: (turnId: string, questionId: string) => void;
  onResponseFeedback?: (turnId: string, model: AiModelName, feedback: 'up' | 'down' | null) => void;
  sharingTurnId?: string | null;
}) {
  const primaryModel = primaryModelForTurn(turn);
  const resp = turn.responses[primaryModel] ?? { text: '', loading: true };
  const modelLabel = labelFor(primaryModel, resp.openrouterModelId);
  const canShare =
    Boolean(turn.questionId) &&
    !resp.loading &&
    !resp.error &&
    Boolean(resp.text?.trim());
  const sharing = sharingTurnId === turn.id;

  return (
    <View style={styles.conversationTurn}>
      <View style={styles.userMessageBlock}>
        <UserMessageBubble
          userText={turn.userText}
          attachments={turn.attachments}
          sharedPost={turn.sharedPost}
          isDark={isDark}
          colors={colors}
          onEdit={onEditTurn ? () => onEditTurn(turn.id) : undefined}
        />
      </View>

      <AiResponseBlock
        model={primaryModel}
        modelLabel={modelLabel}
        response={resp}
        isDark={isDark}
        colors={colors}
        onRetry={
          resp.error && turn.questionId && onRetryModel
            ? () => onRetryModel(turn.id, turn.questionId!, primaryModel)
            : undefined
        }
        onShare={
          canShare && onShareTurn && turn.questionId
            ? () => onShareTurn(turn.id, turn.questionId!)
            : undefined
        }
        sharing={sharing}
        shared={turn.sharedToFeed}
        feedback={resp.feedback ?? null}
        onFeedbackChange={
          onResponseFeedback
            ? (next) => onResponseFeedback(turn.id, primaryModel, next)
            : undefined
        }
      />
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export function AIStudioScreen() {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList, 'AIStudio'>>();
  const route = useRoute<RouteProp<MainTabParamList, 'AIStudio'>>();
  const handledPrefillNonceRef = useRef<number | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);
  const turnsSnapRef = useRef<AIStudioTurn[]>([]);
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const studioHeaderHeight = insets.top + Spacing.sm + 42 + Spacing.md;
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { user } = useAuth();
  const isPremium = user?.is_premium ?? false;
  const { loading: subscribeLoading, subscribe } = useSubscription(isPremium);
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const { tier: modelTier, setTier: setModelTier } = useAiModelTier(isPremium);
  const { labelFor, mergeSlugs } = useAiModelLabels(isPremium, modelTier);
  const {
    usage: premiumAiUsage,
    loading: premiumAiUsageLoading,
    refresh: refreshPremiumAiUsage,
    isExhausted: premiumAiExhausted,
  } = usePremiumAiUsage(isPremium);
  const {
    visible: rewardedAdsVisible,
    required: rewardedAdsRequired,
    requestRewardedAds,
    handleComplete: handleRewardedAdsComplete,
    handleCancel: handleRewardedAdsCancel,
  } = useRewardedAdsGate();
  const userStorageId = user?.id ?? 'anonymous';
  const listRef = useRef<FlatList<AIStudioTurn>>(null);
  const composerInputRef = useRef<TextInput>(null);
  /** When true, keep the latest exchange framed in the main viewport. */
  const followLatestRef = useRef(true);
  /** Mirrors `framingLatest` for scroll handlers that must not re-enable framing on proximity alone. */
  const framingLatestRef = useRef(true);
  const latestAnchorOffsetRef = useRef(0);
  const pendingAnchorCaptureRef = useRef(false);
  const turnsLengthRef = useRef(0);
  const scrollMetricsRef = useRef({ offsetY: 0, contentHeight: 0, layoutHeight: 0 });
  const showScrollBtnRef = useRef(false);
  const suppressScrollBtnUntilBottomRef = useRef(false);
  const pendingScrollToBottomRef = useRef(false);
  /** Skip re-anchoring while the keyboard is open so messages don't jump under the header. */
  const keyboardOpenRef = useRef(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  /** When true, a footer spacer below the latest turn creates Gemini-style empty space. */
  const [framingLatest, setFramingLatest] = useState(true);
  useEffect(() => {
    framingLatestRef.current = framingLatest;
  }, [framingLatest]);
  const [latestTurnHeight, setLatestTurnHeight] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpGuideOpen, setHelpGuideOpen] = useState(false);

  /**
   * Keyboard vertical overlap (iOS). On Android we use `softwareKeyboardLayoutMode: 'resize'` — the window
   * already shrinks, so we keep offset 0 and avoid double-stacking with manual height.
   */
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvt, (e) => {
      keyboardOpenRef.current = true;
      setKeyboardHeight(Platform.OS === 'ios' ? e.endCoordinates.height : 0);
    });
    const subHide = Keyboard.addListener(hideEvt, () => {
      keyboardOpenRef.current = false;
      setKeyboardHeight(0);
    });
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  const goBackToFeed = useCallback(() => {
    Keyboard.dismiss();
    navigation.navigate('SmartFeed');
  }, [navigation]);

  /** Android hardware back mirrors the header back button (returns to Feed). */
  /** Reset keyboard/layout when leaving the tab — avoids KAV + FlatList flex glitches while input is focused. */

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (helpGuideOpen) {
          setHelpGuideOpen(false);
          return true;
        }
        if (historyOpen) {
          setHistoryOpen(false);
          return true;
        }
        goBackToFeed();
        return true;
      });
      const id = requestAnimationFrame(() => {
        setKeyboardHeight(0);
      });
      return () => {
        cancelAnimationFrame(id);
        sub.remove();
        Keyboard.dismiss();
        setKeyboardHeight(0);
        composerInputRef.current?.blur();
      };
    }, [goBackToFeed, historyOpen, helpGuideOpen]),
  );

  // ── Model selection ──────────────────────────────────────────────────────
  const [selectedModels, setSelectedModels] = useState<Set<AiModelName>>(
    () => new Set([DEFAULT_MODEL]),
  );

  const selectModel = useCallback((m: AiModelName) => {
    setSelectedModels(new Set([m]));
  }, []);

  // ── Conversation state ───────────────────────────────────────────────────
  const [turns, setTurns] = useState<AIStudioTurn[]>([]);
  const pollTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    turnsLengthRef.current = turns.length;
  }, [turns.length]);

  const scrollToTurnIndex = useCallback((index: number, animated: boolean) => {
    const len = turnsLengthRef.current;
    if (len === 0 || index < 0 || index >= len) return;
    listRef.current?.scrollToIndex({
      index,
      animated,
      viewPosition: 0,
      viewOffset: studioHeaderHeight + Spacing.md,
    });
  }, [studioHeaderHeight]);

  const scrollToMaxOffset = useCallback((animated: boolean) => {
    const { contentHeight, layoutHeight } = scrollMetricsRef.current;
    if (layoutHeight <= 0) {
      listRef.current?.scrollToEnd({ animated });
      return;
    }
    const maxOffset = Math.max(0, contentHeight - layoutHeight);
    listRef.current?.scrollToOffset({ offset: maxOffset, animated });
  }, []);

  const scrollToChatEnd = useCallback(
    (animated: boolean) => {
      showScrollBtnRef.current = false;
      suppressScrollBtnUntilBottomRef.current = true;
      pendingScrollToBottomRef.current = true;
      setShowScrollBtn(false);
      setFramingLatest(false);
      framingLatestRef.current = false;
      followLatestRef.current = false;

      const finishScroll = () => {
        scrollToMaxOffset(false);
        pendingScrollToBottomRef.current = false;
        suppressScrollBtnUntilBottomRef.current = false;
        showScrollBtnRef.current = false;
        setShowScrollBtn(false);
      };

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollToMaxOffset(animated);
          setTimeout(finishScroll, animated ? 480 : 100);
        });
      });
    },
    [scrollToMaxOffset],
  );

  /** Frame the latest turn at the top of the viewport (auto-follow on new messages). */
  const scrollLatestIntoView = useCallback(
    (animated: boolean, frame: boolean) => {
      const index = turnsLengthRef.current - 1;
      if (index < 0) return;

      if (frame && keyboardHeight === 0) {
        setFramingLatest(true);
        followLatestRef.current = true;
        pendingAnchorCaptureRef.current = true;
      }

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (turnsLengthRef.current === 0) return;
          scrollToTurnIndex(index, animated);
        });
      });
    },
    [keyboardHeight, scrollToTurnIndex],
  );

  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      const len = turnsLengthRef.current;
      if (len === 0 || info.index < 0 || info.index >= len) return;
      setTimeout(() => {
        if (turnsLengthRef.current === 0 || info.index >= turnsLengthRef.current) return;
        scrollToTurnIndex(info.index, false);
        pendingAnchorCaptureRef.current = true;
      }, 120);
    },
    [scrollToTurnIndex],
  );

  // ── Composer state ───────────────────────────────────────────────────────
  const [text, setText] = useState('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [attachments, setAttachments] = useState<AIAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [sessions, setSessions] = useState<AIStudioChatSessionStored[]>([]);
  const [sessionsHydrated, setSessionsHydrated] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [composerDockHeight, setComposerDockHeight] = useState(220);
  const [studioDailyQuota, setStudioDailyQuota] = useState<AiStudioDailyQuota>(() =>
    defaultAiStudioDailyQuota(isPremium),
  );
  const [studioDailyQuotaLoading, setStudioDailyQuotaLoading] = useState(false);
  const [sharedPostCard, setSharedPostCard] = useState<{
    imageUrl?: string;
    videoUrl?: string;
    caption?: string;
    authorName?: string;
    authorAvatarUrl?: string | null;
    sourcePost?: QuestionWithAnswers;
  } | null>(null);
  const [sharedViewerOpen, setSharedViewerOpen] = useState(false);
  const [hideSharedCardPhoto, setHideSharedCardPhoto] = useState(false);
  const [sharedImageAspect, setSharedImageAspect] = useState<number | undefined>(undefined);
  const [sharedVideoMuted, setSharedVideoMuted] = useState(false);
  const sharedCardRef = useRef<React.ComponentRef<typeof View>>(null);
  const { isFullViewOpen: isStudioVideoFullViewOpen, openFullViewVideo } =
    useSmartFeedFullViewOverlay();
  const SharedViewerHeader = useMemo(
    () =>
      makeImageViewerHeader(() => {
        setHideSharedCardPhoto(false);
        setSharedViewerOpen(false);
      }),
    [],
  );

  const sharedHeroPostId = sharedPostCard?.sourcePost?.id ?? 'ai-studio-shared-card';

  const measureSharedCardRect = useCallback(() => {
    if (!sharedCardRef.current?.measureInWindow) return;
    sharedCardRef.current.measureInWindow((x, y, w, h) => {
      if (w > 20 && h > 20) {
        setSmartFeedHeroRect(sharedHeroPostId, {
          x,
          y,
          width: w,
          height: h,
          borderRadius: 24,
        });
      }
    });
  }, [sharedHeroPostId]);

  useEffect(() => {
    const nonce = route.params?.prefillNonce;
    if (!nonce || handledPrefillNonceRef.current === nonce) return;
    handledPrefillNonceRef.current = nonce;
    const sourcePost = route.params?.sourcePost;
    const prefillVid = route.params?.prefillVideoUrl ?? sourcePost?.video_url ?? undefined;
    const prefillVidThumb =
      route.params?.prefillVideoThumbnailUrl ?? sourcePost?.video_thumbnail_url ?? null;
    const prefillVidDur =
      route.params?.prefillVideoDurationSec ?? sourcePost?.video_duration_sec ?? null;
    const prefillImg =
      route.params?.prefillImageUrl ??
      (!prefillVid ? sourcePost?.image_url ?? undefined : undefined);
    const prefillTxt =
      (route.params?.prefillText ?? sourcePost?.question_text ?? '').trim() || undefined;
    const authorName = route.params?.sourceAuthorName ?? sourcePost?.user?.display_name;
    const authorAvatarUrl =
      route.params?.sourceAuthorAvatarUrl ?? sourcePost?.user?.avatar_url ?? null;
    setActiveSessionId(newSessionId());
    setTurns([]);
    turnsSnapRef.current = [];
    setHistoryOpen(false);
    setText('');
    setSharedVideoMuted(false);
    setSharedViewerOpen(false);
    setHideSharedCardPhoto(false);
    setSharedImageAspect(undefined);
    const cardImageUrl = prefillImg || prefillVidThumb || undefined;
    setSharedPostCard(
      cardImageUrl || prefillVid || prefillTxt
        ? {
          imageUrl: cardImageUrl,
          videoUrl: prefillVid,
          caption: prefillTxt,
          authorName,
          authorAvatarUrl,
          sourcePost,
        }
        : null,
    );
    setAttachments(
      prefillVid
        ? [
          {
            uri: prefillVid,
            uploadedUrl: prefillVid,
            thumbnailUrl: prefillVidThumb ?? undefined,
            sourcePostId: sourcePost?.id,
            name: 'video.mp4',
            type: 'video',
            durationSec: prefillVidDur ?? undefined,
          },
        ]
        : prefillImg
          ? [
            {
              uri: prefillImg,
              uploadedUrl: prefillImg,
              sourcePostId: sourcePost?.id,
              name: 'photo.jpg',
              type: 'image',
            },
          ]
          : [],
    );
  }, [
    route.params?.prefillImageUrl,
    route.params?.prefillNonce,
    route.params?.prefillText,
    route.params?.prefillVideoDurationSec,
    route.params?.prefillVideoThumbnailUrl,
    route.params?.prefillVideoUrl,
    route.params?.sourceAuthorAvatarUrl,
    route.params?.sourceAuthorName,
    route.params?.sourcePost,
  ]);

  const refreshStudioDailyQuota = useCallback(async () => {
    if (isPremium) return;
    setStudioDailyQuotaLoading(true);
    try {
      const quota = await getAiStudioDailyQuota(isPremium);
      setStudioDailyQuota(quota);
    } catch {
      setStudioDailyQuota(defaultAiStudioDailyQuota(isPremium));
    } finally {
      setStudioDailyQuotaLoading(false);
    }
  }, [isPremium]);

  useFocusEffect(
    useCallback(() => {
      if (isPremium && historyOpen) void refreshPremiumAiUsage();
      if (!isPremium) void refreshStudioDailyQuota();
    }, [isPremium, historyOpen, refreshPremiumAiUsage, refreshStudioDailyQuota]),
  );

  // ── Share to Smart Feed ───────────────────────────────────────────────────
  const [shareTarget, setShareTarget] = useState<{ turnId: string; questionId: string } | null>(null);
  const [shareVisibility, setShareVisibility] = useState<PostVisibility>('public');
  const [sharingTurnId, setSharingTurnId] = useState<string | null>(null);

  // ── Voice input (speech-to-text) ─────────────────────────────────────────
  const voiceBaseTextRef = useRef('');
  const speechAliveRef = useRef(true);
  const [isListening, setIsListening] = useState(false);

  // ── Derived ──────────────────────────────────────────────────────────────
  const canSend =
    (text.trim().length > 0 || attachments.length > 0 || Boolean(sharedPostCard)) &&
    !sending &&
    !uploadingMedia &&
    !isListening &&
    !(isPremium && premiumAiExhausted) &&
    !(!isPremium && studioDailyQuota.remaining <= 0 && !studioDailyQuotaLoading);

  const speechInputAvailable = useMemo(() => isAiStudioSpeechInputAvailable(), []);

  const selectedModelList = useMemo(
    () => MODEL_ORDER.filter((m) => selectedModels.has(m)),
    [selectedModels],
  );

  const modelSelectionSummary = useMemo(
    () => formatModelSelectionSummary(selectedModels, labelFor),
    [selectedModels, labelFor],
  );

  const composerMediaAttachment = useMemo(
    () => attachments.find((a) => a.type === 'image' || a.type === 'video') ?? null,
    [attachments],
  );

  const composerFileAttachments = useMemo(
    () => attachments.filter((a) => a.type === 'file' || a.type === 'audio'),
    [attachments],
  );

  const historyDrawerWidth = useMemo(
    () => Math.min(Math.round(windowWidth * 0.87), 340),
    [windowWidth],
  );

  const historyRows = useMemo(
    () =>
      [...sessions].filter((s) => s.turns.length > 0).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [sessions],
  );

  /** Keep `turnsSnapRef` synced for immediate session saves and multi-turn context. */
  useEffect(() => {
    turnsSnapRef.current = turns;
  }, [turns]);

  /** Load sidebar history; preserve active Smart Feed prefill on initial mount / auth hydration. */
  useEffect(() => {
    let cancelled = false;
    const prevUid = hydratedUserIdRef.current;
    const isRealAccountSwitch =
      prevUid !== null && prevUid !== 'anonymous' && prevUid !== userStorageId;
    hydratedUserIdRef.current = userStorageId;

    const hasIncomingPrefill =
      Boolean(route.params?.prefillNonce) || handledPrefillNonceRef.current !== null;

    setSessionsHydrated(false);
    if (isRealAccountSwitch || (!hasIncomingPrefill && prevUid === null)) {
      setTurns([]);
      turnsSnapRef.current = [];
      setText('');
      setAttachments([]);
      if (isRealAccountSwitch) {
        setSharedPostCard(null);
      }
      setSelectedModels(() => new Set([DEFAULT_MODEL]));
      pollTimers.current.forEach((timer) => clearTimeout(timer));
      pollTimers.current.clear();
    }

    (async () => {
      const list = await loadAiStudioSessions(userStorageId);
      const fallbackId = newSessionId();

      if (cancelled) return;
      setSessions(list);
      setActiveSessionId((prev) => {
        const chosen = isRealAccountSwitch ? fallbackId : (prev ?? fallbackId);
        void AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), chosen);
        return chosen;
      });
      setSessionsHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [userStorageId, route.params?.prefillNonce]);

  /** Drop in-flight polls when switching stored threads. */
  useEffect(() => {
    pollTimers.current.forEach((timer) => clearTimeout(timer));
    pollTimers.current.clear();
  }, [activeSessionId]);

  /** Persist current thread (non-empty only). */
  useEffect(() => {
    if (!sessionsHydrated || !activeSessionId) return;
    if (turns.length === 0) return;

    const snap = {
      sid: activeSessionId,
      t: [...turns],
      sm: MODEL_ORDER.filter((m) => selectedModels.has(m)),
      uid: userStorageId,
    };

    const tid = setTimeout(() => {
      void (async () => {
        await upsertAiStudioSession(snap.uid, {
          id: snap.sid,
          updatedAt: new Date().toISOString(),
          title: deriveSessionTitle(snap.t),
          selectedModels: snap.sm,
          turns: snap.t,
        });
        await AsyncStorage.setItem(aiStudioActiveSessionKey(snap.uid), snap.sid);
        const nextList = await loadAiStudioSessions(snap.uid);
        setSessions(nextList);
      })();
    }, 500);

    return () => clearTimeout(tid);
  }, [turns, selectedModels, sessionsHydrated, activeSessionId, userStorageId]);

  const startNewStudioChat = useCallback(async () => {
    if (sessionsHydrated && activeSessionId && turns.length > 0) {
      await upsertAiStudioSession(userStorageId, {
        id: activeSessionId,
        updatedAt: new Date().toISOString(),
        title: deriveSessionTitle(turns),
        selectedModels: selectedModelList,
        turns,
      });
    }
    const nid = newSessionId();
    await AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), nid);
    pollTimers.current.forEach((timer) => clearTimeout(timer));
    pollTimers.current.clear();
    setActiveSessionId(nid);
    setTurns([]);
    setText('');
    setAttachments([]);
    setSharedPostCard(null);
    Keyboard.dismiss();
    setHistoryOpen(false);
    setSessions(await loadAiStudioSessions(userStorageId));
  }, [sessionsHydrated, activeSessionId, turns, selectedModelList, userStorageId]);

  const openHistoricalSession = useCallback(
    async (row: AIStudioChatSessionStored) => {
      if (row.id === activeSessionId) {
        setHistoryOpen(false);
        return;
      }

      if (sessionsHydrated && activeSessionId && turns.length > 0) {
        await upsertAiStudioSession(userStorageId, {
          id: activeSessionId,
          updatedAt: new Date().toISOString(),
          title: deriveSessionTitle(turns),
          selectedModels: selectedModelList,
          turns,
        });
      }

      await AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), row.id);
      pollTimers.current.forEach((timer) => clearTimeout(timer));
      pollTimers.current.clear();

      setActiveSessionId(row.id);
      const hydrated = await hydrateStudioTurns(row.turns);
      setTurns(hydrated);
      const sm = row.selectedModels.filter((m): m is AiModelName => MODEL_ORDER.includes(m));
      setSelectedModels(toSingleModelSet(sm.length ? sm : [DEFAULT_MODEL]));

      Keyboard.dismiss();
      setHistoryOpen(false);
      const nextList = await loadAiStudioSessions(userStorageId);
      setSessions(nextList);
    },
    [sessionsHydrated, activeSessionId, turns, selectedModelList, userStorageId],
  );

  const confirmDeleteHistoricSession = useCallback(
    (row: AIStudioChatSessionStored) => {
      Alert.alert('Remove conversation?', 'It will be removed from this device.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const next = await removeAiStudioSession(userStorageId, row.id);
              setSessions(next);
              const wasActive = row.id === activeSessionId;

              if (!wasActive) return;

              pollTimers.current.forEach((timer) => clearTimeout(timer));
              pollTimers.current.clear();

              if (next.length === 0) {
                const nid = newSessionId();
                await AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), nid);
                setActiveSessionId(nid);
                setTurns([]);
                setText('');
                setAttachments([]);
                return;
              }

              const pick = [...next].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
              await AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), pick.id);
              setActiveSessionId(pick.id);
              void hydrateStudioTurns(pick.turns).then(setTurns);
              const sm = pick.selectedModels.filter((m): m is AiModelName => MODEL_ORDER.includes(m));
              setSelectedModels(toSingleModelSet(sm.length ? sm : [DEFAULT_MODEL]));
            })();
          },
        },
      ]);
    },
    [userStorageId, activeSessionId],
  );

  // ── Cleanup on unmount ───────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      pollTimers.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  // ── Polling helper ───────────────────────────────────────────────────────
  const pollAnswers = useCallback(
    (turnId: string, questionId: string, models: AiModelName[], attempt = 0) => {
      if (attempt > POLL_MAX_ATTEMPTS) {
        setTurns((prev) =>
          prev.map((t) => {
            if (t.id !== turnId) return t;
            const updatedResponses = { ...t.responses };
            models.forEach((m) => {
              if (updatedResponses[m]?.loading) {
                updatedResponses[m] = { text: '', loading: false, error: 'Timed out waiting for response.' };
              }
            });
            return { ...t, responses: updatedResponses };
          }),
        );
        return;
      }

      const timer = setTimeout(async () => {
        try {
          const { data } = await supabase
            .from('ai_answers')
            .select('*')
            .eq('question_id', questionId);

          if (!data) return;

          const answersMap: Partial<Record<AiModelName, { text: string; openrouterModelId?: string }>> = {};
          data.forEach((row: any) => {
            answersMap[row.model_name as AiModelName] = {
              text: row.answer_text ?? '',
              openrouterModelId: row.openrouter_model_id ?? undefined,
            };
          });

          const stillLoading = models.filter((m) => answersMap[m] == null);

          setTurns((prev) =>
            prev.map((t) => {
              if (t.id !== turnId) return t;
              const updatedResponses = { ...t.responses };
              models.forEach((m) => {
                const row = answersMap[m];
                if (row != null) {
                  const parsed = parseStoredAiAnswer(row.text);
                  if (parsed.kind === 'error') {
                    updatedResponses[m] = {
                      ...updatedResponses[m],
                      text: '',
                      loading: false,
                      error: parsed.text,
                      openrouterModelId: row.openrouterModelId,
                    };
                  } else {
                    updatedResponses[m] = {
                      ...updatedResponses[m],
                      text: parsed.text,
                      loading: false,
                      error: undefined,
                      openrouterModelId: row.openrouterModelId,
                    };
                  }
                }
              });
              return { ...t, responses: updatedResponses };
            }),
          );

          if (stillLoading.length > 0) {
            pollAnswers(turnId, questionId, stillLoading, attempt + 1);
          }
        } catch {
          if (attempt < POLL_MAX_ATTEMPTS) {
            pollAnswers(turnId, questionId, models, attempt + 1);
          }
        }
      }, POLL_INTERVAL);

      pollTimers.current.set(`${turnId}-${attempt}`, timer);
    },
    [],
  );

  const retryModelPoll = useCallback(
    (turnId: string, questionId: string, model: AiModelName) => {
      setTurns((prev) =>
        prev.map((t) => {
          if (t.id !== turnId) return t;
          return {
            ...t,
            responses: {
              ...t.responses,
              [model]: { text: '', loading: true, error: undefined, feedback: undefined },
            },
          };
        }),
      );
      pollAnswers(turnId, questionId, [model]);
    },
    [pollAnswers],
  );

  const handleResponseFeedback = useCallback(
    (turnId: string, model: AiModelName, feedback: 'up' | 'down' | null) => {
      let questionId: string | undefined;
      setTurns((prev) =>
        prev.map((t) => {
          if (t.id !== turnId) return t;
          questionId = t.questionId;
          const current = t.responses[model];
          if (!current) return t;
          return {
            ...t,
            responses: {
              ...t.responses,
              [model]: { ...current, feedback: feedback ?? undefined },
            },
          };
        }),
      );
      if (questionId) {
        void saveAiStudioResponseFeedback(questionId, model, feedback).catch((err) => {
          console.error('Save AI Studio feedback error:', err);
        });
      }
    },
    [],
  );

  const handleEditTurn = useCallback(
    (turnId: string) => {
      const index = turns.findIndex((t) => t.id === turnId);
      if (index < 0) return;

      const turn = turns[index];
      setText(turn.userText);
      setAttachments(turn.attachments.map((att) => ({ ...att })));
      setTurns((prev) => prev.slice(0, index));

      pollTimers.current.forEach((timer) => clearTimeout(timer));
      pollTimers.current.clear();

      followLatestRef.current = true;
      framingLatestRef.current = true;
      setFramingLatest(true);
      setShowScrollBtn(false);

      requestAnimationFrame(() => {
        composerInputRef.current?.focus();
      });
    },
    [turns],
  );

  const markTurnShared = useCallback((turnId: string) => {
    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, sharedToFeed: true } : t)),
    );
  }, []);

  const openShareSheet = useCallback((turnId: string, questionId: string) => {
    const turn = turns.find((t) => t.id === turnId);
    if (turn?.sharedToFeed) {
      Alert.alert(
        'Already on Smart Feed',
        'This exchange was already shared.',
        [
          { text: 'OK', style: 'cancel' },
          {
            text: 'View post',
            onPress: () => {
              void (async () => {
                try {
                  const post = await fetchPostById(questionId);
                  if (!post) {
                    Alert.alert('Post unavailable', 'Could not open this post.');
                    return;
                  }
                  openPostInApp(navigation.getParent() ?? navigation, post);
                } catch {
                  Alert.alert('Post unavailable', 'Could not open this post.');
                }
              })();
            },
          },
        ],
      );
      return;
    }
    setShareVisibility('public');
    setShareTarget({ turnId, questionId });
  }, [navigation, turns]);

  const closeShareSheet = useCallback(() => {
    if (sharingTurnId) return;
    setShareTarget(null);
  }, [sharingTurnId]);

  const confirmShareToFeed = useCallback(async () => {
    if (!shareTarget) return;

    const { turnId, questionId } = shareTarget;
    setSharingTurnId(turnId);

    try {
      const targetTurn =
        turns.find((t) => t.id === turnId) ??
        turnsSnapRef.current.find((t) => t.id === turnId);
      const cleanQuestionText =
        targetTurn?.userText?.trim() ||
        targetTurn?.sharedPost?.caption?.trim() ||
        null;
      const { alreadyPublished } = await shareStudioTurnToFeed(
        questionId,
        shareVisibility,
        cleanQuestionText,
      );
      markTurnShared(turnId);
      setShareTarget(null);

      const body =
        alreadyPublished
          ? 'This exchange was already on Smart Feed.'
          : shareVisibility === 'public'
            ? 'Anyone can see it in Explore.'
            : shareVisibility === 'followers'
              ? 'Only people who hooked you will see it in Hooking and on your profile.'
              : 'Only you can see it on your profile.';

      Alert.alert(alreadyPublished ? 'Already shared' : 'Shared to Smart Feed', body, [
        { text: 'OK', style: 'cancel' },
        {
          text: 'View post',
          onPress: () => {
            void (async () => {
              try {
                const post = await fetchPostById(questionId);
                if (!post) return;
                openPostInApp(navigation.getParent() ?? navigation, post);
              } catch {
                // ignore navigation errors
              }
            })();
          },
        },
      ]);
    } catch (err: unknown) {
      const msg = sanitizeClientErrorMessage(
        err instanceof Error ? err.message : 'Could not share to Smart Feed.',
      );
      Alert.alert('Share failed', msg);
    } finally {
      setSharingTurnId(null);
    }
  }, [markTurnShared, navigation, shareTarget, shareVisibility, turns]);

  // ── Send message ─────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!canSend) return;
    Keyboard.dismiss();

    const models = selectedModelList;
    const sharedCardSnap = sharedPostCard;
    const atts = [...attachments];
    if (sharedCardSnap?.videoUrl && !atts.some((a) => a.type === 'video')) {
      atts.push({
        uri: sharedCardSnap.videoUrl,
        uploadedUrl: sharedCardSnap.videoUrl,
        thumbnailUrl:
          sharedCardSnap.sourcePost?.video_thumbnail_url ??
          sharedCardSnap.imageUrl ??
          undefined,
        durationSec: sharedCardSnap.sourcePost?.video_duration_sec ?? undefined,
        sourcePostId: sharedCardSnap.sourcePost?.id,
        name: 'video.mp4',
        type: 'video',
      });
    } else if (
      sharedCardSnap?.imageUrl &&
      !sharedCardSnap.videoUrl &&
      !atts.some((a) => a.type === 'image')
    ) {
      atts.push({
        uri: sharedCardSnap.imageUrl,
        uploadedUrl: sharedCardSnap.imageUrl,
        sourcePostId: sharedCardSnap.sourcePost?.id,
        name: 'photo.jpg',
        type: 'image',
      });
    }
    const hasMediaUpload = atts.some((a) => a.type === 'image' || a.type === 'video');

    let rewardedAdCount = 0;
    if (requiresRewardedAdsForUpload(isPremium, hasMediaUpload)) {
      const watched = await requestRewardedAds(models.length);
      if (watched < models.length) return;
      rewardedAdCount = watched;
    }

    const sid = activeSessionId ?? newSessionId();
    if (!activeSessionId) {
      setActiveSessionId(sid);
    }

    const sharedCaptionContext =
      (sharedCardSnap?.caption ?? sharedCardSnap?.sourcePost?.question_text ?? '').trim() || null;
    const sharedPostPayload: AIStudioSharedPost | undefined = sharedCardSnap
      ? {
        postId: sharedCardSnap.sourcePost?.id,
        caption: sharedCaptionContext ?? undefined,
        imageUrl: !sharedCardSnap.videoUrl ? sharedCardSnap.imageUrl : undefined,
        videoUrl: sharedCardSnap.videoUrl,
        videoThumbnailUrl:
          sharedCardSnap.sourcePost?.video_thumbnail_url ??
          (sharedCardSnap.videoUrl ? sharedCardSnap.imageUrl ?? null : null),
        videoDurationSec: sharedCardSnap.sourcePost?.video_duration_sec ?? null,
        authorName: sharedCardSnap.authorName,
        authorAvatarUrl: sharedCardSnap.authorAvatarUrl ?? null,
      }
      : undefined;

    const turnId = `turn-${Date.now()}`;

    const initialResponses: Partial<Record<AiModelName, { text: string; loading: boolean; error?: string }>> = {};
    models.forEach((m) => { initialResponses[m] = { text: '', loading: true }; });

    const newTurn: AIStudioTurn = {
      id: turnId,
      timestamp: new Date().toISOString(),
      userText: trimmed,
      attachments: atts,
      sharedPost: sharedPostPayload,
      selectedModels: models,
      responses: initialResponses,
    };

    const prevTurnsSnap = turnsSnapRef.current;
    const nextTurnsInitial = [...prevTurnsSnap, newTurn];
    turnsSnapRef.current = nextTurnsInitial;
    setTurns(nextTurnsInitial);
    void (async () => {
      await upsertAiStudioSession(userStorageId, {
        id: sid,
        updatedAt: new Date().toISOString(),
        title: deriveSessionTitle(nextTurnsInitial),
        selectedModels: models,
        turns: nextTurnsInitial,
      });
      await AsyncStorage.setItem(aiStudioActiveSessionKey(userStorageId), sid);
      const nextList = await loadAiStudioSessions(userStorageId);
      setSessions(nextList);
    })();
    followLatestRef.current = true;
    setText('');
    setAttachments([]);
    setSharedPostCard(null);
    setSending(true);

    try {
      let imageUrl: string | null = null;
      let videoUrl: string | null = null;
      let videoThumbnailUrl: string | null = null;
      let videoDurationSec: number | null = null;

      const imageAtt = atts.find((a) => a.type === 'image');
      const videoAtt = atts.find((a) => a.type === 'video');

      if (imageAtt || videoAtt) {
        setUploadingMedia(true);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error('Not authenticated');

        if (videoAtt) {
          if (videoAtt.uploadedUrl || /^https?:\/\//i.test(videoAtt.uri)) {
            videoUrl = videoAtt.uploadedUrl ?? videoAtt.uri;
            videoDurationSec =
              videoAtt.durationSec ?? sharedCardSnap?.sourcePost?.video_duration_sec ?? null;
            videoThumbnailUrl =
              videoAtt.thumbnailUrl ??
              sharedCardSnap?.sourcePost?.video_thumbnail_url ??
              sharedCardSnap?.imageUrl ??
              null;
            if (!videoThumbnailUrl) {
              try {
                const thumbUri = await generateLocalVideoThumbnail(videoUrl);
                if (thumbUri) {
                  videoThumbnailUrl = await uploadQuestionVideoThumbnail(thumbUri, session.user.id);
                }
              } catch {
                /* best-effort thumbnail for AI vision */
              }
            }
          } else {
            const thumbUri = await generateLocalVideoThumbnail(videoAtt.uri);
            if (!thumbUri) {
              throw new Error('Could not prepare this video. Try another clip.');
            }
            videoThumbnailUrl = await uploadQuestionVideoThumbnail(thumbUri, session.user.id);
            videoUrl = await uploadQuestionVideo(videoAtt.uri, session.user.id, {
              mimeType: videoAtt.mimeType ?? 'video/mp4',
              fileExtension: videoAtt.fileExtension ?? 'mp4',
              compressed: true,
            });
            videoDurationSec = videoAtt.durationSec ?? null;
            void FileSystem.deleteAsync(thumbUri, { idempotent: true }).catch(() => { });
          }
          if (videoUrl || videoThumbnailUrl) {
            setTurns((prev) =>
              prev.map((t) => {
                if (t.id !== turnId) return t;
                return {
                  ...t,
                  sharedPost: t.sharedPost
                    ? {
                      ...t.sharedPost,
                      videoUrl: videoUrl ?? t.sharedPost.videoUrl,
                      videoThumbnailUrl: videoThumbnailUrl ?? t.sharedPost.videoThumbnailUrl,
                    }
                    : t.sharedPost,
                  attachments: t.attachments.map((a) =>
                    a.type === 'video'
                      ? {
                        ...a,
                        uploadedUrl: videoUrl ?? a.uploadedUrl,
                        thumbnailUrl: videoThumbnailUrl ?? a.thumbnailUrl,
                      }
                      : a,
                  ),
                };
              }),
            );
          }
        } else if (imageAtt) {
          if (imageAtt.uploadedUrl) {
            imageUrl = imageAtt.uploadedUrl;
          } else if (/^https?:\/\//i.test(imageAtt.uri)) {
            imageUrl = imageAtt.uri;
          } else {
            imageUrl = await uploadQuestionImage(imageAtt.uri, session.user.id);
          }
          setTurns((prev) =>
            prev.map((t) => {
              if (t.id !== turnId) return t;
              return {
                ...t,
                attachments: t.attachments.map((a) =>
                  a.type === 'image' ? { ...a, uploadedUrl: imageUrl! } : a,
                ),
              };
            }),
          );
        }
        setUploadingMedia(false);
      }

      // Carry forward shared/uploaded visual context across follow-up turns in the same thread
      if (!imageUrl && !videoUrl && prevTurnsSnap.length > 0) {
        for (let i = prevTurnsSnap.length - 1; i >= 0; i--) {
          const pt = prevTurnsSnap[i];
          const ptVidThumb =
            pt.attachments.find((a) => a.type === 'video')?.thumbnailUrl ??
            pt.sharedPost?.videoThumbnailUrl ??
            null;
          const ptImg =
            pt.attachments.find((a) => a.type === 'image')?.uploadedUrl ??
            pt.attachments.find((a) => a.type === 'image')?.uri ??
            (!pt.sharedPost?.videoUrl ? pt.sharedPost?.imageUrl ?? null : null);
          const candidate = ptImg ?? ptVidThumb;
          if (candidate && /^https?:\/\//i.test(candidate)) {
            imageUrl = candidate;
            break;
          }
        }
      }

      // Build the question text (include prior thread turns + shared post text/media context + file/audio notes so all AIs can read it)
      const fileAtts = atts.filter((a) => a.type === 'file' || a.type === 'audio');
      const parts: string[] = [];

      if (prevTurnsSnap.length > 0) {
        const historyLines: string[] = [];
        for (const pt of prevTurnsSnap.slice(-6)) {
          const ptShared = pt.sharedPost?.caption?.trim();
          const ptUser = pt.userText.trim();
          const userSummary = [
            ptShared ? `[Shared Smart Feed post: "${ptShared}"]` : '',
            ptUser,
          ]
            .filter(Boolean)
            .join(' ');
          if (userSummary) {
            historyLines.push(`User: ${userSummary}`);
          }
          const ptPrimary = primaryModelForTurn(pt);
          const ptReply = pt.responses[ptPrimary]?.text?.trim();
          if (ptReply) {
            const clipped = ptReply.length > 600 ? `${ptReply.slice(0, 600)}…` : ptReply;
            historyLines.push(`Assistant: ${clipped}`);
          }
        }
        if (historyLines.length > 0) {
          parts.push(`[Conversation thread history]\n${historyLines.join('\n')}`);
        }
      }

      if (sharedCardSnap) {
        const authorTag = sharedCardSnap.authorName ? ` by ${sharedCardSnap.authorName}` : '';
        const mediaKind = sharedCardSnap.videoUrl
          ? 'video post'
          : sharedCardSnap.imageUrl
            ? 'photo post'
            : 'text post';
        if (sharedCaptionContext) {
          parts.push(`Shared Smart Feed ${mediaKind}${authorTag}:\n"${sharedCaptionContext}"`);
        } else {
          parts.push(`[User shared a Smart Feed ${mediaKind}${authorTag} to AI Studio]`);
        }
        // Fallback context only when a shared video frame could not be extracted
        if (
          sharedCardSnap.videoUrl &&
          !videoThumbnailUrl &&
          sharedCardSnap.sourcePost?.ai_answers?.length
        ) {
          const existingInsight = sharedCardSnap.sourcePost.ai_answers[0]?.answer_text?.trim();
          if (existingInsight) {
            parts.push(
              `[Prior post context: ${existingInsight.slice(0, 500)}]`,
            );
          }
        }
      }

      if (trimmed) {
        parts.push(sharedCardSnap || prevTurnsSnap.length > 0 ? `User message: ${trimmed}` : trimmed);
      } else if (sharedCaptionContext && !imageUrl && !videoUrl) {
        parts.push('Please read and respond thoughtfully to this shared post.');
      }

      if (fileAtts.length > 0) {
        const notes = fileAtts
          .map((a) =>
            a.type === 'audio'
              ? `[Audio recording: ${Math.round((a.durationMs ?? 0) / 1000)}s]`
              : `[Attached file: ${a.name}]`,
          )
          .join(' ');
        parts.push(notes);
      }

      const questionText = parts.join('\n\n');

      const result = await askAi(questionText, imageUrl, {
        models,
        source: 'chat',
        webSearch: webSearchEnabled,
        modelTier,
        videoUrl,
        videoThumbnailUrl,
        videoDurationSec,
        rewardedAdCount,
      });

      if (result.modelSlugs) {
        mergeSlugs(result.modelSlugs as Partial<Record<AiModelName, string>>);
      }

      setTurns((prev) =>
        prev.map((t) => {
          if (t.id !== turnId) return t;
          const updatedResponses = { ...t.responses };
          if (result.modelSlugs) {
            models.forEach((m) => {
              const slug = result.modelSlugs?.[m];
              if (slug && updatedResponses[m]) {
                updatedResponses[m] = {
                  ...updatedResponses[m]!,
                  openrouterModelId: slug,
                };
              }
            });
          }
          return { ...t, questionId: result.questionId, responses: updatedResponses };
        }),
      );

      pollAnswers(turnId, result.questionId, models);
    } catch (err: any) {
      const msg = sanitizeClientErrorMessage(err?.message ?? 'Something went wrong.');
      setTurns((prev) =>
        prev.map((t) => {
          if (t.id !== turnId) return t;
          const errorResponses = { ...t.responses };
          models.forEach((m) => {
            errorResponses[m] = { text: '', loading: false, error: msg };
          });
          return { ...t, responses: errorResponses };
        }),
      );
    } finally {
      setSending(false);
      setUploadingMedia(false);
      if (isPremium) void refreshPremiumAiUsage();
      else void refreshStudioDailyQuota();
    }
  }, [canSend, text, attachments, selectedModelList, pollAnswers, mergeSlugs, isPremium, refreshPremiumAiUsage, refreshStudioDailyQuota, webSearchEnabled, modelTier, requestRewardedAds, sharedPostCard, activeSessionId, userStorageId]);

  // ── Image picker ─────────────────────────────────────────────────────────
  const handlePickImage = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      // Replace any existing image attachment (one at a time)
      setAttachments((prev) => [
        ...prev.filter((a) => a.type !== 'image' && a.type !== 'video'),
        {
          type: 'image',
          uri: asset.uri,
          name: asset.fileName ?? `photo-${Date.now()}.jpg`,
          mimeType: asset.mimeType ?? 'image/jpeg',
          size: asset.fileSize,
        },
      ]);
    }
  }, []);

  // ── Camera ───────────────────────────────────────────────────────────────
  const handleCamera = useCallback(async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow camera access.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.85,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setAttachments((prev) => [
        ...prev.filter((a) => a.type !== 'image' && a.type !== 'video'),
        {
          type: 'image',
          uri: asset.uri,
          name: asset.fileName ?? `photo-${Date.now()}.jpg`,
          mimeType: asset.mimeType ?? 'image/jpeg',
        },
      ]);
    }
  }, []);

  const handlePickVideo = useCallback(async () => {
    if (!isPremium) {
      setPremiumModalOpen(true);
      return;
    }
    const video = await pickAndPrepareVideo();
    if (!video) return;
    setAttachments((prev) => [
      ...prev.filter((a) => a.type !== 'image' && a.type !== 'video'),
      {
        type: 'video',
        uri: video.uri,
        name: `video-${Date.now()}.${video.fileExtension}`,
        mimeType: video.mimeType,
        size: video.fileSizeBytes,
        durationSec: video.durationSec,
        fileExtension: video.fileExtension,
      },
    ]);
  }, [isPremium]);

  // ── File picker ──────────────────────────────────────────────────────────
  const handlePickFile = useCallback(async () => {
    try {
      const result = await getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        setAttachments((prev) => [
          ...prev,
          {
            type: 'file',
            uri: asset.uri,
            name: asset.name,
            mimeType: asset.mimeType ?? 'application/octet-stream',
            size: asset.size,
          },
        ]);
      }
    } catch {
      Alert.alert('Error', 'Could not pick a file. Please try again.');
    }
  }, []);

  // ── Voice input (speech-to-text) ─────────────────────────────────────────
  useEffect(() => {
    speechAliveRef.current = true;
    return () => {
      speechAliveRef.current = false;
      abortAiStudioSpeechInput();
    };
  }, []);

  const handleVoiceToggle = useCallback(async () => {
    if (isListening) {
      stopAiStudioSpeechInput();
      return;
    }

    if (!isAiStudioSpeechInputAvailable()) {
      Alert.alert(
        'Voice input unavailable',
        'Speech-to-text is not available on this device right now.',
      );
      return;
    }

    voiceBaseTextRef.current = text;

    try {
      const result = await startAiStudioSpeechInput({
        onInterim: (transcript) => {
          if (!speechAliveRef.current) return;
          setText(mergeVoiceTranscript(voiceBaseTextRef.current, transcript).slice(0, 2000));
        },
        onFinal: (transcript) => {
          if (!speechAliveRef.current) return;
          voiceBaseTextRef.current = mergeVoiceTranscript(voiceBaseTextRef.current, transcript);
          setText(voiceBaseTextRef.current.slice(0, 2000));
        },
        onEnd: () => {
          if (!speechAliveRef.current) return;
          setIsListening(false);
        },
        onError: () => {
          if (!speechAliveRef.current) return;
          Alert.alert('Voice input', 'Could not capture speech. Please try again.');
        },
      });

      if (result === 'denied') {
        Alert.alert('Permission required', 'Please allow microphone and speech recognition access.');
        return;
      }
      if (result === 'unavailable') {
        Alert.alert('Voice input unavailable', 'Speech-to-text is not available on this device.');
        return;
      }
      if (speechAliveRef.current) {
        setIsListening(true);
      } else {
        abortAiStudioSpeechInput();
      }
    } catch {
      abortAiStudioSpeechInput();
      setIsListening(false);
      Alert.alert('Voice input unavailable', 'Speech-to-text could not start. Please try again.');
    }
  }, [isListening, text]);

  const handleCancelVoiceInput = useCallback(() => {
    const restore = voiceBaseTextRef.current;
    abortAiStudioSpeechInput();
    setText(restore.slice(0, 2000));
    setIsListening(false);
  }, []);

  // ── Remove attachment ────────────────────────────────────────────────────
  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const onComposerDockLayout = useCallback((e: LayoutChangeEvent) => {
    setComposerDockHeight(Math.ceil(e.nativeEvent.layout.height));
  }, []);

  const applyScrollButtonVisibility = useCallback(
    (offsetY: number, contentHeight: number, layoutHeight: number) => {
      if (keyboardOpenRef.current) {
        if (showScrollBtnRef.current) {
          showScrollBtnRef.current = false;
          setShowScrollBtn(false);
        }
        return;
      }

      if (suppressScrollBtnUntilBottomRef.current) {
        if (showScrollBtnRef.current) {
          showScrollBtnRef.current = false;
          setShowScrollBtn(false);
        }
        const distanceFromBottom = contentHeight - layoutHeight - offsetY;
        if (distanceFromBottom <= SCROLL_BOTTOM_THRESHOLD) {
          suppressScrollBtnUntilBottomRef.current = false;
        }
        return;
      }

      const next = computeShowScrollToLatest(
        offsetY,
        contentHeight,
        layoutHeight,
        turnsLengthRef.current,
      );
      if (next !== showScrollBtnRef.current) {
        showScrollBtnRef.current = next;
        setShowScrollBtn(next);
      }
    },
    [],
  );

  const handleListScroll = useCallback(
    (e: {
      nativeEvent: {
        contentOffset: { y: number };
        contentSize: { height: number };
        layoutMeasurement: { height: number };
      };
    }) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      scrollMetricsRef.current = {
        offsetY: contentOffset.y,
        contentHeight: contentSize.height,
        layoutHeight: layoutMeasurement.height,
      };

      if (pendingAnchorCaptureRef.current) {
        latestAnchorOffsetRef.current = contentOffset.y;
        pendingAnchorCaptureRef.current = false;
        followLatestRef.current = true;
        setFramingLatest(true);
        showScrollBtnRef.current = false;
        setShowScrollBtn(false);
        return;
      }

      const distFromAnchor = Math.abs(contentOffset.y - latestAnchorOffsetRef.current);
      followLatestRef.current = distFromAnchor < FOLLOW_LATEST_THRESHOLD;
      if (!followLatestRef.current) {
        setFramingLatest(false);
      }

      applyScrollButtonVisibility(
        contentOffset.y,
        contentSize.height,
        layoutMeasurement.height,
      );
    },
    [applyScrollButtonVisibility],
  );

  const handleMomentumScrollEnd = useCallback(
    (e: {
      nativeEvent: {
        contentOffset: { y: number };
        contentSize: { height: number };
        layoutMeasurement: { height: number };
      };
    }) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      scrollMetricsRef.current = {
        offsetY: contentOffset.y,
        contentHeight: contentSize.height,
        layoutHeight: layoutMeasurement.height,
      };
      applyScrollButtonVisibility(
        contentOffset.y,
        contentSize.height,
        layoutMeasurement.height,
      );
    },
    [applyScrollButtonVisibility],
  );

  const turnsLayoutSignature = useMemo(() => {
    if (turns.length === 0) return '';
    const t = turns[turns.length - 1];
    const m = primaryModelForTurn(t);
    const r = t.responses[m];
    return `${t.id}:${r?.loading ? 1 : 0}:${(r?.text ?? '').length}:${r?.error ?? ''}`;
  }, [turns]);

  useEffect(() => {
    if (turns.length === 0) {
      showScrollBtnRef.current = false;
      setShowScrollBtn(false);
      return;
    }
    followLatestRef.current = true;
    scrollLatestIntoView(false, keyboardHeight === 0);
  }, [activeSessionId, scrollLatestIntoView, turns.length, keyboardHeight]);

  useEffect(() => {
    if (turns.length === 0 || !followLatestRef.current) return;
    scrollLatestIntoView(false, false);
  }, [turnsLayoutSignature, scrollLatestIntoView, turns.length]);

  useEffect(() => {
    if (keyboardHeight > 0) {
      setFramingLatest(false);
      showScrollBtnRef.current = false;
      setShowScrollBtn(false);
      if (turns.length > 0) {
        scrollLatestIntoView(false, false);
      }
      return;
    }
    if (followLatestRef.current && turns.length > 0 && framingLatestRef.current) {
      scrollLatestIntoView(false, true);
    }
  }, [keyboardHeight, turns.length, scrollLatestIntoView]);

  // ── Empty state ──────────────────────────────────────────────────────────
  const EmptyState = useMemo(() => {
    if (sharedPostCard) {
      const cardW = Math.min(300, windowWidth - Spacing.xl * 2);
      const authorLabel = sharedPostCard.authorName ?? 'User';

      if (!sharedPostCard.imageUrl && !sharedPostCard.videoUrl) {
        return (
          <View style={styles.sharedEmptyWrap}>
            <View
              style={[
                styles.sharedTextCardShadow,
                {
                  width: cardW,
                  backgroundColor: isDark ? '#181826' : colors.surface,
                  shadowColor: isDark ? '#000000' : colors.primary,
                  shadowOpacity: isDark ? 0.45 : 0.16,
                },
              ]}
            >
              <View
                style={[
                  styles.sharedTextCardRoot,
                  {
                    backgroundColor: isDark ? '#181826' : colors.surface,
                    borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.borderLight,
                  },
                ]}
              >
                <View style={styles.sharedTextCardTopRow}>
                  <View style={styles.sharedCardPill}>
                    <Text style={styles.sharedCardPillText}>Shared to Studio</Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.sharedCardCloseBtn,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.borderLight,
                        borderColor: isDark ? 'rgba(255,255,255,0.18)' : 'transparent',
                      },
                    ]}
                    onPress={() => setSharedPostCard(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Remove shared post"
                  >
                    <Ionicons
                      name="close"
                      size={16}
                      color={isDark ? '#FFFFFF' : colors.textSecondary}
                    />
                  </TouchableOpacity>
                </View>

                {sharedPostCard.caption ? (
                  <Text
                    style={[styles.sharedTextCardBody, { color: colors.text }]}
                    numberOfLines={6}
                  >
                    {sharedPostCard.caption}
                  </Text>
                ) : null}

                <View style={styles.sharedTextCardAuthorRow}>
                  <View style={styles.sharedCardAvatar}>
                    {sharedPostCard.authorAvatarUrl ? (
                      <Image
                        source={{ uri: sharedPostCard.authorAvatarUrl }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={styles.sharedCardAvatarText}>
                        {authorLabel[0]?.toUpperCase() ?? 'U'}
                      </Text>
                    )}
                  </View>
                  <Text
                    style={[
                      styles.sharedCardAuthorName,
                      { color: isDark ? 'rgba(255,255,255,0.85)' : colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {authorLabel}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        );
      }

      const cardH = Math.min(340, Math.max(230, Math.round(windowHeight * 0.36)));
      const openSharedMediaFullView = () => {
        measureSharedCardRect();
        if (sharedPostCard.videoUrl) {
          const fallbackPost: QuestionWithAnswers = sharedPostCard.sourcePost ?? {
            id: sharedHeroPostId,
            user_id: user?.id ?? 'shared',
            question_text: sharedPostCard.caption ?? '',
            image_url: null,
            video_url: sharedPostCard.videoUrl,
            video_thumbnail_url: sharedPostCard.imageUrl ?? null,
            is_published: true,
            is_surprised: false,
            created_at: new Date().toISOString(),
            ai_answers: [],
            reaction_counts: { funny: 0, smart: 0, god: 0 },
            comment_count: 0,
            user: {
              id: user?.id ?? 'shared',
              display_name: authorLabel,
              avatar_url: sharedPostCard.authorAvatarUrl ?? null,
              is_premium: false,
            },
          };
          if (sharedCardRef.current?.measureInWindow) {
            sharedCardRef.current.measureInWindow((x, y, w, h) => {
              if (w > 20 && h > 20) {
                setSmartFeedHeroRect(fallbackPost.id, {
                  x,
                  y,
                  width: w,
                  height: h,
                  borderRadius: 24,
                });
              }
              openFullViewVideo(fallbackPost, 0, { keepPlayingOnClose: false });
            });
            return;
          }
          openFullViewVideo(fallbackPost, 0, { keepPlayingOnClose: false });
          return;
        }
        if (sharedPostCard.imageUrl) {
          setSharedViewerOpen(true);
        }
      };

      return (
        <View style={styles.sharedEmptyWrap}>
          <View
            ref={sharedCardRef}
            onLayout={measureSharedCardRect}
            onTouchStart={measureSharedCardRect}
            collapsable={false}
            style={[
              styles.sharedCardShadow,
              {
                width: cardW,
                height: cardH,
                shadowOpacity: isDark ? 0.5 : 0.24,
                opacity: hideSharedCardPhoto || (sharedPostCard.videoUrl && isStudioVideoFullViewOpen) ? 0 : 1,
              },
            ]}
          >
            <Pressable
              style={[
                styles.sharedCardRoot,
                {
                  borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.9)',
                },
              ]}
              onPressIn={measureSharedCardRect}
              onPress={openSharedMediaFullView}
              accessibilityRole="button"
              accessibilityLabel={sharedPostCard.videoUrl ? 'Play shared video' : 'View shared photo'}
            >
              {sharedPostCard.imageUrl ? (
                <Image
                  source={{ uri: sharedPostCard.imageUrl }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  onLoad={(ev) => {
                    const w = ev.source?.width;
                    const h = ev.source?.height;
                    if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
                      setSharedImageAspect(w / h);
                    }
                  }}
                />
              ) : null}

              {sharedPostCard.videoUrl && !sharedPostCard.imageUrl ? (
                <VideoPosterImage
                  videoUrl={sharedPostCard.videoUrl}
                  videoThumbnailUrl={sharedPostCard.sourcePost?.video_thumbnail_url ?? null}
                  style={StyleSheet.absoluteFill}
                  recyclingKey={sharedPostCard.videoUrl}
                />
              ) : null}

              {sharedPostCard.videoUrl ? (
                <View
                  style={{
                    ...StyleSheet.absoluteFill,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  pointerEvents="none"
                >
                  <View
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 26,
                      backgroundColor: 'rgba(0,0,0,0.52)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="play" size={24} color="#FFFFFF" style={{ marginLeft: 3 }} />
                  </View>
                </View>
              ) : null}

              <View style={styles.sharedCardScrim} pointerEvents="none">
                <Svg width="100%" height="100%" preserveAspectRatio="none">
                  <Defs>
                    <LinearGradient id="studio-shared-card-grad" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                      <Stop offset="0.45" stopColor="#000000" stopOpacity="0.18" />
                      <Stop offset="1" stopColor="#000000" stopOpacity="0.72" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill="url(#studio-shared-card-grad)" />
                </Svg>
              </View>

              <View style={styles.sharedCardTopRow} pointerEvents="box-none">
                <View style={styles.sharedCardPill}>
                  <Text style={styles.sharedCardPillText}>Shared to Studio</Text>
                </View>

                <View style={styles.sharedCardTopActions} pointerEvents="box-none">
                  <TouchableOpacity
                    style={styles.sharedCardCloseBtn}
                    onPress={() => {
                      const targetUri = sharedPostCard.videoUrl ?? sharedPostCard.imageUrl;
                      setSharedPostCard(null);
                      if (targetUri) {
                        setAttachments((prev) => prev.filter((a) => a.uri !== targetUri));
                      }
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Remove shared media"
                  >
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.sharedCardBottom} pointerEvents="none">
                <View style={styles.sharedCardAuthorRow}>
                  <View style={styles.sharedCardAvatar}>
                    {sharedPostCard.authorAvatarUrl ? (
                      <Image
                        source={{ uri: sharedPostCard.authorAvatarUrl }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={styles.sharedCardAvatarText}>
                        {authorLabel[0]?.toUpperCase() ?? 'U'}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.sharedCardAuthorName} numberOfLines={1}>
                    {authorLabel}
                  </Text>
                </View>
                {sharedPostCard.caption ? (
                  <Text style={styles.sharedCardCaption} numberOfLines={2}>
                    {sharedPostCard.caption}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.emptyWrap}>
        <View
          style={[
            styles.emptyIconPlate,
            {
              borderColor: `${colors.primary}40`,
              backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.surface,
            },
          ]}
        >
          <MaterialCommunityIcons name="creation-outline" size={36} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>How can we help?</Text>
      </View>
    );
  }, [
    colors,
    hideSharedCardPhoto,
    isDark,
    isStudioVideoFullViewOpen,
    measureSharedCardRect,
    openFullViewVideo,
    sharedHeroPostId,
    sharedPostCard,
    sharedVideoMuted,
    turns.length,
    user?.id,
    windowHeight,
    windowWidth,
  ]);

  // ── Render ───────────────────────────────────────────────────────────────
  const headerTint = isDark ? 'rgba(15,15,22,0.52)' : 'rgba(255,255,255,0.68)';
  const blurIntensity = Platform.OS === 'android' ? 35 : isDark ? 58 : 72;
  /** iOS lifts the dock by keyboard height; Android `resize` already shrinks the window. */
  const keyboardLift = Platform.OS === 'ios' ? keyboardHeight : 0;
  /** Space below list content so the composer never covers the last line — no extra viewport filler. */
  const listPaddingBottom = useMemo(
    () => composerDockHeight + keyboardLift + Spacing.lg + Spacing.md,
    [composerDockHeight, keyboardLift],
  );
  const composerBottomInset = keyboardHeight > 0 ? Spacing.xs : insets.bottom;
  const inputMaxHeight = Math.max(96, Math.round(windowHeight * 0.22));
  /** Tall stage only when framing the latest turn with keyboard hidden. */
  const chatViewportHeight = useMemo(
    () => Math.max(280, Math.round(windowHeight - composerDockHeight - insets.top - 56)),
    [windowHeight, composerDockHeight, insets.top],
  );
  const focusFooterSpacerHeight = useMemo(() => {
    if (!framingLatest || keyboardHeight > 0 || turns.length === 0) return 0;
    const measured = latestTurnHeight > 0 ? latestTurnHeight : 160;
    return Math.max(Spacing.xl, chatViewportHeight - measured);
  }, [framingLatest, keyboardHeight, turns.length, latestTurnHeight, chatViewportHeight]);

  const FocusFooterSpacer = useMemo(
    () =>
      focusFooterSpacerHeight > 0
        ? () => <View style={{ height: focusFooterSpacerHeight }} accessibilityElementsHidden importantForAccessibility="no" />
        : null,
    [focusFooterSpacerHeight],
  );

  const chatCanvasBg = isDark ? '#000000' : colors.background;

  return (
    <View style={[styles.root, { backgroundColor: chatCanvasBg }]}>
      <View style={styles.flex1}>
        {/* Thread: latest exchange pinned to top; empty space below; scroll up for history */}
        <View style={[styles.flex1, { backgroundColor: chatCanvasBg }]}>
          <FlatList
            ref={listRef}
            data={turns}
            extraData={`${turnsLayoutSignature}:${framingLatest}:${keyboardHeight}:${latestTurnHeight}:${sharingTurnId}:${turns.filter((t) => t.sharedToFeed).length}`}
            style={styles.flex1}
            onLayout={(e) => {
              scrollMetricsRef.current.layoutHeight = e.nativeEvent.layout.height;
            }}
            keyExtractor={(t) => t.id}
            renderItem={({ item, index }) => {
              const isLatest = index === turns.length - 1;
              return (
                <View
                  style={isLatest ? styles.latestTurnStage : styles.pastTurnStage}
                  onLayout={
                    isLatest
                      ? (e) => {
                        const h = Math.ceil(e.nativeEvent.layout.height);
                        setLatestTurnHeight((prev) => (prev === h ? prev : h));
                      }
                      : undefined
                  }
                >
                  <ChatTurnItem
                    turn={item}
                    isDark={isDark}
                    colors={colors}
                    labelFor={labelFor}
                    onRetryModel={retryModelPoll}
                    onEditTurn={handleEditTurn}
                    onShareTurn={openShareSheet}
                    onResponseFeedback={handleResponseFeedback}
                    sharingTurnId={sharingTurnId}
                  />
                </View>
              );
            }}
            ListFooterComponent={FocusFooterSpacer}
            ListEmptyComponent={EmptyState}
            showsVerticalScrollIndicator={false}
            bounces
            overScrollMode="always"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            scrollIndicatorInsets={{ top: studioHeaderHeight }}
            contentContainerStyle={[
              styles.listContent,
              turns.length === 0 && styles.listContentEmpty,
              { paddingTop: studioHeaderHeight + Spacing.md, paddingBottom: listPaddingBottom },
            ]}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
            onMomentumScrollEnd={handleMomentumScrollEnd}
            onScrollToIndexFailed={handleScrollToIndexFailed}
            onContentSizeChange={(_w, h) => {
              scrollMetricsRef.current.contentHeight = h;
              const { offsetY, layoutHeight } = scrollMetricsRef.current;
              applyScrollButtonVisibility(offsetY, h, layoutHeight);

              if (pendingScrollToBottomRef.current) {
                scrollToMaxOffset(false);
                return;
              }

              if (turns.length === 0 || keyboardHeight > 0 || !framingLatestRef.current) return;
              if (!followLatestRef.current) return;
              pendingAnchorCaptureRef.current = true;
              scrollToTurnIndex(turns.length - 1, false);
            }}
          />

          {showScrollBtn && keyboardHeight === 0 ? (
            <TouchableOpacity
              style={[
                styles.scrollToBottomBtn,
                {
                  bottom: composerDockHeight + Spacing.lg + 10,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : colors.surface,
                  borderColor: colors.borderLight,
                  shadowColor: colors.black,
                },
              ]}
              onPress={() => scrollToChatEnd(true)}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel="Scroll to bottom"
            >
              <Ionicons name="chevron-down" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {/* Floating Glass Header */}
          <View style={styles.headerShell} pointerEvents="box-none">
            <View style={[styles.aiStudioMinimalHeaderRow, { paddingTop: insets.top + Spacing.sm }]}>
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setModelPickerOpen(false);
                  setAttachMenuOpen(false);
                  setHelpGuideOpen(false);
                  setHistoryOpen(true);
                }}
                activeOpacity={0.78}
                style={[
                  styles.headerGlassCircle,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.06)',
                  },
                ]}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Chats menu"
                accessibilityHint="Open past conversations"
              >
                <BlurView
                  tint={isDark ? 'dark' : 'light'}
                  intensity={Platform.OS === 'android' ? 28 : 52}
                  style={StyleSheet.absoluteFill}
                />
                <View style={styles.headerTwoLineIcon}>
                  <View style={[styles.headerTwoLineBar, { backgroundColor: colors.text }]} />
                  <View style={[styles.headerTwoLineBar, { backgroundColor: colors.text }]} />
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setAttachMenuOpen(false);
                  setHelpGuideOpen(false);
                  setModelPickerOpen(true);
                }}
                activeOpacity={0.75}
                style={styles.headerModelDropdownBtn}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={`Select AI model, currently ${modelSelectionSummary}`}
              >
                <Text style={[styles.headerModelTitle, { color: colors.text }]} numberOfLines={1}>
                  {modelSelectionSummary}
                </Text>
                <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setModelPickerOpen(false);
                  setAttachMenuOpen(false);
                  setHelpGuideOpen(true);
                }}
                activeOpacity={0.78}
                style={[
                  styles.headerGlassCircle,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.06)',
                  },
                ]}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="klencr help and options"
              >
                <BlurView
                  tint={isDark ? 'dark' : 'light'}
                  intensity={Platform.OS === 'android' ? 28 : 52}
                  style={StyleSheet.absoluteFill}
                />
                <Image
                  source={KLENCR_HEADER_LOGO}
                  style={{ width: 28, height: 28 }}
                  contentFit="contain"
                />
              </TouchableOpacity>
            </View>
          </View>

          <View
            onLayout={onComposerDockLayout}
            style={[styles.composerDockOuter, styles.composerDockAbsolute, { bottom: keyboardLift }]}
          >
            {/* Voice input indicator */}
            {isListening && (
              <View
                style={[
                  styles.recordingBar,
                  {
                    backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : '#FEF2F2',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: `${colors.error}55`,
                    marginHorizontal: 0,
                    paddingHorizontal: Spacing.md,
                    marginBottom: Spacing.xs,
                  },
                ]}
              >
                <View style={styles.recordingDot} />
                <Text style={[styles.recordingLabel, { color: colors.error }]}>
                  Listening… tap Stop when done
                </Text>
                <TouchableOpacity onPress={handleCancelVoiceInput} hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}>
                  <Text style={{ color: colors.error, fontSize: FontSize.sm, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
              </View>
            )}

            {!isPremium ? (
              <Text
                style={[
                  styles.studioDailyQuotaHint,
                  {
                    color:
                      studioDailyQuota.remaining <= 0 && !studioDailyQuotaLoading
                        ? colors.error
                        : colors.textSecondary,
                  },
                ]}
              >
                {studioDailyQuotaLoading
                  ? 'Checking today’s message quota…'
                  : formatAiStudioDailyQuotaLabel(studioDailyQuota)}
              </Text>
            ) : null}

            {/* Composer — single pill: input + attach + model + send */}
            <View
              style={[
                styles.composerShell,
                {
                  paddingBottom: composerBottomInset,
                  paddingHorizontal: Spacing.sm,
                  paddingTop: Spacing.sm,
                },
              ]}
            >
              <View
                style={[
                  styles.composerUnified,
                  {
                    backgroundColor: isDark ? '#1E1E1E' : colors.surface,
                    borderColor: isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight,
                  },
                ]}
              >
                {composerMediaAttachment && !sharedPostCard ? (
                  <AiStudioComposerMediaPreview
                    attachment={composerMediaAttachment}
                    isDark={isDark}
                    colors={colors}
                    uploading={uploadingMedia}
                    onRemove={() => {
                      if (uploadingMedia) return;
                      const idx = attachments.findIndex(
                        (a) =>
                          a.uri === composerMediaAttachment.uri &&
                          a.type === composerMediaAttachment.type,
                      );
                      if (idx >= 0) removeAttachment(idx);
                    }}
                  />
                ) : null}

                {composerFileAttachments.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.composerFileStrip}
                    contentContainerStyle={styles.composerFileStripContent}
                    keyboardShouldPersistTaps="handled"
                  >
                    {composerFileAttachments.map((att, i) => {
                      const idx = attachments.findIndex((a) => a.uri === att.uri && a.type === att.type);
                      return (
                        <AttachmentPill
                          key={`${att.uri}-${i}`}
                          attachment={att}
                          onRemove={() => removeAttachment(idx >= 0 ? idx : i)}
                          isDark={isDark}
                        />
                      );
                    })}
                  </ScrollView>
                ) : null}

                <TextInput
                  style={[
                    styles.geminiInput,
                    {
                      color: colors.text,
                      maxHeight: inputMaxHeight,
                      ...(Platform.OS === 'android'
                        ? ({ textAlignVertical: 'top', includeFontPadding: false } as object)
                        : {}),
                    },
                  ]}
                  placeholder={isListening ? 'Listening… tap Stop when done' : 'Message klencr…'}
                  placeholderTextColor={isDark ? 'rgba(255,255,255,0.35)' : colors.textTertiary}
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={2000}
                  editable={!sending && !isListening}
                  returnKeyType="default"
                  blurOnSubmit={false}
                  ref={composerInputRef}
                  onFocus={() => setShowScrollBtn(false)}
                />

                {attachMenuOpen && (
                  <View style={[styles.geminiAttachMenu, { borderTopColor: isDark ? 'rgba(255,255,255,0.07)' : colors.borderLight }]}>
                    {[
                      { icon: 'image-outline' as const, label: 'Photo', action: () => { setAttachMenuOpen(false); handlePickImage(); } },
                      { icon: 'camera-outline' as const, label: 'Camera', action: () => { setAttachMenuOpen(false); handleCamera(); } },
                      { icon: 'videocam-outline' as const, label: 'Video', action: () => { setAttachMenuOpen(false); void handlePickVideo(); } },
                      { icon: 'attach-outline' as const, label: 'File', action: () => { setAttachMenuOpen(false); handlePickFile(); } },
                      ...(speechInputAvailable
                        ? [{
                          icon: (isListening ? 'stop-circle-outline' : 'mic-outline') as 'stop-circle-outline' | 'mic-outline',
                          label: isListening ? 'Stop' : 'Voice',
                          action: () => { setAttachMenuOpen(false); void handleVoiceToggle(); },
                        }]
                        : []),
                    ].map(({ icon, label, action }) => (
                      <TouchableOpacity
                        key={label}
                        onPress={action}
                        disabled={sending}
                        style={styles.geminiAttachBtn}
                      >
                        <Ionicons name={icon} size={20} color={icon.includes('stop') ? colors.error : colors.primary} />
                        <Text style={[styles.geminiAttachLabel, { color: colors.textSecondary }]}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <View style={styles.composerToolbar}>
                  <TouchableOpacity
                    onPress={() => setWebSearchEnabled((v) => !v)}
                    disabled={sending || isListening}
                    style={[
                      styles.composerToolBtn,
                      webSearchEnabled && {
                        backgroundColor: `${colors.primary}18`,
                        borderRadius: BorderRadius.full,
                      },
                    ]}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: webSearchEnabled }}
                    accessibilityLabel="Web search"
                    accessibilityHint="Search the web before the AI answers"
                  >
                    <Ionicons
                      name={webSearchEnabled ? 'globe' : 'globe-outline'}
                      size={21}
                      color={webSearchEnabled ? colors.primary : sending || isListening ? colors.textTertiary : colors.textSecondary}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setModelPickerOpen(false);
                      setAttachMenuOpen((v) => !v);
                    }}
                    disabled={sending || isListening}
                    style={styles.composerToolBtn}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityLabel="Add attachment"
                  >
                    <Ionicons
                      name={attachMenuOpen ? 'close' : 'add'}
                      size={22}
                      color={sending || isListening ? colors.textTertiary : attachMenuOpen ? colors.primary : colors.textSecondary}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.composerModelPicker,
                      { opacity: sending || isListening ? 0.55 : 1 },
                    ]}
                    onPress={() => {
                      if (sending || isListening) return;
                      Keyboard.dismiss();
                      setAttachMenuOpen(false);
                      setModelPickerOpen(true);
                    }}
                    disabled={sending || isListening}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Choose AI model"
                    accessibilityHint={`Current selection: ${modelSelectionSummary}`}
                  >
                    <Text
                      style={[styles.composerModelPickerText, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {modelSelectionSummary}
                    </Text>
                    <Ionicons name="chevron-down" size={15} color={colors.textTertiary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleSend}
                    disabled={!canSend}
                    style={[
                      styles.geminiSendBtn,
                      {
                        backgroundColor: canSend ? colors.primary : isDark ? 'rgba(255,255,255,0.1)' : colors.borderLight,
                      },
                    ]}
                    activeOpacity={0.8}
                    accessibilityLabel="Send message"
                  >
                    {sending ? (
                      <ActivityIndicator size="small" color={canSend ? '#fff' : colors.textTertiary} />
                    ) : (
                      <Ionicons name="arrow-up" size={20} color={canSend ? '#fff' : colors.textTertiary} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </View>
      </View>

      <Modal
        visible={modelPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModelPickerOpen(false)}
      >
        <View style={styles.modelPickerModalRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            style={[
              styles.modelPickerBackdrop,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.62)' : 'rgba(15,23,42,0.42)' },
            ]}
            onPress={() => setModelPickerOpen(false)}
          />
          <View
            style={[
              styles.modelPickerSheet,
              {
                backgroundColor: isDark ? '#1e1e2c' : colors.surfaceElevated,
                borderTopColor: colors.borderLight,
                shadowColor: '#000',
                paddingBottom: Math.max(insets.bottom, Spacing.lg),
              },
            ]}
          >
            <View style={[styles.modelPickerGrabber, { backgroundColor: colors.border }]} />
            <Text style={[styles.modelPickerSheetTitle, { color: colors.text }]}>Models</Text>
            <Text style={[styles.modelPickerSheetHint, { color: colors.textSecondary }]}>
              Pick one model for this chat.
            </Text>

            <AiModelTierSelector
              tier={modelTier}
              onTierChange={setModelTier}
              isPremium={isPremium}
              isDark={isDark}
              colors={colors}
              onUpgradePress={() => {
                setModelPickerOpen(false);
                setPremiumModalOpen(true);
              }}
              compact
            />

            {MODEL_ORDER.map((m) => {
              const on = selectedModels.has(m);
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.modelPickerRow, { borderBottomColor: colors.borderLight }]}
                  activeOpacity={0.75}
                  onPress={() => selectModel(m)}
                >
                  <AiModelLogo model={m} size={28} isDark={isDark} style={{ marginRight: Spacing.md }} />
                  <Text style={[styles.modelPickerRowName, { color: colors.text }]}>{labelFor(m)}</Text>
                  <View
                    style={[
                      styles.modelPickerRadioOuter,
                      { borderColor: on ? colors.primary : colors.border },
                    ]}
                  >
                    {on ? <View style={[styles.modelPickerRadioInner, { backgroundColor: colors.primary }]} /> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[styles.modelPickerDone, { backgroundColor: colors.primary }]}
              onPress={() => setModelPickerOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Done"
            >
              <Text style={styles.modelPickerDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={historyOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.historyModalRoot}>
          <View
            style={[
              styles.historyDrawer,
              {
                width: historyDrawerWidth,
                backgroundColor: colors.surface,
                borderRightColor: colors.borderLight,
                paddingTop: insets.top + Spacing.sm,
                paddingBottom: Math.max(insets.bottom, Spacing.md),
              },
            ]}
          >
            <Text style={[styles.historyDrawerHeadline, { color: colors.text }]}>AI Studio</Text>

            <TouchableOpacity
              style={[styles.historyMenuRow, { borderBottomColor: colors.borderLight }]}
              onPress={() => void startNewStudioChat()}
              accessibilityRole="button"
              accessibilityLabel="Start new chat"
            >
              <Ionicons name="create-outline" size={22} color={colors.primary} />
              <Text style={[styles.historyMenuRowLabel, { color: colors.primary }]}>New chat</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.historyMenuRow, { borderBottomColor: colors.borderLight }]}
              onPress={() => {
                setHistoryOpen(false);
                goBackToFeed();
              }}
              accessibilityRole="button"
              accessibilityLabel="Go to feed"
            >
              <Ionicons name="home-outline" size={22} color={colors.textSecondary} />
              <Text style={[styles.historyMenuRowLabel, { color: colors.text }]}>Feed</Text>
            </TouchableOpacity>

            {isPremium ? (
              <View style={styles.historyUsageWrap}>
                <PremiumAiUsageBar usage={premiumAiUsage} loading={premiumAiUsageLoading} />
              </View>
            ) : null}

            <Text style={[styles.historySectionLabel, { color: colors.textTertiary }]}>
              Your conversations ({historyRows.length})
            </Text>

            <View style={styles.historyListWrap}>
              {!sessionsHydrated ? (
                <ActivityIndicator color={colors.primary} style={{ marginTop: Spacing.lg }} />
              ) : historyRows.length === 0 ? (
                <Text style={[styles.historyEmpty, { color: colors.textSecondary }]}>
                  No saved chats yet. Send a message to save one here.
                </Text>
              ) : (
                <FlatList
                  data={historyRows}
                  keyExtractor={(s) => s.id}
                  style={styles.historyList}
                  contentContainerStyle={styles.historyListContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  renderItem={({ item }) => {
                    const active = item.id === activeSessionId;
                    return (
                      <TouchableOpacity
                        style={[
                          styles.historyChatRow,
                          {
                            borderColor: colors.borderLight,
                            backgroundColor: active ? `${colors.primary}16` : 'transparent',
                          },
                        ]}
                        onPress={() => void openHistoricalSession(item)}
                        onLongPress={() => confirmDeleteHistoricSession(item)}
                        delayLongPress={420}
                        activeOpacity={0.75}
                        accessibilityHint="Long press to delete"
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[styles.historyChatTitle, { color: colors.text }]} numberOfLines={2}>
                            {item.title.trim() ? item.title : deriveSessionTitle(item.turns)}
                          </Text>
                          <Text style={[styles.historyChatMeta, { color: colors.textTertiary }]}>
                            {formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })}
                            {active ? ' · Open' : ''}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                      </TouchableOpacity>
                    );
                  }}
                />
              )}
            </View>

            <Text style={[styles.historyHintFoot, { color: colors.textTertiary }]}>
              Long‑press a chat to remove it from this device.
            </Text>
          </View>

          <Pressable
            style={[
              styles.historyBackdropFlex,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.5)' : 'rgba(15,23,42,0.36)' },
            ]}
            onPress={() => setHistoryOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
        </View>
      </Modal>

      <Modal
        visible={helpGuideOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHelpGuideOpen(false)}
      >
        <View style={styles.helpGuideModalRoot} pointerEvents="box-none">
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.4)' },
            ]}
            onPress={() => setHelpGuideOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss help"
          />
          <View
            style={[
              styles.helpGuideCard,
              {
                backgroundColor: isDark ? '#1e1e2c' : colors.surfaceElevated,
                borderColor: colors.borderLight,
                maxHeight: Math.min(windowHeight * 0.78, 560),
              },
            ]}
            pointerEvents="auto"
          >
            <View style={styles.helpGuideCardHeader}>
              <Text style={[styles.helpGuideTitle, { color: colors.text }]}>How AI Studio works</Text>
              <TouchableOpacity
                onPress={() => setHelpGuideOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close help"
              >
                <Ionicons name="close" size={26} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.helpGuideScroll}
              contentContainerStyle={styles.helpGuideScrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={[styles.helpGuideLead, { color: colors.textSecondary }]}>
                Ask once and get a reply from the model you pick — ChatGPT, Claude, Gemini, Grok, or klencr 1.0.
              </Text>

              <Text style={[styles.helpGuideSectionTitle, { color: colors.text }]}>Menu (top left)</Text>
              <Text style={[styles.helpGuideBody, { color: colors.textSecondary }]}>
                Open your conversation list, start a brand-new chat, or jump back to the main feed. Past chats you
                have sent messages in are kept on this device for your account so you can revisit them.
              </Text>

              <Text style={[styles.helpGuideSectionTitle, { color: colors.text }]}>Composer & models</Text>
              <Text style={[styles.helpGuideBody, { color: colors.textSecondary }]}>
                Type your question, then send. Use the model picker to choose ChatGPT, Claude, Gemini, Grok, or klencr
                1.0. klencr 1.0 is free for everyone; Latest AI tier unlocks flagship models for Pro. You can add a
                photo, voice note, or file when the prompt needs extra context.
              </Text>

              <Text style={[styles.helpGuideSectionTitle, { color: colors.text }]}>Answers</Text>
              <Text style={[styles.helpGuideBody, { color: colors.textSecondary }]}>
                The selected model answers in the thread. Use copy actions on a reply when you want to use the text
                elsewhere.
              </Text>

              <Text style={[styles.helpGuideSectionTitle, { color: colors.text }]}>Limits & storage</Text>
              <Text style={[styles.helpGuideBody, { color: colors.textSecondary }]}>
                Published questions and daily AI usage follow your account rules in the rest of the app. This screen’s
                chat history in the menu is saved locally on your phone or tablet.
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <AiStudioShareToFeedSheet
        visible={shareTarget != null}
        visibility={shareVisibility}
        sharing={sharingTurnId != null}
        onClose={closeShareSheet}
        onSelectVisibility={setShareVisibility}
        onConfirm={() => {
          void confirmShareToFeed();
        }}
      />

      <PremiumUpgradeModal
        visible={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        onContinue={async () => {
          setPremiumModalOpen(false);
          await subscribe();
        }}
        loading={subscribeLoading}
      />

      <RewardedAdsGateModal
        visible={rewardedAdsVisible}
        required={rewardedAdsRequired}
        onComplete={handleRewardedAdsComplete}
        onCancel={handleRewardedAdsCancel}
      />

      {sharedPostCard?.imageUrl && !sharedPostCard.videoUrl ? (
        <CachedImageViewer
          visible={sharedViewerOpen}
          uri={sharedPostCard.imageUrl}
          postId={sharedHeroPostId}
          initialAspectRatio={sharedImageAspect}
          onViewerShown={() => setHideSharedCardPhoto(true)}
          onBeforeClose={() => setHideSharedCardPhoto(false)}
          onRequestClose={() => {
            setHideSharedCardPhoto(false);
            setSharedViewerOpen(false);
          }}
          HeaderComponent={SharedViewerHeader}
        />
      ) : null}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  scrollToBottomBtn: {
    position: 'absolute',
    alignSelf: 'center',
    right: Spacing.lg,
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 5,
  },

  // Header — floating glass pills over soft blur/gradient fade
  headerShell: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    overflow: 'hidden',
  },
  headerTintOverlay: {
    ...StyleSheet.absoluteFill,
  },
  aiStudioMinimalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md + 2,
    paddingBottom: Spacing.md,
  },
  headerGlassCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  headerTwoLineIcon: {
    width: 17,
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTwoLineBar: {
    width: 17,
    height: 1.8,
    borderRadius: 1,
  },
  headerModelDropdownBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  headerModelTitle: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.25,
    flexShrink: 1,
  },
  headerGlassCapsule: {
    height: 42,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 2,
    overflow: 'hidden',
  },
  headerCapsuleAction: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiStudioHeaderSideSlot: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiStudioHeaderCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  headerHamburgerBtn: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },

  helpGuideModalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  helpGuideCard: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 420,
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  helpGuideCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  helpGuideTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.3,
    flex: 1,
    paddingRight: Spacing.md,
  },
  helpGuideLead: {
    fontSize: FontSize.sm,
    lineHeight: 21,
    marginBottom: Spacing.lg,
  },
  helpGuideScroll: {
    maxHeight: 360,
  },
  helpGuideScrollContent: {
    paddingBottom: Spacing.lg,
  },
  helpGuideSectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  helpGuideBody: {
    fontSize: FontSize.sm,
    lineHeight: 21,
    marginBottom: Spacing.md,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  headerEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 2,
  },
  headerIconBg: {
    width: 46,
    height: 46,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 1,
  },
  headerSubtitle: {
    fontSize: FontSize.sm,
    fontWeight: '500',
  },
  headerClearBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.xs,
    flexShrink: 0,
  },
  headerRightSlot: {
    width: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerRightPlaceholder: {
    width: 40,
    height: 40,
  },

  // Past chats drawer (stored on device per user via AsyncStorage)
  historyModalRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  historyDrawer: {
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.md,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  historyBackdropFlex: {
    flex: 1,
  },
  historyDrawerHeadline: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  historyMenuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  historyMenuRowLabel: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
    minWidth: 0,
  },
  historySectionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
    paddingHorizontal: Spacing.xs,
  },
  historyUsageWrap: {
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  historyListWrap: {
    flex: 1,
    minHeight: 0,
    marginTop: Spacing.xs,
  },
  historyList: {
    flex: 1,
  },
  historyListContent: {
    paddingBottom: Spacing.sm,
    flexGrow: 1,
  },
  historyEmpty: {
    textAlign: 'center',
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.md,
  },
  historyChatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.md,
    marginBottom: Spacing.xs,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  historyChatTitle: {
    fontSize: FontSize.md,
    fontWeight: '600',
    lineHeight: 22,
  },
  historyChatMeta: {
    fontSize: FontSize.xs,
    marginTop: 3,
    fontWeight: '500',
  },
  historyHintFoot: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    lineHeight: 18,
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },

  listContent: {
    paddingHorizontal: Spacing.lg + 2,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },

  emptyWrap: {
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xxl,
  },
  sharedEmptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  sharedCardShadow: {
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: '#12121A',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 24,
    elevation: 12,
  },
  sharedCardRoot: {
    flex: 1,
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    backgroundColor: '#12121A',
  },
  sharedCardScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '52%',
  },
  sharedCardTopRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sharedCardTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sharedVideoModalRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  sharedVideoModalClose: {
    position: 'absolute',
    right: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sharedCardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(108,92,231,0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  sharedCardPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  sharedCardCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.52)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  sharedCardBottom: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    gap: 6,
  },
  sharedCardAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sharedCardAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#6C5CE7',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sharedCardAvatarText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  sharedCardAuthorName: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  sharedCardCaption: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 13,
    lineHeight: 18,
  },
  sharedTextCardShadow: {
    borderRadius: 24,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 20,
    elevation: 10,
  },
  sharedTextCardRoot: {
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  sharedTextCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sharedTextCardBody: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '600',
  },
  sharedTextCardAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emptyIconPlate: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: '400',
    textAlign: 'center',
  },
  emptyModelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  emptyModelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyModelName: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },

  turnWrap: {
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  conversationTurn: {
    paddingTop: 0,
    paddingBottom: Spacing.sm,
    gap: Spacing.lg + 2,
  },
  pastTurnStage: {
    paddingBottom: Spacing.xl,
  },
  latestTurnStage: {
    justifyContent: 'flex-start',
    alignItems: 'stretch',
    paddingTop: 0,
    paddingBottom: 0,
  },
  userMessageBlock: {
    alignItems: 'flex-end',
    width: '100%',
  },
  userBubble: {
    maxWidth: '78%',
    borderRadius: 26,
    overflow: 'hidden',
    paddingHorizontal: Spacing.md + 6,
    paddingVertical: Spacing.sm + 6,
  },
  userBubbleImage: {
    width: '100%',
    height: 168,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.sm,
  },
  userBubbleFilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    marginBottom: Spacing.xs,
    alignSelf: 'flex-start',
    maxWidth: 240,
    borderWidth: StyleSheet.hairlineWidth,
  },
  userBubbleFileName: {
    fontSize: FontSize.xs,
    flexShrink: 1,
  },
  userBubbleText: {
    fontSize: FontSize.md,
    fontWeight: '400',
    lineHeight: 24,
    letterSpacing: 0.15,
  },

  aiMessageBlock: {
    width: '100%',
    paddingRight: Spacing.sm,
    overflow: 'visible',
  },
  aiResponseFadeIn: {
    width: '100%',
  },
  aiResponseText: {
    fontSize: FontSize.md,
    fontWeight: '400',
  },
  aiActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    marginTop: Spacing.md,
  },
  aiActionBtn: {
    padding: 4,
  },
  aiDisclaimer: {
    fontSize: 11,
    fontWeight: '400',
    marginTop: Spacing.sm + 2,
    lineHeight: 16,
    opacity: 0.85,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  retryBtnText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  modelCardText: {
    fontSize: FontSize.md,
    fontWeight: '400',
  },
  modelCardError: {
    fontSize: FontSize.sm,
    lineHeight: 20,
  },

  studioDailyQuotaHint: {
    fontSize: FontSize.xs,
    lineHeight: 16,
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xs,
  },

  composerShell: {
    width: '100%',
  },
  composerUnified: {
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  composerFileStrip: {
    marginBottom: Spacing.xs,
  },
  composerFileStripContent: {
    gap: Spacing.sm,
    paddingBottom: 2,
  },
  composerToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingTop: Spacing.xs,
  },
  composerToolBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerModelPicker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 0,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  composerModelPickerText: {
    flexShrink: 1,
    fontSize: FontSize.sm,
    fontWeight: '600',
    textAlign: 'center',
  },

  composerDockOuter: {
    paddingTop: 0,
    width: '100%',
    paddingHorizontal: 0,
  },
  composerDockAbsolute: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
  },

  /* Floating composer */
  geminiInput: {
    fontSize: FontSize.md,
    lineHeight: 22,
    minHeight: 40,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Platform.OS === 'ios' ? Spacing.xs : Spacing.xs,
    letterSpacing: 0,
    width: '100%',
  },

  modelPickerModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modelPickerBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  modelPickerSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 28,
  },
  modelPickerGrabber: {
    width: 40,
    height: 5,
    borderRadius: BorderRadius.sm,
    alignSelf: 'center',
    marginBottom: Spacing.md,
    opacity: 0.85,
  },
  modelPickerSheetTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: Spacing.xs,
  },
  modelPickerSheetHint: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginBottom: Spacing.sm,
  },
  modelPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.md,
    paddingRight: Spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modelPickerRowName: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
    paddingRight: Spacing.md,
  },
  modelPickerRadioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelPickerRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  modelPickerDone: {
    marginTop: Spacing.xl,
    paddingVertical: Spacing.md + 2,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
  },
  modelPickerDoneText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  geminiSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  geminiAttachMenu: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  geminiAttachBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
  geminiAttachLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },

  attachStrip: {
    maxHeight: 100,
    marginBottom: Spacing.xs,
  },
  attachStripContent: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    gap: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  attachPill: {
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(148,163,184,0.35)',
  },
  attachPillImage: {
    width: 76,
    height: 76,
    borderRadius: BorderRadius.sm,
  },
  attachPillFile: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
    maxWidth: 220,
  },
  attachPillLabel: {
    fontSize: FontSize.sm,
    fontWeight: '500',
    flexShrink: 1,
  },
  attachPillRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    zIndex: 10,
  },

  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    gap: Spacing.sm,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  recordingLabel: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
