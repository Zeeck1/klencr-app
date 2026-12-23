import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Animated,
  Alert,
  ActivityIndicator,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
  useWindowDimensions,
  Switch,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useNavigation,
  useFocusEffect,
  usePreventRemove,
  CommonActions,
  type NavigationAction,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import ImageView from 'react-native-image-viewing';
import { AnswerCardSkeleton } from '../components/SkeletonLoader';
import { ExpandableAiResponseText } from '../components/ExpandableAiResponseText';
import { makeImageViewerHeader } from '../components/ImageViewerSafeHeader';
import { useQuestion } from '../hooks/useQuestion';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { RootStackParamList } from '../navigation/types';
import type { PostVisibility } from '../types/database';
import type { AiModelName } from '../types/models';
import {
  AI_MODELS,
  AI_MODEL_ORDER,
  MODEL_BRAND,
  getEffectiveDailyAiQuestionLimit,
  getEffectiveDailyVideoPostLimit,
  getModelAccent,
} from '../types/models';
import { pickAndPrepareVideo, type PreparedVideo } from '../lib/videoUpload';
import { CreateVideoPreview } from '../components/CreateVideoPreview';
import { CreateQuestionMediaRecap } from '../components/CreateQuestionMediaRecap';
import { getDailyVideoPostCount, getSmartfeedNormalAiQuota } from '../lib/api';
import { prepareAiResponseText, resolveAiAnswerDisplay } from '../lib/decodeHtmlEntities';
import { useSubscription } from '../hooks/useSubscription';
import { PremiumUpgradeModal } from '../components/PremiumUpgradeModal';
import { APP_PREMIUM_NAME } from '../constants/appBranding';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SocialLabels } from '../constants/socialLabels';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { usePremiumAiUsage } from '../hooks/usePremiumAiUsage';
import { useAiModelTier } from '../hooks/useAiModelTier';
import { AiModelTierSelector } from '../components/AiModelTierSelector';
import { AiModelLogo } from '../components/AiModelLogo';
import { getModelTierDisplayName } from '../constants/aiModelTier';
import {
  defaultSmartfeedNormalAiQuota,
  formatSmartfeedNormalAiQuotaLabel,
  type SmartfeedNormalAiQuota,
} from '../constants/smartfeedNormalAiQuota';
import { RewardedAdsGateModal } from '../components/RewardedAdsGateModal';
import { rewardedAdsGateCopy } from '../constants/rewardedAds';
import { requiresRewardedAdsForUpload, useRewardedAdsGate } from '../hooks/useRewardedAdsGate';

const IMAGE_QUOTA_TESTING = true;
const UPLOAD_PREVIEW_MAX_HEIGHT = 340;

const COMPOSE_STEPS = [
  { key: 'write', label: 'Write' },
  { key: 'models', label: 'Models' },
  { key: 'options', label: 'Options' },
] as const;

const VISIBILITY_OPTIONS: ReadonlyArray<{
  v: PostVisibility;
  title: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    v: 'public',
    title: 'Public',
    sub: 'Anyone in Smart Feed & on your profile',
    icon: 'globe-outline',
  },
  {
    v: 'followers',
    title: SocialLabels.hooked,
    sub: 'Only people who hooked you',
    icon: 'people-outline',
  },
  {
    v: 'private',
    title: 'Private',
    sub: 'Only visible to you on your profile',
    icon: 'lock-closed-outline',
  },
];

export function CreateQuestionScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'CreateQuestion'>>();
  const { user } = useAuth();
  const isPremium = user?.is_premium ?? false;
  const dailyAiLimit = getEffectiveDailyAiQuestionLimit(user);
  const dailyVideoLimit = getEffectiveDailyVideoPostLimit(user);
  const { loading: subscribeLoading, subscribe } = useSubscription(isPremium);
  const { refresh: refreshPremiumAiUsage, isExhausted: premiumAiExhausted } =
    usePremiumAiUsage(isPremium);
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const { tier: modelTier, setTier: setModelTier } = useAiModelTier(isPremium);
  const [preparedVideo, setPreparedVideo] = useState<PreparedVideo | null>(null);
  const [videosUsedToday, setVideosUsedToday] = useState(0);
  const [videoQuotaLoading, setVideoQuotaLoading] = useState(false);
  const [normalAiQuota, setNormalAiQuota] = useState<SmartfeedNormalAiQuota>(() =>
    defaultSmartfeedNormalAiQuota(),
  );
  const [normalAiQuotaLoading, setNormalAiQuotaLoading] = useState(false);
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  const [question, setQuestion] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [uploadPreviewAspect, setUploadPreviewAspect] = useState<number | null>(null);
  const [uploadPreviewBoxW, setUploadPreviewBoxW] = useState(0);
  const [uploadImageViewerVisible, setUploadImageViewerVisible] = useState(false);
  const [surprisedMode, setSurprisedMode] = useState(false);
  const [selectedModels, setSelectedModels] = useState<Set<AiModelName>>(
    () => new Set<AiModelName>(['claude', 'chatgpt', 'gemini', 'grok']),
  );
  const [aiInstruction, setAiInstruction] = useState('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [postVisibility, setPostVisibility] = useState<PostVisibility>('public');
  const [composeStep, setComposeStep] = useState(0);
  const [showMinLengthHint, setShowMinLengthHint] = useState(false);
  const [activeAnswerIndex, setActiveAnswerIndex] = useState(0);

  const composePagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const answersPagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const questionInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const composeScrollX = useRef(new Animated.Value(0)).current;
  const prevQuestionIdRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
      headerBackButtonMenuEnabled: false,
    });
  }, [navigation]);

  const {
    questionId,
    answers,
    loadingModels,
    error,
    submitting,
    publishing,
    uploadingImage,
    submittedMedia,
    submit,
    publish,
    discard,
    reset,
  } = useQuestion();

  const {
    visible: rewardedAdsVisible,
    required: rewardedAdsRequired,
    requestRewardedAds,
    handleComplete: handleRewardedAdsComplete,
    handleCancel: handleRewardedAdsCancel,
  } = useRewardedAdsGate();

  const limit = dailyAiLimit;
  const normalAiRemaining = normalAiQuota.remaining;
  const usesNormalAiDailyQuota = !isPremium && modelTier === 'normal';
  const videoUploadEnabled = isPremium || usesNormalAiDailyQuota;
  const hasAnswers = Object.keys(answers).length > 0;
  const selectedModelList = useMemo<AiModelName[]>(
    () => AI_MODEL_ORDER.filter((m) => selectedModels.has(m)),
    [selectedModels],
  );
  const allDone = loadingModels.length === 0 && hasAnswers;
  const hasExplicitVideoLimit = Number.isFinite(dailyVideoLimit);
  const videosRemaining = hasExplicitVideoLimit
    ? Math.max(0, dailyVideoLimit - videosUsedToday)
    : Infinity;

  const hasMedia = imageUri != null || preparedVideo != null;
  const hasCaption = question.trim().length >= 3;
  const captionTooShort = (hasMedia || showMinLengthHint) && !hasCaption;

  const quotaBlocked =
    (usesNormalAiDailyQuota && normalAiRemaining <= 0) ||
    Boolean(
      preparedVideo &&
        isPremium &&
        modelTier === 'latest' &&
        hasExplicitVideoLimit &&
        videosRemaining <= 0,
    ) ||
    (isPremium && premiumAiExhausted);

  const canSubmit =
    hasCaption &&
    !submitting &&
    !uploadingImage &&
    selectedModels.size > 0 &&
    !quotaBlocked;

  useFocusEffect(
    useCallback(() => {
      if (isPremium) void refreshPremiumAiUsage();
      if (modelTier !== 'normal') return;
      let cancelled = false;
      setNormalAiQuotaLoading(true);
      getSmartfeedNormalAiQuota()
        .then((quota) => {
          if (!cancelled) setNormalAiQuota(quota);
        })
        .catch(() => {
          if (!cancelled) setNormalAiQuota(defaultSmartfeedNormalAiQuota());
        })
        .finally(() => {
          if (!cancelled) setNormalAiQuotaLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [isPremium, refreshPremiumAiUsage, modelTier]),
  );

  useEffect(() => {
    if (!isPremium || !Number.isFinite(dailyVideoLimit)) {
      setVideosUsedToday(0);
      return;
    }
    let cancelled = false;
    setVideoQuotaLoading(true);
    getDailyVideoPostCount(dailyVideoLimit)
      .then((n) => {
        if (!cancelled) setVideosUsedToday(n);
      })
      .catch(() => {
        if (!cancelled) setVideosUsedToday(0);
      })
      .finally(() => {
        if (!cancelled) setVideoQuotaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPremium, preparedVideo, dailyVideoLimit]);

  const toggleModel = (m: AiModelName) => {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(m)) {
        if (next.size === 1) return prev;
        next.delete(m);
      } else {
        next.add(m);
      }
      return next;
    });
  };

  const UploadImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setUploadImageViewerVisible(false)),
    [],
  );

  useEffect(() => {
    if (!imageUri) {
      setUploadPreviewAspect(null);
      setUploadPreviewBoxW(0);
    }
  }, [imageUri]);

  useEffect(() => {
    if (prevQuestionIdRef.current && !questionId) {
      setSurprisedMode(false);
      setComposeStep(0);
      setActiveAnswerIndex(0);
    }
    if (!prevQuestionIdRef.current && questionId) {
      setActiveAnswerIndex(0);
    }
    prevQuestionIdRef.current = questionId;
  }, [questionId]);

  useEffect(() => {
    if (hasCaption && showMinLengthHint) {
      setShowMinLengthHint(false);
    }
  }, [hasCaption, showMinLengthHint]);

  const uploadPreviewBoxHeight =
    uploadPreviewBoxW > 0
      ? Math.min(uploadPreviewBoxW / (uploadPreviewAspect ?? 4 / 3), UPLOAD_PREVIEW_MAX_HEIGHT)
      : Math.min(260 / (uploadPreviewAspect ?? 4 / 3), UPLOAD_PREVIEW_MAX_HEIGHT);

  const goToComposeStep = useCallback(
    (stepIndex: number) => {
      const clamped = Math.max(0, Math.min(COMPOSE_STEPS.length - 1, stepIndex));
      Keyboard.dismiss();
      setComposeStep(clamped);
      composePagerRef.current?.scrollTo({ x: clamped * windowWidth, animated: true });
    },
    [windowWidth],
  );

  const handleComposeMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, windowWidth));
      const clamped = Math.max(0, Math.min(COMPOSE_STEPS.length - 1, idx));
      if (clamped !== composeStep) {
        Keyboard.dismiss();
        setComposeStep(clamped);
      }
    },
    [composeStep, windowWidth],
  );

  const goToAnswerSlide = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(selectedModelList.length - 1, idx));
      setActiveAnswerIndex(clamped);
      answersPagerRef.current?.scrollTo({ x: clamped * windowWidth, animated: true });
    },
    [selectedModelList.length, windowWidth],
  );

  const handleAnswersMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, windowWidth));
      const clamped = Math.max(0, Math.min(selectedModelList.length - 1, idx));
      if (clamped !== activeAnswerIndex) {
        setActiveAnswerIndex(clamped);
      }
    },
    [activeAnswerIndex, selectedModelList.length, windowWidth],
  );

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow access to your photo library in Settings.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setPreparedVideo(null);
      setImageUri(asset.uri);
      const w = asset.width;
      const h = asset.height;
      if (w && h && w > 0 && h > 0) {
        setUploadPreviewAspect(w / h);
      } else {
        setUploadPreviewAspect(null);
      }
    }
  };

  const pickVideo = async () => {
    if (!videoUploadEnabled) {
      setPremiumModalOpen(true);
      return;
    }
    if (usesNormalAiDailyQuota) {
      if (normalAiRemaining <= 0) {
        Alert.alert(
          'Daily Normal AI limit',
          `You have used all ${normalAiQuota.limit} Smart Feed posts with Normal AI today. Try again tomorrow or switch to Latest AI with ${APP_PREMIUM_NAME}.`,
        );
        return;
      }
    } else if (hasExplicitVideoLimit && videosRemaining <= 0) {
      Alert.alert(
        'Daily video limit',
        `Your daily video limit is ${dailyVideoLimit} post${dailyVideoLimit === 1 ? '' : 's'}. You can post another tomorrow.`,
      );
      return;
    }
    const video = await pickAndPrepareVideo();
    if (!video) return;
    setImageUri(null);
    setUploadPreviewAspect(null);
    setPreparedVideo(video);
  };

  const clearVideo = useCallback(() => {
    setPreparedVideo(null);
  }, []);

  const handleSubmit = async () => {
    if (!hasCaption) {
      setShowMinLengthHint(true);
      goToComposeStep(0);
      setTimeout(() => questionInputRef.current?.focus(), 220);
      return;
    }
    if (!canSubmit) return;

    Keyboard.dismiss();
    let rewardedAdCount = 0;
    if (requiresRewardedAdsForUpload(isPremium, hasMedia)) {
      const watched = await requestRewardedAds(selectedModelList.length);
      if (watched < selectedModelList.length) return;
      rewardedAdCount = watched;
    }

    await submit(
      question.trim(),
      {
        imageUri: preparedVideo ? null : imageUri,
        video: preparedVideo,
      },
      {
        models: selectedModelList,
        instruction: aiInstruction.trim() || null,
        webSearch: webSearchEnabled,
        modelTier,
        rewardedAdCount,
      },
    );
    if (isPremium) void refreshPremiumAiUsage();
    if (usesNormalAiDailyQuota) {
      const quota = await getSmartfeedNormalAiQuota();
      setNormalAiQuota(quota);
    }
  };

  const handleNextOrSubmit = () => {
    if (composeStep === 0 && !hasCaption) {
      setShowMinLengthHint(true);
      questionInputRef.current?.focus();
      return;
    }
    if (composeStep < COMPOSE_STEPS.length - 1) {
      goToComposeStep(composeStep + 1);
      return;
    }
    void handleSubmit();
  };

  const [allowExit, setAllowExit] = useState(false);
  const [pendingExitAction, setPendingExitAction] = useState<NavigationAction | null>(null);
  const promptOpenRef = useRef(false);

  const hasUnsavedDraft =
    !questionId &&
    (question.length > 0 ||
      imageUri != null ||
      preparedVideo != null ||
      aiInstruction.length > 0);

  const shouldPreventRemove = !allowExit && (Boolean(questionId) || hasUnsavedDraft);

  useEffect(() => {
    if (!allowExit || !pendingExitAction) return;
    const action = pendingExitAction;
    setPendingExitAction(null);
    navigation.dispatch(action);
  }, [allowExit, navigation, pendingExitAction]);

  const confirmExitWithAction = useCallback(
    (action: NavigationAction) => {
      if (promptOpenRef.current) return;
      promptOpenRef.current = true;
      Keyboard.dismiss();

      if (questionId) {
        Alert.alert(
          'Discard question?',
          'This action cannot be undone.',
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => {
                promptOpenRef.current = false;
              },
            },
            {
              text: 'Discard',
              style: 'destructive',
              onPress: async () => {
                promptOpenRef.current = false;
                await discard();
                setAllowExit(true);
                setPendingExitAction(action);
              },
            },
          ],
          {
            onDismiss: () => {
              promptOpenRef.current = false;
            },
          },
        );
        return;
      }

      Alert.alert(
        'Are you sure you want to leave?',
        'Your draft will be lost if you leave this page.',
        [
          {
            text: 'Stay',
            style: 'cancel',
            onPress: () => {
              promptOpenRef.current = false;
            },
          },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              promptOpenRef.current = false;
              setAllowExit(true);
              setPendingExitAction(action);
            },
          },
        ],
        {
          onDismiss: () => {
            promptOpenRef.current = false;
          },
        },
      );
    },
    [discard, questionId],
  );

  usePreventRemove(shouldPreventRemove, ({ data }) => {
    confirmExitWithAction(data.action);
  });

  // Disable the native iOS swipe-back while a draft exists so the screen never slides away;
  // a custom left-edge swipe below shows the leave alert instead.
  useLayoutEffect(() => {
    navigation.setOptions({
      gestureEnabled: !shouldPreventRemove,
      fullScreenGestureEnabled: false,
    });
  }, [navigation, shouldPreventRemove]);

  const edgeSwipeHandlerRef = useRef<() => void>(() => {});
  edgeSwipeHandlerRef.current = () => {
    if (promptOpenRef.current) return;
    confirmExitWithAction(CommonActions.goBack());
  };

  const edgeSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX(14)
        .failOffsetY([-20, 20])
        .onEnd((e) => {
          if (e.translationX > 60 || e.velocityX > 500) {
            edgeSwipeHandlerRef.current();
          }
        }),
    [],
  );

  const handlePublish = async () => {
    await publish(surprisedMode, postVisibility);
    const body =
      postVisibility === 'public'
        ? 'Anyone can see it in Explore.'
        : postVisibility === 'followers'
          ? 'Only people who hooked you will see it in Hooking and on your profile.'
          : 'Only you can see it on your profile. It will not appear in Explore or Hooking.';
    Alert.alert('Published!', body, [
      {
        text: 'OK',
        onPress: () => {
          setAllowExit(true);
          setPendingExitAction(CommonActions.goBack());
        },
      },
    ]);
  };

  const handleDiscard = useCallback(() => {
    confirmExitWithAction(CommonActions.goBack());
  }, [confirmExitWithAction]);

  const handleCloseScreen = () => {
    Keyboard.dismiss();
    if (!shouldPreventRemove) {
      navigation.goBack();
      return;
    }
    confirmExitWithAction(CommonActions.goBack());
  };

  const dividerColor = isDark ? 'rgba(255,255,255,0.09)' : colors.borderLight;
  const softFill = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)';

  if (error) {
    return (
      <View
        style={[
          styles.errorRoot,
          { backgroundColor: colors.background, paddingTop: insets.top + Spacing.lg },
        ]}
      >
        <Ionicons name="alert-circle-outline" size={44} color={colors.error} />
        <Text style={[styles.errorTitle, { color: colors.text }]}>Something went wrong</Text>
        <Text style={[styles.errorBody, { color: colors.textSecondary }]}>{error}</Text>
        <TouchableOpacity
          style={[styles.errorCta, { backgroundColor: colors.primary }]}
          onPress={reset}
          activeOpacity={0.9}
        >
          <Text style={styles.errorCtaText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const indicatorWidth = Math.max(40, (windowWidth - Spacing.xl * 2) / COMPOSE_STEPS.length);
  const indicatorTranslateX = composeScrollX.interpolate({
    inputRange: [0, windowWidth * (COMPOSE_STEPS.length - 1)],
    outputRange: [0, indicatorWidth * (COMPOSE_STEPS.length - 1)],
    extrapolate: 'clamp',
  });

  const quotaText = usesNormalAiDailyQuota
    ? normalAiQuotaLoading
      ? 'Normal AI'
      : formatSmartfeedNormalAiQuotaLabel(normalAiQuota)
    : imageUri && IMAGE_QUOTA_TESTING
      ? 'Image · Unlimited'
      : `${isPremium ? 'Pro' : 'Free'} · ${limit}/day`;

  const selectedVisibilityObj =
    VISIBILITY_OPTIONS.find((o) => o.v === postVisibility) ?? VISIBILITY_OPTIONS[0];

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* ── Minimal Full-Screen Top Bar ── */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + Spacing.xs,
            borderBottomColor: dividerColor,
          },
        ]}
      >
        <View style={styles.topBarRow}>
          <TouchableOpacity
            onPress={handleCloseScreen}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={styles.topIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>

          {!questionId ? (
            <Text style={[styles.topQuotaText, { color: colors.textTertiary }]} numberOfLines={1}>
              {quotaText}
            </Text>
          ) : (
            <Text style={[styles.topTitleText, { color: colors.text }]}>
              {surprisedMode ? 'Surprised!' : 'Answers'}
            </Text>
          )}

          {questionId && allDone ? (
            <TouchableOpacity
              onPress={handleDiscard}
              disabled={publishing}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.topIconBtnRight}
              accessibilityRole="button"
              accessibilityLabel="Discard"
            >
              <Ionicons name="trash-outline" size={20} color={colors.error} />
            </TouchableOpacity>
          ) : (
            <View style={styles.topIconPlaceholder} />
          )}
        </View>

        {/* Minimal Underline Step Tabs */}
        {!questionId ? (
          <View style={styles.stepTabsWrap}>
            <View style={styles.stepTabsRow}>
              {COMPOSE_STEPS.map((step, idx) => {
                const active = composeStep === idx;
                return (
                  <TouchableOpacity
                    key={step.key}
                    style={styles.stepTabBtn}
                    onPress={() => goToComposeStep(idx)}
                    activeOpacity={0.75}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text
                      style={[
                        styles.stepTabLabel,
                        {
                          color: active ? colors.text : colors.textTertiary,
                          fontWeight: active ? '700' : '500',
                        },
                      ]}
                    >
                      {idx + 1}. {step.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={[styles.stepTrack, { backgroundColor: dividerColor }]}>
              <Animated.View
                style={[
                  styles.stepTrackIndicator,
                  {
                    width: indicatorWidth,
                    backgroundColor: colors.primary,
                    transform: [{ translateX: indicatorTranslateX }],
                  },
                ]}
              />
            </View>
          </View>
        ) : null}
      </View>

      {!questionId ? (
        <>
          {/* ── Full-Screen Cardless Swipe Pages ── */}
          <Animated.ScrollView
            ref={composePagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            decelerationRate="fast"
            scrollEventThrottle={16}
            onMomentumScrollEnd={handleComposeMomentumEnd}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { x: composeScrollX } } }],
              { useNativeDriver: false },
            )}
            style={styles.pager}
          >
            {/* ─────────── STEP 1: FULL-SCREEN WRITE CANVAS ─────────── */}
            <ScrollView
              style={{ width: windowWidth }}
              contentContainerStyle={styles.fullPageContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Inline Author Header */}
              <View style={styles.authorInlineRow}>
                {user?.avatar_url ? (
                  <Image
                    source={{ uri: user.avatar_url }}
                    style={styles.authorAvatar}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.authorAvatarFallback, { backgroundColor: colors.primary }]}>
                    <Text style={styles.authorAvatarInitial}>
                      {(user?.display_name ?? 'U')[0].toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                  {user?.display_name ?? 'You'}
                </Text>
                {isPremium ? <PremiumBlueMark size={16} /> : null}
              </View>

              {/* Borderless Open Canvas Input */}
              <TextInput
                ref={questionInputRef}
                style={[styles.openCanvasInput, { color: colors.text }]}
                value={question}
                onChangeText={setQuestion}
                placeholder={
                  preparedVideo
                    ? 'Ask or write a caption for your video…'
                    : imageUri
                      ? 'Ask or write a caption for your photo…'
                      : 'Ask anything…'
                }
                placeholderTextColor={colors.textTertiary}
                multiline
                maxLength={500}
                autoFocus={!imageUri && !preparedVideo}
                underlineColorAndroid="transparent"
              />

              {captionTooShort ? (
                <Text style={[styles.validationHint, { color: colors.error }]}>
                  Write at least 3 characters to continue.
                </Text>
              ) : null}

              {/* Open Media Preview */}
              {preparedVideo ? (
                <View style={styles.openMediaWrap}>
                  <CreateVideoPreview
                    video={preparedVideo}
                    videosUsedToday={videosUsedToday}
                    dailyVideoLimit={dailyVideoLimit}
                    quotaLoading={videoQuotaLoading}
                    weeklyQuota={usesNormalAiDailyQuota ? normalAiQuota : null}
                    weeklyQuotaLoading={normalAiQuotaLoading}
                    onRemove={clearVideo}
                  />
                </View>
              ) : null}

              {imageUri ? (
                <View style={styles.openImageWrap}>
                  <View
                    style={{ width: '100%' }}
                    onLayout={(e) => {
                      const w = e.nativeEvent.layout.width;
                      if (w > 0 && Math.abs(w - uploadPreviewBoxW) > 0.5) {
                        setUploadPreviewBoxW(w);
                      }
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => setUploadImageViewerVisible(true)}
                      activeOpacity={0.92}
                      accessibilityRole="button"
                      accessibilityLabel="View full size image"
                    >
                      <View
                        style={[
                          styles.openImageClip,
                          {
                            height: uploadPreviewBoxHeight,
                            backgroundColor: softFill,
                          },
                        ]}
                      >
                        <Image
                          source={{ uri: imageUri }}
                          style={styles.openImageInner}
                          contentFit="contain"
                          onLoad={(ev) => {
                            const { width, height } = ev.source;
                            if (width > 0 && height > 0) setUploadPreviewAspect(width / height);
                          }}
                        />
                      </View>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.openImageRemoveBtn}
                    onPress={() => setImageUri(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                  >
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Minimal Attachment Strip */}
              <View style={[styles.inlineAttachmentBar, { borderTopColor: dividerColor }]}>
                <View style={styles.attachActionsLeft}>
                  <TouchableOpacity
                    onPress={pickImage}
                    disabled={!!preparedVideo}
                    style={[
                      styles.minimalMediaBtn,
                      {
                        backgroundColor: imageUri ? colors.warning + '1E' : softFill,
                        opacity: preparedVideo ? 0.38 : 1,
                      },
                    ]}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Attach photo"
                  >
                    <Ionicons
                      name={imageUri ? 'image' : 'image-outline'}
                      size={18}
                      color={colors.warning}
                    />
                    <Text style={[styles.minimalMediaBtnText, { color: colors.text }]}>Photo</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={pickVideo}
                    disabled={!!imageUri}
                    style={[
                      styles.minimalMediaBtn,
                      {
                        backgroundColor: preparedVideo ? colors.primary + '1E' : softFill,
                        opacity: imageUri ? 0.38 : 1,
                      },
                    ]}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Attach video"
                  >
                    <Ionicons
                      name={preparedVideo ? 'videocam' : 'videocam-outline'}
                      size={18}
                      color={videoUploadEnabled ? colors.primary : colors.textTertiary}
                    />
                    <Text style={[styles.minimalMediaBtnText, { color: colors.text }]}>Video</Text>
                    {!videoUploadEnabled ? (
                      <Text style={[styles.proInlineText, { color: colors.primary }]}>PRO</Text>
                    ) : null}
                  </TouchableOpacity>
                </View>

                <Text style={[styles.charCountText, { color: colors.textTertiary }]}>
                  {question.length}/500
                </Text>
              </View>
            </ScrollView>

            {/* ─────────── STEP 2: FULL-SCREEN MODELS ─────────── */}
            <ScrollView
              style={{ width: windowWidth }}
              contentContainerStyle={styles.fullPageContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.pageHeadingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pageTitle, { color: colors.text }]}>Choose AI</Text>
                  <Text style={[styles.pageSubtitle, { color: colors.textSecondary }]}>
                    {selectedModels.size} of {AI_MODEL_ORDER.length} models active
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setWebSearchEnabled((v) => !v)}
                  disabled={submitting}
                  style={[
                    styles.webPill,
                    {
                      backgroundColor: webSearchEnabled ? colors.primary + '1C' : softFill,
                    },
                  ]}
                  activeOpacity={0.78}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: webSearchEnabled }}
                >
                  <Ionicons
                    name="globe-outline"
                    size={16}
                    color={webSearchEnabled ? colors.primary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.webPillText,
                      { color: webSearchEnabled ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    Web search
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ marginBottom: Spacing.md }}>
                <AiModelTierSelector
                  tier={modelTier}
                  onTierChange={setModelTier}
                  isPremium={isPremium}
                  isDark={isDark}
                  colors={colors}
                  onUpgradePress={() => setPremiumModalOpen(true)}
                  hideIcons
                />
              </View>

              {/* Clean Flat Full-Width Model Rows (No Cards) */}
              <View style={[styles.flatListWrap, { borderTopColor: dividerColor }]}>
                {AI_MODEL_ORDER.map((m) => {
                  const cfg = AI_MODELS[m];
                  const isSelected = selectedModels.has(m);
                  const accent = getModelAccent(m, colors);
                  const isLocked = isSelected && selectedModels.size === 1;

                  return (
                    <TouchableOpacity
                      key={m}
                      onPress={() => toggleModel(m)}
                      activeOpacity={0.75}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: isSelected, disabled: isLocked }}
                      accessibilityLabel={`${MODEL_BRAND[m]} ${cfg.displayName}`}
                      style={[styles.flatModelRow, { borderBottomColor: dividerColor }]}
                    >
                      <AiModelLogo model={m} size={36} isDark={isDark} />
                      <View style={styles.flatModelMeta}>
                        <Text
                          style={[
                            styles.flatModelBrand,
                            { color: isSelected ? colors.text : colors.textSecondary },
                          ]}
                        >
                          {MODEL_BRAND[m]}
                        </Text>
                        <Text style={[styles.flatModelTier, { color: colors.textTertiary }]}>
                          {getModelTierDisplayName(m, modelTier)}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.flatCheckCircle,
                          {
                            backgroundColor: isSelected ? accent : 'transparent',
                            borderColor: isSelected ? accent : colors.border,
                          },
                        ]}
                      >
                        {isSelected ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!videoUploadEnabled ? (
                <TouchableOpacity
                  style={styles.inlineProHint}
                  onPress={() => setPremiumModalOpen(true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="sparkles-outline" size={15} color={colors.primary} />
                  <Text style={[styles.inlineProHintText, { color: colors.textSecondary }]}>
                    Use Normal AI for free video posts, or upgrade to {APP_PREMIUM_NAME} for Latest AI video.
                  </Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>

            {/* ─────────── STEP 3: FULL-SCREEN OPTIONS ─────────── */}
            <ScrollView
              style={{ width: windowWidth }}
              contentContainerStyle={styles.fullPageContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.pageTitle, { color: colors.text }]}>Preferences</Text>
              <Text style={[styles.pageSubtitle, { color: colors.textSecondary, marginBottom: Spacing.lg }]}>
                Tune how AI answers and who can view your post
              </Text>

              {/* Open AI Focus Input */}
              <View style={[styles.flatSection, { borderBottomColor: dividerColor }]}>
                <View style={styles.flatSectionHeader}>
                  <Text style={[styles.flatSectionTitle, { color: colors.text }]}>
                    Focus instruction
                  </Text>
                  <Text style={[styles.charCountText, { color: colors.textTertiary }]}>
                    {aiInstruction.length}/300
                  </Text>
                </View>
                <View style={styles.openInstructionRow}>
                  <TextInput
                    style={[styles.openInstructionInput, { color: colors.text }]}
                    value={aiInstruction}
                    onChangeText={(t) => setAiInstruction(t.slice(0, 300))}
                    placeholder="Optional — e.g. Keep it concise in 3 bullet points…"
                    placeholderTextColor={colors.textTertiary}
                    multiline
                    maxLength={300}
                  />
                  {aiInstruction.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setAiInstruction('')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel="Clear instruction"
                    >
                      <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {/* Flat Surprised! Row */}
              <View style={[styles.flatToggleRow, { borderBottomColor: dividerColor }]}>
                <View style={{ flex: 1, paddingRight: Spacing.md }}>
                  <Text style={[styles.flatSectionTitle, { color: colors.text }]}>
                    Surprised! mode
                  </Text>
                  <Text style={[styles.flatSectionSub, { color: colors.textSecondary }]}>
                    Keep AI answers hidden until you publish
                  </Text>
                </View>
                <Switch
                  value={surprisedMode}
                  onValueChange={setSurprisedMode}
                  trackColor={{ false: colors.border, true: colors.primary + '99' }}
                  thumbColor={surprisedMode ? colors.white : colors.surface}
                  ios_backgroundColor={colors.border}
                />
              </View>

              {/* Flat Audience Selector */}
              <View style={styles.flatSectionNoBorder}>
                <Text style={[styles.flatSectionTitle, { color: colors.text, marginBottom: Spacing.sm }]}>
                  Visibility
                </Text>
                <View style={styles.visibilitySegmentRow}>
                  {VISIBILITY_OPTIONS.map((opt) => {
                    const active = postVisibility === opt.v;
                    return (
                      <TouchableOpacity
                        key={opt.v}
                        onPress={() => setPostVisibility(opt.v)}
                        style={[
                          styles.visibilitySegmentBtn,
                          {
                            backgroundColor: active ? colors.primary : softFill,
                          },
                        ]}
                        activeOpacity={0.82}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Ionicons
                          name={opt.icon}
                          size={15}
                          color={active ? '#FFFFFF' : colors.textSecondary}
                        />
                        <Text
                          style={[
                            styles.visibilitySegmentLabel,
                            { color: active ? '#FFFFFF' : colors.text },
                          ]}
                          numberOfLines={1}
                        >
                          {opt.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={[styles.flatSectionSub, { color: colors.textTertiary, marginTop: Spacing.xs + 2 }]}>
                  {selectedVisibilityObj.sub}
                </Text>
              </View>

              {requiresRewardedAdsForUpload(isPremium, hasMedia) ? (
                <Text style={[styles.rewardedAdsNote, { color: colors.textSecondary }]}>
                  {rewardedAdsGateCopy(selectedModelList.length)}
                </Text>
              ) : null}
            </ScrollView>
          </Animated.ScrollView>

          {/* ── Minimal Full-Screen Bottom Bar ── */}
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: colors.background,
                borderTopColor: dividerColor,
                paddingBottom: Math.max(insets.bottom, Spacing.md),
              },
            ]}
          >
            {composeStep > 0 ? (
              <TouchableOpacity
                style={[styles.circleBackBtn, { backgroundColor: softFill }]}
                onPress={() => goToComposeStep(composeStep - 1)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel="Previous step"
              >
                <Ionicons name="arrow-back" size={20} color={colors.text} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.primaryActionBtn,
                {
                  backgroundColor: colors.primary,
                  opacity:
                    composeStep < COMPOSE_STEPS.length - 1
                      ? hasCaption
                        ? 1
                        : 0.55
                      : canSubmit || !hasCaption
                        ? 1
                        : 0.45,
                },
              ]}
              onPress={handleNextOrSubmit}
              disabled={
                composeStep === COMPOSE_STEPS.length - 1 &&
                hasCaption &&
                (!canSubmit || submitting || uploadingImage)
              }
              activeOpacity={0.88}
              accessibilityRole="button"
            >
              {composeStep < COMPOSE_STEPS.length - 1 ? (
                <>
                  <Text style={styles.primaryActionBtnText}>Continue</Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </>
              ) : uploadingImage ? (
                <>
                  <ActivityIndicator color="#FFFFFF" size="small" />
                  <Text style={styles.primaryActionBtnText}>
                    {preparedVideo ? 'Uploading video…' : 'Uploading photo…'}
                  </Text>
                </>
              ) : submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : !hasCaption ? (
                <Text style={styles.primaryActionBtnText}>Write your question first</Text>
              ) : (
                <>
                  <Ionicons name="sparkles" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryActionBtnText}>
                    {selectedModels.size === AI_MODEL_ORDER.length
                      ? 'Ask all 4 models'
                      : `Ask ${selectedModels.size} model${selectedModels.size > 1 ? 's' : ''}`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </>
      ) : (
        /* ─────────── PHASE 2: FULL-SCREEN CARDLESS AI ANSWERS ─────────── */
        <>
          {surprisedMode ? (
            <View style={styles.surpriseFullCenter}>
              {!allDone ? (
                <>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={[styles.surpriseFullTitle, { color: colors.text }]}>
                    Preparing your surprise…
                  </Text>
                  <Text style={[styles.surpriseFullSub, { color: colors.textSecondary }]}>
                    Answers stay hidden until you publish.
                  </Text>
                </>
              ) : (
                <>
                  <Ionicons name="sparkles" size={38} color={colors.primary} />
                  <Text style={[styles.surpriseFullTitle, { color: colors.text }]}>
                    Answers are ready
                  </Text>
                  <Text style={[styles.surpriseFullSub, { color: colors.textSecondary }]}>
                    Publish below to reveal all AI responses on your feed.
                  </Text>
                </>
              )}
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              {/* Minimal Open Question Header */}
              <View style={[styles.openRecapHeader, { borderBottomColor: dividerColor }]}>
                {submittedMedia ? (
                  <CreateQuestionMediaRecap
                    media={submittedMedia}
                    caption={question.trim()}
                    authorName={user?.display_name ?? 'You'}
                    authorAvatarUrl={user?.avatar_url}
                    isPremium={isPremium}
                  />
                ) : (
                  <Text
                    style={[styles.openRecapText, { color: colors.text }]}
                    numberOfLines={2}
                  >
                    {question.trim()}
                  </Text>
                )}
              </View>

              {/* Minimal Underline Model Tabs */}
              <View style={[styles.answerModelTabsBar, { borderBottomColor: dividerColor }]}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.answerModelTabsContent}
                >
                  {selectedModelList.map((m, idx) => {
                    const active = activeAnswerIndex === idx;
                    const isLoading = loadingModels.includes(m);
                    const accent = getModelAccent(m, colors);
                    return (
                      <TouchableOpacity
                        key={m}
                        onPress={() => goToAnswerSlide(idx)}
                        style={[
                          styles.answerUnderlineTab,
                          { borderBottomColor: active ? accent : 'transparent' },
                        ]}
                        activeOpacity={0.75}
                      >
                        <AiModelLogo model={m} size={18} isDark={isDark} />
                        <Text
                          style={[
                            styles.answerUnderlineTabText,
                            {
                              color: active ? colors.text : colors.textTertiary,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                        >
                          {MODEL_BRAND[m]}
                        </Text>
                        {isLoading ? (
                          <ActivityIndicator
                            size="small"
                            color={accent}
                            style={{ transform: [{ scale: 0.68 }] }}
                          />
                        ) : answers[m] ? (
                          <Ionicons name="checkmark" size={13} color={accent} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Full-Screen Cardless Swipeable AI Answers */}
              <ScrollView
                ref={answersPagerRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                onMomentumScrollEnd={handleAnswersMomentumEnd}
                style={{ flex: 1 }}
              >
                {selectedModelList.map((modelName) => {
                  const ans = answers[modelName];
                  const isLoading = loadingModels.includes(modelName);
                  const display = resolveAiAnswerDisplay(ans?.answer_text ?? '');
                  const body = display.content
                    ? prepareAiResponseText(ans?.answer_text ?? '')
                    : '';

                  return (
                    <ScrollView
                      key={modelName}
                      style={{ width: windowWidth }}
                      contentContainerStyle={styles.openAnswerPage}
                      showsVerticalScrollIndicator={false}
                    >
                      {isLoading ? (
                        <View style={{ paddingTop: Spacing.sm }}>
                          <AnswerCardSkeleton />
                        </View>
                      ) : ans ? (
                        display.isServiceError ? (
                          <Text style={{ fontSize: FontSize.md, color: colors.error }}>
                            {display.serviceErrorMessage}
                          </Text>
                        ) : (
                          <ExpandableAiResponseText
                            text={body}
                            resetKey={ans.id}
                            defaultExpanded
                          />
                        )
                      ) : null}
                    </ScrollView>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Minimal Full-Screen Publish Footer */}
          {allDone ? (
            <View
              style={[
                styles.publishFooter,
                {
                  backgroundColor: colors.background,
                  borderTopColor: dividerColor,
                  paddingBottom: Math.max(insets.bottom, Spacing.md),
                },
              ]}
            >
              <View style={styles.visibilitySegmentRow}>
                {VISIBILITY_OPTIONS.map((opt) => {
                  const active = postVisibility === opt.v;
                  return (
                    <TouchableOpacity
                      key={opt.v}
                      onPress={() => setPostVisibility(opt.v)}
                      style={[
                        styles.visibilityMiniPill,
                        {
                          backgroundColor: active ? colors.primary + '1E' : softFill,
                        },
                      ]}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={opt.icon}
                        size={13}
                        color={active ? colors.primary : colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.visibilityMiniLabel,
                          { color: active ? colors.primary : colors.textSecondary },
                        ]}
                      >
                        {opt.title}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[
                  styles.primaryActionBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: publishing ? 0.6 : 1,
                    flex: 0,
                  },
                ]}
                onPress={handlePublish}
                disabled={publishing}
                activeOpacity={0.9}
              >
                {publishing ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryActionBtnText}>Publish</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </>
      )}

      {shouldPreventRemove ? (
        <GestureDetector gesture={edgeSwipeGesture}>
          <View style={styles.leftEdgeSwipeZone} collapsable={false} />
        </GestureDetector>
      ) : null}

      <ImageView
        visible={uploadImageViewerVisible && imageUri != null}
        images={imageUri ? [{ uri: imageUri }] : []}
        imageIndex={0}
        presentationStyle="fullScreen"
        onRequestClose={() => setUploadImageViewerVisible(false)}
        HeaderComponent={UploadImageViewerHeader}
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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  leftEdgeSwipeZone: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 22,
    zIndex: 50,
  },
  topBar: {
    paddingHorizontal: Spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBarRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: {
    width: 36,
    height: 36,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  topIconBtnRight: {
    width: 36,
    height: 36,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  topIconPlaceholder: {
    width: 36,
    height: 36,
  },
  topQuotaText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    maxWidth: '65%',
  },
  topTitleText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  stepTabsWrap: {
    marginTop: 2,
  },
  stepTabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  stepTabLabel: {
    fontSize: FontSize.sm,
  },
  stepTrack: {
    height: 2,
    width: '100%',
    position: 'relative',
  },
  stepTrackIndicator: {
    height: 2,
    borderRadius: 1,
  },
  pager: {
    flex: 1,
  },
  fullPageContent: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xxxl,
  },
  authorInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  authorAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  authorAvatarFallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorAvatarInitial: {
    color: '#FFFFFF',
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  authorName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    flexShrink: 1,
  },
  openCanvasInput: {
    minHeight: 200,
    fontSize: 21,
    fontWeight: '400',
    textAlignVertical: 'top',
    paddingVertical: 6,
    paddingHorizontal: 0,
    ...(Platform.OS === 'android'
      ? { lineHeight: 34, includeFontPadding: true }
      : {}),
  },
  validationHint: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    marginTop: Spacing.xs,
  },
  openMediaWrap: {
    marginTop: Spacing.md,
  },
  openImageWrap: {
    marginTop: Spacing.md,
    position: 'relative',
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  openImageClip: {
    width: '100%',
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  openImageInner: {
    width: '100%',
    height: '100%',
  },
  openImageRemoveBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineAttachmentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.md,
    marginTop: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  attachActionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  minimalMediaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: BorderRadius.full,
  },
  minimalMediaBtnText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  proInlineText: {
    fontSize: 10,
    fontWeight: '800',
  },
  charCountText: {
    fontSize: FontSize.xs,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  pageHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.lg,
    gap: Spacing.md,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  pageSubtitle: {
    fontSize: FontSize.sm,
    fontWeight: '400',
    marginTop: 3,
  },
  webPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: BorderRadius.full,
  },
  webPillText: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  flatListWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Spacing.xs,
  },
  flatModelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.md,
  },
  flatModelMeta: {
    flex: 1,
    minWidth: 0,
  },
  flatModelBrand: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  flatModelTier: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  flatCheckCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineProHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.lg,
  },
  inlineProHintText: {
    flex: 1,
    fontSize: FontSize.xs,
    lineHeight: 18,
  },
  flatSection: {
    paddingVertical: Spacing.md + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  flatSectionNoBorder: {
    paddingVertical: Spacing.md + 2,
  },
  flatSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  flatSectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  flatSectionSub: {
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
    marginTop: 2,
  },
  openInstructionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
  },
  openInstructionInput: {
    flex: 1,
    minHeight: 68,
    fontSize: FontSize.md,
    textAlignVertical: 'top',
    paddingVertical: 4,
    paddingHorizontal: 0,
  },
  flatToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.md + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  visibilitySegmentRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  visibilitySegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: BorderRadius.full,
  },
  visibilitySegmentLabel: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  rewardedAdsNote: {
    fontSize: FontSize.xs,
    lineHeight: 18,
    marginTop: Spacing.md,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.sm + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  circleBackBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: Spacing.xl,
  },
  primaryActionBtnText: {
    color: '#FFFFFF',
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  surpriseFullCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxl,
    gap: Spacing.sm,
  },
  surpriseFullTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  surpriseFullSub: {
    fontSize: FontSize.sm + 1,
    lineHeight: 21,
    textAlign: 'center',
  },
  openRecapHeader: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  openRecapText: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    lineHeight: 26,
  },
  answerModelTabsBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  answerModelTabsContent: {
    paddingHorizontal: Spacing.xl,
    gap: Spacing.lg,
  },
  answerUnderlineTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
  },
  answerUnderlineTabText: {
    fontSize: FontSize.sm,
  },
  openAnswerPage: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxxl,
  },
  publishFooter: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.sm + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm + 2,
  },
  visibilityMiniPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderRadius: BorderRadius.full,
  },
  visibilityMiniLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  errorRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxl,
    gap: Spacing.sm,
  },
  errorTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorBody: {
    fontSize: FontSize.md,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: Spacing.md,
  },
  errorCta: {
    height: 46,
    paddingHorizontal: Spacing.xxl,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCtaText: {
    color: '#FFFFFF',
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
