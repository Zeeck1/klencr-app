import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  useWindowDimensions,
  Switch,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import ImageView from 'react-native-image-viewing';
import { AnswerCard } from '../components/AnswerCard';
import { makeImageViewerHeader } from '../components/ImageViewerSafeHeader';
import { useQuestion } from '../hooks/useQuestion';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { RootStackParamList } from '../navigation/types';
import type { PostVisibility } from '../types/database';
import type { AiModelName } from '../types/models';
import { AI_MODELS, AI_MODEL_ORDER, MODEL_BRAND, getEffectiveDailyAiQuestionLimit, getEffectiveDailyVideoPostLimit, getModelAccent, getModelAccentBg } from '../types/models';
import { VIDEO_MAX_DURATION_LABEL } from '../constants/video';
import { pickAndPrepareVideo, type PreparedVideo } from '../lib/videoUpload';
import { CreateVideoPreview } from '../components/CreateVideoPreview';
import { CreateQuestionMediaRecap } from '../components/CreateQuestionMediaRecap';
import { getDailyVideoPostCount, getSmartfeedNormalAiQuota } from '../lib/api';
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

/** When true, UI hints that image asks skip daily quota (must match edge function testing flag). */
const IMAGE_QUOTA_TESTING = true;

/** Max height for upload preview; width follows card. Image uses contain so nothing is cropped. */
const UPLOAD_PREVIEW_MAX_HEIGHT = 440;

export function CreateQuestionScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'CreateQuestion'>>();
  const { user } = useAuth();
  const isPremium = user?.is_premium ?? false;
  const dailyAiLimit = getEffectiveDailyAiQuestionLimit(user);
  const dailyVideoLimit = getEffectiveDailyVideoPostLimit(user);
  const { loading: subscribeLoading, subscribe } = useSubscription(isPremium);
  const {
    refresh: refreshPremiumAiUsage,
    isExhausted: premiumAiExhausted,
  } = usePremiumAiUsage(isPremium);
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
  /** AI models the user wants to ask. Defaults to all four, must keep at least one selected. */
  const [selectedModels, setSelectedModels] = useState<Set<AiModelName>>(
    () => new Set<AiModelName>(['claude', 'chatgpt', 'gemini', 'grok']),
  );
  /** Optional instruction that focuses how the AI should answer (system prompt). */
  const [aiInstruction, setAiInstruction] = useState('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [postVisibility, setPostVisibility] = useState<PostVisibility>('public');
  const prevQuestionIdRef = useRef<string | null>(null);
  const { questionId, answers, loadingModels, error, submitting, publishing, uploadingImage, submittedMedia, submit, publish, discard, reset } = useQuestion();
  const {
    visible: rewardedAdsVisible,
    required: rewardedAdsRequired,
    requestRewardedAds,
    handleComplete: handleRewardedAdsComplete,
    handleCancel: handleRewardedAdsCancel,
  } = useRewardedAdsGate();

  const limit = dailyAiLimit;
  const normalAiRemaining = normalAiQuota.remaining;
  const usesNormalAiDailyQuota = modelTier === 'normal';
  const videoUploadEnabled = isPremium || usesNormalAiDailyQuota;
  const hasAnswers = Object.keys(answers).length > 0;
  const selectedModelList = useMemo<AiModelName[]>(
    () => AI_MODEL_ORDER.filter((m) => selectedModels.has(m)),
    [selectedModels],
  );
  const modelGridRows = useMemo(
    () => [AI_MODEL_ORDER.slice(0, 2), AI_MODEL_ORDER.slice(2, 4)] as const,
    [],
  );
  const allDone = loadingModels.length === 0 && hasAnswers;
  const charProgress = Math.min(1, question.length / 500);
  const videosRemaining = Math.max(0, dailyVideoLimit - videosUsedToday);

  const hasMedia = imageUri != null || preparedVideo != null;
  const hasCaption = question.trim().length >= 3;
  const captionTooShort = hasMedia && !hasCaption;

  const canSubmit =
    hasCaption &&
    !submitting &&
    !uploadingImage &&
    selectedModels.size > 0 &&
    !(usesNormalAiDailyQuota && normalAiRemaining <= 0) &&
    !(preparedVideo && isPremium && modelTier === 'latest' && videosRemaining <= 0) &&
    !(isPremium && premiumAiExhausted);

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
    if (!isPremium) {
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
        if (next.size === 1) return prev; // must keep at least one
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
    }
    prevQuestionIdRef.current = questionId;
  }, [questionId]);

  const uploadPreviewBoxHeight =
    uploadPreviewBoxW > 0
      ? Math.min(uploadPreviewBoxW / (uploadPreviewAspect ?? 4 / 3), UPLOAD_PREVIEW_MAX_HEIGHT)
      : Math.min(280 / (uploadPreviewAspect ?? 4 / 3), UPLOAD_PREVIEW_MAX_HEIGHT);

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
    } else if (videosRemaining <= 0) {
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
    if (!canSubmit) return;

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

  const handlePublish = async () => {
    await publish(surprisedMode, postVisibility);
    const body =
      postVisibility === 'public'
        ? 'Anyone can see it in Explore.'
        : postVisibility === 'followers'
          ? 'Only people who hooked you will see it in Hooking and on your profile.'
          : 'Only you can see it on your profile. It will not appear in Explore or Hooking.';
    Alert.alert('Published!', body, [{ text: 'OK', onPress: () => navigation.goBack() }]);
  };

  const handleDiscard = () => {
    Alert.alert('Discard question?', 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          await discard();
          navigation.goBack();
        },
      },
    ]);
  };

  if (error) {
    return (
      <View style={[styles.errorRoot, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View
          style={[
            styles.errorCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderLight,
              shadowColor: colors.black,
            },
          ]}
        >
          <Text style={[styles.errorTitle, { color: colors.text }]}>Something went wrong</Text>
          <Text style={[styles.errorBody, { color: colors.textSecondary }]}>{error}</Text>
          <TouchableOpacity
            style={[styles.errorCta, { backgroundColor: colors.primary }]}
            onPress={reset}
            activeOpacity={0.9}
          >
            <Text style={[styles.errorCtaText, { color: colors.white }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + Spacing.xxxl + 24, paddingTop: Spacing.md },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.screenPad}>
          <View style={styles.heroWrap}>
            <View
              pointerEvents="none"
              style={[
                styles.heroOrb,
                {
                  width: windowWidth * 0.85,
                  height: windowWidth * 0.85,
                  borderRadius: windowWidth * 0.425,
                  backgroundColor: colors.primary,
                  opacity: isDark ? 0.12 : 0.14,
                  top: -windowWidth * 0.35,
                  right: -windowWidth * 0.2,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.heroOrb,
                {
                  width: windowWidth * 0.55,
                  height: windowWidth * 0.55,
                  borderRadius: windowWidth * 0.275,
                  backgroundColor: colors.secondary,
                  opacity: isDark ? 0.1 : 0.12,
                  top: 8,
                  left: -windowWidth * 0.18,
                },
              ]}
            />
          </View>
        </View>

        {!questionId ? (
          <>
            <View
              style={[
                styles.composeCurvedCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.borderLight,
                  shadowColor: colors.black,
                },
              ]}
            >
              <View style={styles.composeCurvedInner}>
                <View style={styles.profileRowInCard}>
                  {user?.avatar_url ? (
                    <Image source={{ uri: user.avatar_url }} style={styles.profileAvatarImage} contentFit="cover" cachePolicy="memory-disk" />
                  ) : (
                    <View style={[styles.profileAvatarFallback, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.profileAvatarLetter, { color: colors.white }]}>
                        {(user?.display_name ?? 'U')[0].toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={styles.profileMeta}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
                      <Text style={[styles.profileName, { color: colors.text, flexShrink: 1 }]} numberOfLines={1}>
                        {user?.display_name ?? 'You'}
                      </Text>
                      {isPremium ? <PremiumBlueMark size={18} style={{ flexShrink: 0 }} /> : null}
                    </View>
                    {user?.email ? (
                      <Text style={[styles.profileUsername, { color: colors.textTertiary }]} numberOfLines={1}>
                        @{user.email.split('@')[0]}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={[styles.tierPillInCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.borderLight }]}>
                  <Text style={[styles.tierPillText, { color: colors.textSecondary }]}>
                    {usesNormalAiDailyQuota
                      ? normalAiQuotaLoading
                        ? 'Normal AI · loading quota…'
                        : formatSmartfeedNormalAiQuotaLabel(normalAiQuota)
                      : imageUri && IMAGE_QUOTA_TESTING
                        ? `${isPremium ? 'Premium' : 'Free'} · Image asks: no daily limit (testing)`
                        : `${isPremium ? 'Premium' : 'Free'} · ${limit} question${limit > 1 ? 's' : ''}/day`}
                  </Text>
                </View>

                <View style={[styles.composeCurveDivider, { backgroundColor: colors.borderLight }]} />

                <View style={styles.whiteboardInCard}>
                  {preparedVideo ? (
                    <CreateVideoPreview
                      video={preparedVideo}
                      videosUsedToday={videosUsedToday}
                      dailyVideoLimit={dailyVideoLimit}
                      quotaLoading={videoQuotaLoading}
                      weeklyQuota={usesNormalAiDailyQuota ? normalAiQuota : null}
                      weeklyQuotaLoading={normalAiQuotaLoading}
                      onRemove={clearVideo}
                    />
                  ) : null}

                  {imageUri ? (
                    <View style={styles.imagePreviewWrap}>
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
                              styles.imagePreviewClip,
                              {
                                height: uploadPreviewBoxHeight,
                                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                              },
                            ]}
                          >
                            <Image
                              source={{ uri: imageUri }}
                              style={styles.imagePreviewInner}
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
                        style={[styles.imageRemoveBtn, { backgroundColor: colors.error }]}
                        onPress={() => setImageUri(null)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Remove photo"
                      >
                        <Text style={{ color: colors.white, fontSize: 13, fontWeight: '700', lineHeight: 15 }}>×</Text>
                      </TouchableOpacity>
                      <View style={[styles.imagePremiumBadge, { backgroundColor: colors.warning }]}>
                        <Text style={[styles.imagePremiumBadgeText, { color: colors.white }]}>AI Vision</Text>
                      </View>
                    </View>
                  ) : null}

                  {hasMedia ? (
                    <Text style={[styles.captionFieldLabel, { color: colors.textSecondary }]}>
                      Caption <Text style={{ color: colors.error }}>*</Text>
                    </Text>
                  ) : null}

                  <TextInput
                    style={[styles.whiteboardInput, { color: colors.text, maxWidth: '100%' }]}
                    value={question}
                    onChangeText={setQuestion}
                    placeholder={
                      preparedVideo
                        ? 'Write a caption for your video… (required)'
                        : imageUri
                          ? 'Write a caption for this photo… (required)'
                          : 'Write your question… (min. 3 characters)'
                    }
                    placeholderTextColor={colors.textTertiary}
                    multiline
                    maxLength={500}
                    autoFocus={!imageUri && !preparedVideo}
                    underlineColorAndroid="transparent"
                    scrollEnabled
                  />
                  {captionTooShort ? (
                    <Text style={[styles.captionRequiredHint, { color: colors.error }]}>
                      Photo and video posts need a caption of at least 3 characters.
                    </Text>
                  ) : null}
                  <View style={[styles.charTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
                    <View
                      style={[
                        styles.charFill,
                        {
                          width: `${charProgress * 100}%`,
                          backgroundColor: charProgress > 0.92 ? colors.warning : colors.primary,
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.whiteboardFooter}>
                    <Text style={[styles.charCount, { color: colors.textTertiary }]}>{question.length} / 500</Text>
                    <View style={styles.attachRow}>
                      <TouchableOpacity
                        onPress={pickImage}
                        disabled={!!preparedVideo}
                        style={[
                          styles.attachChip,
                          {
                            backgroundColor: colors.warning + '18',
                            borderColor: colors.warning + '60',
                            opacity: preparedVideo ? 0.4 : 1,
                          },
                        ]}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Add photo"
                      >
                        <Ionicons
                          name={imageUri ? 'image' : 'image-outline'}
                          size={20}
                          color={colors.warning}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={pickVideo}
                        disabled={!!imageUri}
                        style={[
                          styles.attachChip,
                          styles.attachChipVideo,
                          {
                            backgroundColor: videoUploadEnabled ? colors.primary + '18' : colors.surfaceElevated,
                            borderColor: videoUploadEnabled ? colors.primary + '70' : colors.border,
                            opacity: imageUri ? 0.4 : 1,
                          },
                        ]}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={
                          videoUploadEnabled ? 'Add video' : `Video — ${APP_PREMIUM_NAME} required`
                        }
                      >
                        <Ionicons
                          name={preparedVideo ? 'videocam' : 'videocam-outline'}
                          size={20}
                          color={videoUploadEnabled ? colors.primary : colors.textTertiary}
                        />
                        {!videoUploadEnabled ? (
                          <View style={[styles.premiumLockBadge, { backgroundColor: colors.primary }]}>
                            <Text style={[styles.premiumLockText, { color: colors.white }]}>Pro</Text>
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    </View>

                  </View>

                  {!videoUploadEnabled ? (
                    <TouchableOpacity
                      style={[
                        styles.videoUpsellBanner,
                        { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' },
                      ]}
                      onPress={() => setPremiumModalOpen(true)}
                      activeOpacity={0.85}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.videoUpsellTitle, { color: colors.text }]}>
                          Video with Latest AI — {APP_PREMIUM_NAME} only
                        </Text>
                        <Text style={[styles.videoUpsellSub, { color: colors.textSecondary }]}>
                          Use Normal AI for video on the free daily plan, or upgrade for Latest AI video posts.
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ) : !preparedVideo ? (
                    <View
                      style={[
                        styles.videoProHint,
                        { backgroundColor: colors.primary + '10', borderColor: colors.primary + '30' },
                      ]}
                    >
                      <Text style={[styles.videoProHintText, { color: colors.textSecondary }]}>
                        {usesNormalAiDailyQuota
                          ? `Tap Video to attach a clip (${normalAiRemaining} of ${normalAiQuota.limit} Normal AI posts left today).`
                          : `Tap Video to attach a clip (${videosRemaining} of ${dailyVideoLimit} left today).`}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>

            <View style={styles.screenPad}>
              <View
                style={[
                  styles.surprisedRow,
                  {
                    backgroundColor: colors.surfaceElevated,
                    borderColor: colors.borderLight,
                  },
                ]}
              >
                <View style={styles.surprisedRowText}>
                  <View style={styles.surprisedTitleRow}>
                    <Text style={[styles.surprisedTitle, { color: colors.text }]}>Surprised!</Text>
                  </View>
                  <Text style={[styles.surprisedHint, { color: colors.textSecondary }]}>
                    Hide AI answers until you publish — then see them on your post.
                  </Text>
                </View>
                <Switch
                  value={surprisedMode}
                  onValueChange={setSurprisedMode}
                  trackColor={{ false: colors.border, true: colors.primary + '99' }}
                  thumbColor={surprisedMode ? colors.white : colors.surface}
                  ios_backgroundColor={colors.border}
                  accessibilityLabel="Surprised mode: hide answers until publish"
                />
              </View>

              {/* AI model selector — 2×2 grid; tap to toggle; at least one must stay selected. */}
              <View
                style={[
                  styles.modelGridCard,
                  {
                    backgroundColor: colors.surfaceElevated,
                    borderColor: colors.borderLight,
                    shadowColor: colors.black,
                  },
                ]}
              >
                <View style={styles.modelGridHeader}>
                  <View style={styles.modelGridHeaderText}>
                    <Text style={[styles.modelsSectionLabel, { color: colors.text, marginBottom: 2, marginLeft: 0 }]}>
                      Ask which models
                    </Text>
                    <Text style={[styles.modelGridSubtitle, { color: colors.textSecondary }]}>
                      {selectedModels.size} of {AI_MODEL_ORDER.length} selected
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setWebSearchEnabled((v) => !v)}
                    disabled={submitting}
                    style={[
                      styles.webSearchToggle,
                      {
                        backgroundColor: webSearchEnabled ? colors.primary + '18' : colors.surface,
                        borderColor: webSearchEnabled ? colors.primary + '55' : colors.borderLight,
                      },
                    ]}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: webSearchEnabled }}
                    accessibilityLabel="Web search"
                    accessibilityHint="Search the web before the AI answers"
                  >
                    <Text
                      style={[
                        styles.webSearchToggleText,
                        { color: webSearchEnabled ? colors.primary : colors.textSecondary },
                      ]}
                    >
                      Web
                    </Text>
                  </TouchableOpacity>
                </View>

                <AiModelTierSelector
                  tier={modelTier}
                  onTierChange={setModelTier}
                  isPremium={isPremium}
                  isDark={isDark}
                  colors={colors}
                  onUpgradePress={() => setPremiumModalOpen(true)}
                  hideIcons
                />

                <View style={styles.modelGrid}>
                  {modelGridRows.map((row, rowIndex) => (
                    <View key={rowIndex} style={styles.modelGridRow}>
                      {row.map((m) => {
                        const cfg = AI_MODELS[m];
                        const isSelected = selectedModels.has(m);
                        const accent = getModelAccent(m, colors);
                        const accentBg = getModelAccentBg(m, colors);
                        const isLocked = isSelected && selectedModels.size === 1;

                        return (
                          <TouchableOpacity
                            key={m}
                            onPress={() => toggleModel(m)}
                            activeOpacity={0.82}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isSelected, disabled: isLocked }}
                            accessibilityLabel={`${MODEL_BRAND[m]} ${cfg.displayName} ${isSelected ? 'selected' : 'not selected'}`}
                            style={[
                              styles.modelGridTile,
                              {
                                backgroundColor: isSelected ? accentBg : colors.surface,
                                borderColor: isSelected ? accent : colors.borderLight,
                                borderWidth: isSelected ? 2 : StyleSheet.hairlineWidth,
                                opacity: isSelected ? 1 : 0.85,
                              },
                            ]}
                          >
                            <Text style={[styles.modelGridBrand, { color: isSelected ? accent : colors.text }]} numberOfLines={1}>
                              {MODEL_BRAND[m]}
                            </Text>
                            <Text style={[styles.modelGridName, { color: colors.textSecondary }]} numberOfLines={2}>
                              {getModelTierDisplayName(m, modelTier)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </View>
              {selectedModels.size === 0 ? (
                <Text style={[styles.selectorHint, { color: colors.error }]}>Select at least one model.</Text>
              ) : null}

              {/* Custom AI instruction (system prompt) */}
              <Text style={[styles.modelsSectionLabel, { color: colors.textTertiary, marginTop: Spacing.lg }]}>
                Tell AI how to answer (optional)
              </Text>
              <View
                style={[
                  styles.instructionWrap,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.borderLight,
                  },
                ]}
              >
                <TextInput
                  style={[styles.instructionInput, { color: colors.text }]}
                  value={aiInstruction}
                  onChangeText={(t) => setAiInstruction(t.slice(0, 300))}
                  placeholder="e.g. Answer like a senior engineer, focus on trade-offs, keep it under 5 bullet points…"
                  placeholderTextColor={colors.textTertiary}
                  multiline
                  maxLength={300}
                  returnKeyType="done"
                />
                {aiInstruction.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setAiInstruction('')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Clear instruction"
                  >
                    <Text style={{ color: colors.textTertiary, fontSize: 16, fontWeight: '600', paddingHorizontal: 4 }}>×</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={[styles.instructionHint, { color: colors.textTertiary }]}>
                If filled, the selected AIs will focus their answer on what you describe here. {aiInstruction.length}/300
              </Text>

              {!requiresRewardedAdsForUpload(isPremium, hasMedia) ? null : (
                <Text style={[styles.rewardedAdsHint, { color: colors.textSecondary }]}>
                  {rewardedAdsGateCopy(selectedModelList.length)}
                </Text>
              )}

              <TouchableOpacity
                style={[
                  styles.primaryCta,
                  {
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    opacity: canSubmit ? 1 : 0.45,
                    marginTop: Spacing.lg,
                  },
                ]}
                onPress={handleSubmit}
                disabled={!canSubmit}
                activeOpacity={0.92}
              >
                {uploadingImage ? (
                  <>
                    <ActivityIndicator color={colors.white} style={{ marginRight: Spacing.sm }} />
                    <Text style={[styles.primaryCtaText, { color: colors.white }]}>
                      {preparedVideo ? 'Uploading video…' : 'Uploading image…'}
                    </Text>
                  </>
                ) : submitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={[styles.primaryCtaText, { color: colors.white }]}>
                    {selectedModels.size === AI_MODEL_ORDER.length
                      ? 'Ask all 4 models'
                      : `Ask ${selectedModels.size} model${selectedModels.size > 1 ? 's' : ''}`}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <View style={[styles.screenPad, { paddingTop: Spacing.md }]}>
              {submittedMedia ? (
                <CreateQuestionMediaRecap
                  media={submittedMedia}
                  caption={question.trim()}
                  authorName={user?.display_name ?? 'You'}
                  authorAvatarUrl={user?.avatar_url}
                  isPremium={isPremium}
                />
              ) : question.trim() ? (
                <View
                  style={[
                    styles.textOnlyRecapCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.borderLight,
                      shadowColor: colors.black,
                    },
                  ]}
                >
                  <View style={[styles.textOnlyRecapAccent, { backgroundColor: colors.primary }]} />
                  <View style={styles.textOnlyRecapInner}>
                    <View style={styles.textOnlyRecapHeader}>
                      <Text style={[styles.textOnlyRecapTitle, { color: colors.text }]}>Your question</Text>
                    </View>
                    <Text style={[styles.recapBody, { color: colors.text }]}>{question.trim()}</Text>
                  </View>
                </View>
              ) : null}

              <View style={styles.responsesHeader}>
                <Text style={[styles.responsesTitle, { color: colors.text }]}>
                  {surprisedMode ? 'Surprised!' : 'AI answers'}
                </Text>
                <Text style={[styles.responsesSub, { color: colors.textSecondary }]}>
                  {surprisedMode
                    ? allDone
                      ? 'Answers are ready — publish to reveal them on your feed.'
                      : 'Hang tight… answers stay hidden until you publish.'
                    : allDone
                      ? 'Tap a card to expand'
                      : 'Streaming in from each model…'}
                </Text>
              </View>

              {surprisedMode ? (
                <View
                  style={[
                    styles.surprisedPlaceholder,
                    { backgroundColor: colors.surface, borderColor: colors.borderLight },
                  ]}
                >
                  {!allDone ? (
                    <>
                      <ActivityIndicator size="large" color={colors.primary} style={{ marginBottom: Spacing.md }} />
                      <Text style={[styles.surprisedPlaceholderTitle, { color: colors.text }]}>Getting your answers</Text>
                      <Text style={[styles.surprisedPlaceholderBody, { color: colors.textSecondary }]}>
                        You won’t see them here — publish to your feed to open the surprise.
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={[styles.surprisedPlaceholderTitle, { color: colors.text }]}>All set</Text>
                      <Text style={[styles.surprisedPlaceholderBody, { color: colors.textSecondary }]}>
                        Tap Publish to feed — your four AI answers will show on the post.
                      </Text>
                    </>
                  )}
                </View>
              ) : (
                selectedModelList.map((modelName) => (
                  <AnswerCard
                    key={modelName}
                    answer={answers[modelName]}
                    loading={loadingModels.includes(modelName)}
                    modelName={modelName}
                    collapsed
                  />
                ))
              )}

              {allDone ? (
                <View style={styles.resultsActions}>
                  <Text style={[styles.audienceSectionTitle, { color: colors.text }]}>Who can see this post?</Text>
                  {(
                    [
                      {
                        v: 'public' as const,
                        title: 'Public',
                        sub: 'Everyone in Explore; appears on your profile.',
                        icon: 'globe-outline' as const,
                      },
                      {
                        v: 'followers' as const,
                        title: SocialLabels.hooked,
                        sub: 'Only accounts that hooked you (and you).',
                        icon: 'people-outline' as const,
                      },
                      {
                        v: 'private' as const,
                        title: 'Private',
                        sub: 'Only you — for notes or personal use.',
                        icon: 'lock-closed-outline' as const,
                      },
                    ] as const
                  ).map((opt) => {
                    const active = postVisibility === opt.v;
                    return (
                      <TouchableOpacity
                        key={opt.v}
                        onPress={() => setPostVisibility(opt.v)}
                        style={[
                          styles.audienceOption,
                          {
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primary + '14' : colors.surface,
                          },
                        ]}
                        activeOpacity={0.88}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${opt.title}. ${opt.sub}`}
                      >
                        <View style={styles.audienceOptionText}>
                          <Text style={[styles.audienceOptionTitle, { color: active ? colors.primary : colors.text }]}>{opt.title}</Text>
                          <Text style={[styles.audienceOptionSub, { color: colors.textSecondary }]} numberOfLines={2}>
                            {opt.sub}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[
                      styles.publishBtn,
                      { backgroundColor: colors.success, shadowColor: colors.success },
                    ]}
                    onPress={handlePublish}
                    disabled={publishing}
                    activeOpacity={0.92}
                  >
                    {publishing ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={[styles.publishBtnText, { color: colors.white }]}>Publish</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.discardBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                    onPress={handleDiscard}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.discardBtnText, { color: colors.error }]}>Discard</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>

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
  scrollContent: {
    flexGrow: 1,
  },
  screenPad: {
    paddingHorizontal: Spacing.lg,
  },
  composeCurvedCard: {
    marginHorizontal: Spacing.lg,
    borderRadius: BorderRadius.xl + 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  composeCurvedInner: {
    padding: Spacing.lg,
  },
  composeCurveDivider: {
    height: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginTop: Spacing.xs,
    marginBottom: Spacing.md,
  },
  profileRowInCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  tierPillInCard: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 0,
  },
  whiteboardInCard: {
    paddingTop: 0,
    paddingHorizontal: 0,
    paddingBottom: 0,
    marginBottom: 0,
  },
  heroWrap: {
    height: 24,
    marginBottom: Spacing.sm,
    overflow: 'visible',
  },
  heroOrb: {
    position: 'absolute',
  },
  tierPillText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  profileAvatarImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  profileAvatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarLetter: {
    fontSize: FontSize.xl,
    fontWeight: '800',
  },
  profileMeta: {
    flex: 1,
    marginLeft: Spacing.md,
    minWidth: 0,
  },
  profileName: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  profileUsername: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginTop: 2,
  },
  headline: {
    fontSize: FontSize.title,
    fontWeight: '800',
    letterSpacing: -0.6,
    marginBottom: Spacing.sm,
  },
  subhead: {
    fontSize: FontSize.md,
    lineHeight: 22,
    marginBottom: Spacing.xl,
    fontWeight: '500',
  },
  whiteboard: {
    alignSelf: 'center',
    borderRadius: 0,
    borderWidth: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
    marginBottom: Spacing.lg,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  whiteboardReadOnly: {
    paddingBottom: Spacing.lg,
  },
  whiteboardInput: {
    alignSelf: 'stretch',
    width: '100%',
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 0,
    margin: 0,
    fontSize: FontSize.lg,
    minHeight: 176,
    textAlignVertical: 'top',
    lineHeight: 26,
    fontWeight: '500',
    flexShrink: 1,
  },
  recapBody: {
    fontSize: FontSize.lg,
    fontWeight: '600',
    lineHeight: 26,
    letterSpacing: -0.15,
  },
  captionFieldLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    marginBottom: Spacing.xs,
    marginTop: Spacing.xs,
  },
  captionRequiredHint: {
    marginTop: Spacing.xs,
    fontSize: FontSize.xs,
    fontWeight: '600',
    lineHeight: 18,
  },
  textOnlyRecapCard: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.06,
        shadowRadius: 16,
      },
      default: { elevation: 2 },
    }),
  },
  textOnlyRecapAccent: {
    height: 4,
    width: '100%',
  },
  textOnlyRecapInner: {
    padding: Spacing.lg,
  },
  textOnlyRecapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  textOnlyRecapTitle: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  charTrack: {
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.md,
    overflow: 'hidden',
  },
  charFill: {
    height: '100%',
    borderRadius: 2,
  },
  whiteboardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  charCount: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  imagePickerBtn: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  attachChip: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  attachChipVideo: {
    position: 'relative',
  },
  attachChipLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  premiumLockBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  premiumLockText: {
    fontSize: 9,
    fontWeight: '800',
  },
  videoPreviewWrap: {
    position: 'relative',
    marginBottom: Spacing.md,
  },
  videoPreviewFrame: {
    width: '100%',
    height: 212,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    borderWidth: 1.5,
  },
  videoPreviewScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  videoPreviewPlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoPreviewPlayInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  videoProBadge: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    zIndex: 2,
  },
  videoProBadgeText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  videoDurationBadge: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    zIndex: 2,
  },
  videoDurationBadgeText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  videoMetaRow: {
    position: 'absolute',
    bottom: Spacing.sm,
    left: Spacing.sm,
    right: Spacing.sm,
    zIndex: 2,
    gap: 2,
  },
  videoMetaText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  videoUpsellBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  videoUpsellTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  videoUpsellSub: {
    fontSize: FontSize.sm,
    marginTop: 2,
  },
  videoUpsellIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoProHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  videoProHintText: {
    flex: 1,
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  imagePreviewWrap: {
    position: 'relative',
    marginBottom: Spacing.md,
    overflow: 'visible',
  },
  imagePreviewClip: {
    width: '100%',
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  imagePreviewInner: {
    width: '100%',
    height: '100%',
  },
  imageRemoveBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePremiumBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  imagePremiumBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  surprisedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.md,
    gap: Spacing.md,
  },
  surprisedRowText: {
    flex: 1,
    minWidth: 0,
  },
  surprisedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  surprisedTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  surprisedHint: {
    fontSize: FontSize.xs,
    lineHeight: 18,
    fontWeight: '500',
  },
  surprisedPlaceholder: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  surprisedPlaceholderTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  surprisedPlaceholderBody: {
    fontSize: FontSize.sm,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 300,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.lg,
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.xl,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 6,
  },
  primaryCtaText: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  modelsSectionLabel: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  modelGridCard: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
    marginBottom: Spacing.xs,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  modelGridHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  modelGridHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelGridHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  webSearchToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  webSearchToggleText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  modelGridSubtitle: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  modelGrid: {
    gap: Spacing.sm,
  },
  modelGridRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  modelGridTile: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    minHeight: 96,
  },
  modelGridTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  modelGridDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modelGridCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelGridCheckEmpty: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  modelGridBrand: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    marginBottom: 2,
  },
  modelGridName: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    lineHeight: 16,
  },
  selectorHint: {
    marginTop: Spacing.xs,
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  instructionWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
  },
  instructionInput: {
    flex: 1,
    fontSize: FontSize.md,
    lineHeight: 22,
    minHeight: 60,
    paddingTop: 0,
    paddingBottom: 0,
    textAlignVertical: 'top',
  },
  instructionHint: {
    fontSize: FontSize.xs,
    marginTop: Spacing.xs,
    lineHeight: 18,
  },
  rewardedAdsHint: {
    fontSize: FontSize.xs,
    marginTop: Spacing.sm,
    lineHeight: 18,
    fontWeight: '600',
  },
  responsesHeader: {
    marginBottom: Spacing.sm,
  },
  responsesTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  responsesSub: {
    fontSize: FontSize.sm,
    fontWeight: '500',
    marginTop: 4,
  },
  resultsActions: {
    marginTop: Spacing.xl,
    gap: Spacing.md,
  },
  audienceSectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    marginBottom: Spacing.xs,
  },
  audienceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  audienceOptionText: {
    flex: 1,
    minWidth: 0,
  },
  audienceOptionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  audienceOptionSub: {
    fontSize: FontSize.xs,
    lineHeight: 16,
    marginTop: 2,
  },
  publishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.lg,
    borderRadius: BorderRadius.lg,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 5,
  },
  publishBtnText: {
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  discardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  discardBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  errorRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  errorCard: {
    borderRadius: BorderRadius.xl + 4,
    borderWidth: 1,
    padding: Spacing.xxl,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  errorIconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
  },
  errorTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  errorBody: {
    fontSize: FontSize.md,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: Spacing.xl,
  },
  errorCta: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xxl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
  },
  errorCtaText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
