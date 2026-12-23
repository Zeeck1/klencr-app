import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Line, LinearGradient, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { AiResponseCopyWrap } from './AiResponseCopyWrap';
import { AiResponseContent } from './AiResponseContent';
import { AiModelLogo } from './AiModelLogo';
import type { AiAnswer, ReactionCounts } from '../types/database';
import {
  AI_MODEL_ORDER,
  MODEL_BRAND,
  REACTIONS,
  getAnswerModelLabel,
  getModelAccent,
  type AiModelName,
  type ReactionType,
} from '../types/models';
import { fetchAiAnswerReactions, toggleAiAnswerReaction } from '../lib/api';
import { supabase } from '../lib/supabase';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { triggerSelectionHaptic } from '../lib/haptics';
import { prepareAiResponseText, resolveAiAnswerDisplay } from '../lib/decodeHtmlEntities';
import { setSmartFeedPagerLocked } from '../lib/smartFeedPagerLock';

type SmartFeedAiResponsesProps = {
  postId: string;
  answers: AiAnswer[];
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  onAnswerToggle?: (expanded: boolean) => void;
  /** Scroll anchor for the expanded AI response panel. */
  panelAnchorRef?: React.RefObject<View | null>;
  /** Fired when a model tab is selected and the response panel opens. */
  onModelSelected?: () => void;
  /** Gradient breakline before the user info block (Smart Feed media posts). */
  showBottomDivider?: boolean;
  /** Embedded inside advice sheet/panel — no outer press capture. */
  embedded?: boolean;
  /** Pre-selected AI model tab when opening directly to a model response. */
  initialModel?: AiModelName | null;
  /** Called when swiping right on the first AI model to return to Advices tab. */
  onSwipeBackToAdvices?: () => void;
};

export function SmartFeedSectionDivider({ dividerId }: { dividerId: string }) {
  const { colors, isDark } = useTheme();
  const gradientId = `smart-feed-section-divider-${dividerId}`;

  return (
    <View
      style={styles.sectionDivider}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height={3} viewBox="0 0 100 3" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.primary} stopOpacity="0" />
            <Stop offset="0.18" stopColor={colors.primary} stopOpacity={isDark ? 0.14 : 0.1} />
            <Stop offset="0.5" stopColor={colors.primaryLight} stopOpacity={isDark ? 0.5 : 0.42} />
            <Stop offset="0.82" stopColor={colors.primary} stopOpacity={isDark ? 0.14 : 0.1} />
            <Stop offset="1" stopColor={colors.primary} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Line
          x1="0"
          y1="1.5"
          x2="100"
          y2="1.5"
          stroke={`url(#${gradientId})`}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

function SmartFeedAiResponsesComponent({
  postId,
  answers,
  blockSiblingPressRef,
  onAnswerToggle,
  panelAnchorRef,
  onModelSelected,
  showBottomDivider = false,
  embedded = false,
  initialModel = null,
  onSwipeBackToAdvices,
}: SmartFeedAiResponsesProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isCompactPhone = windowWidth < 375;
  const [selectedModel, setSelectedModel] = useState<AiModelName | null>(initialModel ?? null);

  useEffect(() => {
    setSelectedModel(initialModel ?? null);
  }, [initialModel, postId]);
  const [aiReactionsMap, setAiReactionsMap] = useState<
    Record<string, { counts: ReactionCounts; userReaction: ReactionType | null }>
  >({});

  const sortedAnswers = useMemo(
    () =>
      AI_MODEL_ORDER.map((model) => answers.find((answer) => answer.model_name === model)).filter(
        Boolean,
      ) as AiAnswer[],
    [answers],
  );

  useEffect(() => {
    if (sortedAnswers.length === 0) return;
    let cancelled = false;
    const ids = sortedAnswers.map((a) => a.id);
    const idSet = new Set(ids);
    const refresh = () => {
      fetchAiAnswerReactions(ids)
        .then((map) => {
          if (!cancelled) setAiReactionsMap(map);
        })
        .catch(() => {
          /* ignore */
        });
    };
    refresh();

    const channel = supabase
      .channel(`ai-answer-reactions-${postId}-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ai_answer_reactions' },
        (payload) => {
          const row = (payload.new ?? payload.old) as { ai_answer_id?: string } | null;
          if (!row?.ai_answer_id || idSet.has(row.ai_answer_id)) {
            refresh();
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [postId, sortedAnswers]);

  const handleToggleAiReaction = useCallback(
    async (answerId: string, type: ReactionType) => {
      triggerSelectionHaptic();
      const current = aiReactionsMap[answerId] ?? {
        counts: { funny: 0, smart: 0, god: 0 },
        userReaction: null,
      };
      const prevReaction = current.userReaction;
      const wasSelected = prevReaction === type;
      const nextReaction: ReactionType | null = wasSelected ? null : type;
      const nextCounts: ReactionCounts = {
        ...current.counts,
        ...(prevReaction && prevReaction !== type
          ? { [prevReaction]: Math.max(0, current.counts[prevReaction] - 1) }
          : {}),
        [type]: wasSelected
          ? Math.max(0, current.counts[type] - 1)
          : current.counts[type] + 1,
      };

      setAiReactionsMap((prev) => ({
        ...prev,
        [answerId]: { counts: nextCounts, userReaction: nextReaction },
      }));

      try {
        await toggleAiAnswerReaction(answerId, type);
      } catch {
        setAiReactionsMap((prev) => ({
          ...prev,
          [answerId]: current,
        }));
      }
    },
    [aiReactionsMap],
  );

  const selectedIndex = useMemo(
    () =>
      selectedModel == null
        ? -1
        : sortedAnswers.findIndex((answer) => answer.model_name === selectedModel),
    [selectedModel, sortedAnswers],
  );

  const swipeTranslateX = useSharedValue(0);
  const swipeOpacity = useSharedValue(1);
  const canSwipePrevSV = useSharedValue(false);
  const canSwipeNextSV = useSharedValue(false);
  const pagerLockedRef = useRef(false);

  useEffect(() => {
    canSwipePrevSV.value = selectedIndex > 0;
    canSwipeNextSV.value = selectedIndex >= 0 && selectedIndex < sortedAnswers.length - 1;
  }, [selectedIndex, sortedAnswers.length, canSwipePrevSV, canSwipeNextSV]);

  const lockOuterPager = useCallback(() => {
    if (embedded || pagerLockedRef.current) return;
    pagerLockedRef.current = true;
    setSmartFeedPagerLocked(true);
  }, [embedded]);

  const unlockOuterPager = useCallback(() => {
    if (!pagerLockedRef.current) return;
    pagerLockedRef.current = false;
    setSmartFeedPagerLocked(false);
  }, []);

  useEffect(() => {
    return () => {
      if (pagerLockedRef.current) {
        pagerLockedRef.current = false;
        setSmartFeedPagerLocked(false);
      }
    };
  }, []);

  useEffect(() => {
    if (embedded) return;
    setSelectedModel(null);
    swipeTranslateX.value = 0;
    swipeOpacity.value = 1;
    onAnswerToggle?.(false);
    // Only reset when the post changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  useEffect(() => {
    if (!embedded) return;
    if (sortedAnswers.length === 0) {
      setSelectedModel(null);
      onAnswerToggle?.(false);
      return;
    }
    setSelectedModel((prev) => {
      if (prev && sortedAnswers.some((answer) => answer.model_name === prev)) return prev;
      return sortedAnswers[0]?.model_name ?? null;
    });
    onAnswerToggle?.(true);
  }, [embedded, sortedAnswers, onAnswerToggle]);

  useEffect(() => {
    if (selectedModel == null) return;
    onModelSelected?.();
  }, [selectedModel, onModelSelected]);

  const selectedAnswer = useMemo(
    () => sortedAnswers.find((answer) => answer.model_name === selectedModel) ?? null,
    [selectedModel, sortedAnswers],
  );

  const selectedDisplay = useMemo(
    () => resolveAiAnswerDisplay(selectedAnswer?.answer_text ?? ''),
    [selectedAnswer?.answer_text],
  );

  const selectedBody = useMemo(() => {
    if (!selectedAnswer) return '';
    if (selectedDisplay.isServiceError) return selectedDisplay.serviceErrorMessage;
    return prepareAiResponseText(selectedAnswer.answer_text);
  }, [selectedAnswer, selectedDisplay]);

  const closePanel = useCallback(() => {
    setSelectedModel(null);
    onAnswerToggle?.(false);
  }, [onAnswerToggle]);

  const onNavPress = useCallback(
    (model: AiModelName) => {
      triggerSelectionHaptic();
      swipeTranslateX.value = 0;
      swipeOpacity.value = 1;
      if (embedded) {
        setSelectedModel(model);
        onAnswerToggle?.(true);
        return;
      }
      setSelectedModel((prev) => {
        const next = prev === model ? null : model;
        onAnswerToggle?.(next != null);
        return next;
      });
    },
    [embedded, onAnswerToggle, swipeOpacity, swipeTranslateX],
  );

  const stepModelByDelta = useCallback(
    (delta: 1 | -1) => {
      if (sortedAnswers.length < 2) return;
      setSelectedModel((prev) => {
        if (!prev) return prev;
        const currentIdx = sortedAnswers.findIndex((answer) => answer.model_name === prev);
        if (currentIdx < 0) return prev;
        const nextIdx = currentIdx + delta;
        if (nextIdx < 0 || nextIdx >= sortedAnswers.length) return prev;
        onAnswerToggle?.(true);
        return sortedAnswers[nextIdx].model_name;
      });
    },
    [onAnswerToggle, sortedAnswers],
  );

  const panelSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(sortedAnswers.length > 1 || Boolean(onSwipeBackToAdvices))
        .activeOffsetX([-10, 10])
        .failOffsetY([-14, 14])
        .onTouchesDown(() => {
          runOnJS(lockOuterPager)();
        })
        .onUpdate((e) => {
          const goingNext = e.translationX < 0;
          const canSwitchTabBack = !goingNext && !canSwipePrevSV.value && Boolean(onSwipeBackToAdvices);
          const allowed = goingNext ? canSwipeNextSV.value : canSwipePrevSV.value || canSwitchTabBack;
          const dx = allowed ? e.translationX : e.translationX * 0.2;
          swipeTranslateX.value = dx;
          swipeOpacity.value = allowed
            ? Math.max(0.65, 1 - Math.abs(dx) / 360)
            : 1;
        })
        .onEnd((e) => {
          const goingNext = e.translationX < 0;
          const canSwitchTabBack = !goingNext && !canSwipePrevSV.value && Boolean(onSwipeBackToAdvices);
          const allowed = goingNext ? canSwipeNextSV.value : canSwipePrevSV.value;
          const swipeDistTriggered =
            Math.abs(e.translationX) > 40 ||
            (Math.abs(e.translationX) > 16 && Math.abs(e.velocityX) > 360);

          if (canSwitchTabBack && swipeDistTriggered && onSwipeBackToAdvices) {
            swipeTranslateX.value = withTiming(0, { duration: 100 });
            swipeOpacity.value = withTiming(1, { duration: 100 });
            runOnJS(onSwipeBackToAdvices)();
            return;
          }

          const triggered = allowed && swipeDistTriggered;

          if (triggered) {
            const delta: 1 | -1 = goingNext ? 1 : -1;
            const exitX = goingNext ? -46 : 46;
            const enterX = goingNext ? 34 : -34;
            swipeTranslateX.value = withTiming(exitX, { duration: 95 }, (finished) => {
              if (!finished) return;
              runOnJS(stepModelByDelta)(delta);
              swipeTranslateX.value = enterX;
              swipeOpacity.value = 0.72;
              swipeTranslateX.value = withSpring(0, { damping: 24, stiffness: 320 });
              swipeOpacity.value = withTiming(1, { duration: 150 });
            });
            swipeOpacity.value = withTiming(0.55, { duration: 95 });
          } else {
            swipeTranslateX.value = withSpring(0, { damping: 24, stiffness: 320 });
            swipeOpacity.value = withTiming(1, { duration: 120 });
          }
        })
        .onTouchesUp(() => {
          runOnJS(unlockOuterPager)();
        })
        .onTouchesCancelled(() => {
          runOnJS(unlockOuterPager)();
        })
        .onFinalize(() => {
          runOnJS(unlockOuterPager)();
        }),
    [
      canSwipeNextSV,
      canSwipePrevSV,
      lockOuterPager,
      onSwipeBackToAdvices,
      sortedAnswers.length,
      stepModelByDelta,
      swipeOpacity,
      swipeTranslateX,
      unlockOuterPager,
    ],
  );

  const panelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeTranslateX.value }],
    opacity: swipeOpacity.value,
  }));

  const onPanelPressIn = useCallback(() => {
    if (blockSiblingPressRef) blockSiblingPressRef.current = true;
  }, [blockSiblingPressRef]);

  const onPanelPressOut = useCallback(() => {
    setTimeout(() => {
      if (blockSiblingPressRef) blockSiblingPressRef.current = false;
    }, 120);
  }, [blockSiblingPressRef]);

  const panelBackground = isDark ? 'rgba(255,255,255,0.045)' : '#F8F9FC';
  const idleChipBackground = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.045)';

  const renderAnswerPanel = useCallback(
    (answer: AiAnswer, options?: { first?: boolean; pressable?: boolean; withTopGap?: boolean }) => {
      const display = resolveAiAnswerDisplay(answer.answer_text ?? '');
      if (!display.content && !display.isServiceError) return null;

      const body = display.isServiceError
        ? display.serviceErrorMessage
        : prepareAiResponseText(answer.answer_text);
      const isServiceError = display.isServiceError;

      const accent = getModelAccent(answer.model_name, colors);
      const panelStyle = [
        styles.panel,
        options?.withTopGap ? styles.panelWithTopGap : null,
        {
          backgroundColor: panelBackground,
          borderColor: accent + (isDark ? '30' : '22'),
        },
        panelAnimatedStyle,
      ];

      const answerReactionState = aiReactionsMap[answer.id] ?? {
        counts: { funny: 0, smart: 0, god: 0 },
        userReaction: null,
      };

      const headerReactions = (
        <View style={styles.aiReactRow}>
          {REACTIONS.map((r) => {
            const selected = answerReactionState.userReaction === r.type;
            const count = answerReactionState.counts[r.type] ?? 0;
            const rAccent =
              r.type === 'funny' ? colors.funny : r.type === 'smart' ? colors.smart : colors.god;
            return (
              <TouchableOpacity
                key={r.type}
                onPress={() => void handleToggleAiReaction(answer.id, r.type)}
                activeOpacity={0.75}
                hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
                style={[
                  styles.aiReactBtn,
                  {
                    backgroundColor: selected
                      ? rAccent + (isDark ? '2E' : '1E')
                      : isDark
                        ? 'rgba(255,255,255,0.06)'
                        : colors.surface,
                    borderColor: selected ? rAccent : colors.borderLight,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`React ${r.label} to ${getAnswerModelLabel(answer.model_name)}`}
              >
                <Text style={styles.aiReactEmoji}>{r.emoji}</Text>
                <Text
                  style={[
                    styles.aiReactCount,
                    { color: selected ? rAccent : colors.textSecondary },
                  ]}
                >
                  {count}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      );

      const headerRow = (
        <View
          style={[
            styles.panelHeader,
            { borderBottomColor: accent + (isDark ? '20' : '16') },
          ]}
        >
          <View style={styles.panelHeaderLeft}>
            <View style={[styles.panelDotHalo, { backgroundColor: accent + (isDark ? '28' : '1A') }]}>
              <View style={[styles.panelDotCore, { backgroundColor: accent }]} />
            </View>
            <Text style={[styles.panelModelName, { color: colors.text }]} numberOfLines={1}>
              {getAnswerModelLabel(answer.model_name)}
            </Text>
          </View>
          <View style={styles.panelHeaderRight}>
            {headerReactions}
            {options?.pressable ? (
              <Ionicons name="chevron-up" size={16} color={colors.textTertiary} />
            ) : null}
          </View>
        </View>
      );

      const responsiveBodyStyle = isCompactPhone
        ? [styles.panelBody, styles.panelBodyCompact]
        : [styles.panelBody];
      const contentBlock = isServiceError ? (
        <Text style={[...responsiveBodyStyle, { color: colors.error }]}>{body}</Text>
      ) : (
        <AiResponseCopyWrap plainText={body}>
          <AiResponseContent
            text={body}
            textStyle={[...responsiveBodyStyle, { color: colors.text }]}
          />
        </AiResponseCopyWrap>
      );

      const responsiveBodyWrapStyle = isCompactPhone
        ? [styles.panelBodyWrap, styles.panelBodyWrapCompact]
        : styles.panelBodyWrap;
      const cardNode = !options?.pressable ? (
        <Animated.View style={panelStyle}>
          {headerRow}
          <View style={responsiveBodyWrapStyle}>{contentBlock}</View>
        </Animated.View>
      ) : (
        <Animated.View style={panelStyle}>
          <Pressable
            onPress={closePanel}
            onPressIn={onPanelPressIn}
            onPressOut={onPanelPressOut}
            accessibilityRole="button"
            accessibilityLabel="Close AI response"
            style={({ pressed }) => [pressed ? styles.panelInnerPressed : null]}
          >
            {headerRow}
            <View style={responsiveBodyWrapStyle}>{contentBlock}</View>
          </Pressable>
        </Animated.View>
      );

      return (
        <View
          key={answer.id}
          ref={options?.first ? panelAnchorRef : undefined}
          collapsable={false}
        >
          <GestureDetector gesture={panelSwipeGesture}>{cardNode}</GestureDetector>
        </View>
      );
    },
    [
      aiReactionsMap,
      closePanel,
      colors,
      embedded,
      handleToggleAiReaction,
      isCompactPhone,
      isDark,
      onPanelPressIn,
      onPanelPressOut,
      panelAnchorRef,
      panelAnimatedStyle,
      panelBackground,
      panelSwipeGesture,
    ],
  );

  if (sortedAnswers.length === 0) return null;

  const modelNavBar = embedded ? (
    <View style={[styles.navOuterEmbedded, { borderBottomColor: colors.borderLight }]}>
      <View style={styles.navTrackEmbedded}>
        {sortedAnswers.map((answer) => {
          const active = selectedModel === answer.model_name;
          const accent = getModelAccent(answer.model_name, colors);
          const ansCounts = aiReactionsMap[answer.id]?.counts;
          const totalReacts =
            (ansCounts?.funny ?? 0) + (ansCounts?.smart ?? 0) + (ansCounts?.god ?? 0);

          return (
            <TouchableOpacity
              key={answer.id}
              onPress={() => onNavPress(answer.model_name)}
              activeOpacity={0.78}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${MODEL_BRAND[answer.model_name]} response, ${totalReacts} reactions`}
              style={[
                styles.navItemEmbedded,
                active && [
                  styles.navItemEmbeddedLiquidGlass,
                  {
                    backgroundColor: isDark
                      ? 'rgba(255, 255, 255, 0.14)'
                      : 'rgba(255, 255, 255, 0.84)',
                    borderColor: isDark
                      ? 'rgba(255, 255, 255, 0.28)'
                      : accent + '44',
                    shadowColor: accent,
                  },
                ],
              ]}
            >
              <View style={styles.navItemContent}>
                <View
                  style={[
                    styles.navLogoWrap,
                    {
                      borderColor: active ? accent + '88' : 'transparent',
                      opacity: active ? 1 : 0.78,
                    },
                  ]}
                >
                  <AiModelLogo model={answer.model_name} size={22} isDark={isDark} />
                </View>
                <Text
                  style={[
                    styles.navReactCount,
                    { color: active ? accent : colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {totalReacts}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  ) : (
    <View style={[styles.pillRow, isCompactPhone && styles.pillRowCompact]}>
      {sortedAnswers.map((answer) => {
        const active = selectedModel === answer.model_name;
        const accent = getModelAccent(answer.model_name, colors);
        const ansCounts = aiReactionsMap[answer.id]?.counts;
        const totalReacts =
          (ansCounts?.funny ?? 0) + (ansCounts?.smart ?? 0) + (ansCounts?.god ?? 0);

        return (
          <TouchableOpacity
            key={answer.id}
            onPress={() => onNavPress(answer.model_name)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${MODEL_BRAND[answer.model_name]} response, ${totalReacts} reactions`}
            style={[
              styles.pillChip,
              isCompactPhone && styles.pillChipCompact,
              active
                ? [
                    styles.pillChipLiquidGlass,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.14)'
                        : 'rgba(255, 255, 255, 0.86)',
                      borderColor: isDark
                        ? 'rgba(255, 255, 255, 0.28)'
                        : accent + '55',
                      borderWidth: 1,
                      shadowColor: accent,
                    },
                  ]
                : {
                    backgroundColor: 'transparent',
                    borderColor: 'transparent',
                    borderWidth: 0,
                  },
            ]}
          >
            <AiModelLogo
              model={answer.model_name}
              size={isCompactPhone ? 20 : 23}
              isDark={isDark}
            />
            <Text
              style={[
                styles.pillReactCount,
                isCompactPhone && styles.pillReactCountCompact,
                { color: active ? accent : colors.textSecondary },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {totalReacts}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const body = (
    <>
      {modelNavBar}

      {selectedAnswer && selectedBody ? (
        embedded ? (
          renderAnswerPanel(selectedAnswer, { first: true, withTopGap: true })
        ) : (
          renderAnswerPanel(selectedAnswer, { pressable: true, first: true, withTopGap: true })
        )
      ) : null}

      {showBottomDivider && !embedded ? (
        <SmartFeedSectionDivider dividerId={`${postId}-user`} />
      ) : null}
    </>
  );

  if (embedded) {
    return <View style={[styles.wrap, styles.wrapEmbedded]}>{body}</View>;
  }

  return (
    <Pressable
      style={[styles.wrap, showBottomDivider ? styles.wrapWithDivider : null]}
      collapsable={false}
      android_ripple={null}
      onPressIn={() => {
        if (blockSiblingPressRef) blockSiblingPressRef.current = true;
      }}
      onPressOut={() => {
        setTimeout(() => {
          if (blockSiblingPressRef) blockSiblingPressRef.current = false;
        }, 120);
      }}
      onPress={() => {
        /* absorb taps so the card does not open post detail */
      }}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: Spacing.lg,
  },
  wrapWithDivider: {
    marginBottom: 0,
  },
  wrapEmbedded: {
    marginBottom: 0,
  },
  sectionDivider: {
    marginTop: Spacing.md,
    marginBottom: Spacing.md,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pillRowCompact: {
    gap: 5,
  },
  pillChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 0,
    backgroundColor: 'transparent',
    minWidth: 0,
  },
  pillChipCompact: {
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  pillChipLiquidGlass: {
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 4,
  },
  pillReactCount: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  pillReactCountCompact: {
    fontSize: 11,
  },
  pillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  pillDotActive: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  pillLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: -0.1,
    textAlign: 'center',
    flexShrink: 1,
  },
  pillLabelActive: {
    fontWeight: '700',
  },
  navOuterEmbedded: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  navTrackEmbedded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingTop: 2,
  },
  navItemEmbedded: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    marginBottom: 4,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: 'transparent',
    minWidth: 0,
  },
  navItemEmbeddedLiquidGlass: {
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  navItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    maxWidth: '100%',
  },
  navDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    flexShrink: 0,
  },
  navDotActive: {
    width: 7.5,
    height: 7.5,
    borderRadius: 3.75,
  },
  navLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    textAlign: 'center',
    flexShrink: 1,
  },
  navLabelActive: {
    fontWeight: '700',
  },
  navIndicatorEmbedded: {
    width: '56%',
    height: 2,
    borderRadius: 999,
    marginTop: 7,
  },
  navLogoWrap: {
    borderRadius: 999,
    borderWidth: 1.5,
    padding: 1.5,
  },
  navReactCount: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  panel: {
    borderRadius: BorderRadius.xl,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  panelWithTopGap: {
    marginTop: Spacing.sm + 4,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  panelHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 3,
    flex: 1,
    minWidth: 0,
  },
  panelHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    flexShrink: 0,
  },
  panelDotHalo: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  panelDotCore: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  panelModelName: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
    letterSpacing: -0.1,
    flexShrink: 1,
  },
  panelBodyWrap: {
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.md,
  },
  panelBodyWrapCompact: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
  },
  panelInnerPressed: {
    opacity: 0.94,
  },
  panelBody: {
    fontSize: FontSize.md,
    lineHeight: 25,
    letterSpacing: 0,
    fontWeight: '400',
  },
  panelBodyCompact: {
    fontSize: FontSize.sm + 1,
    lineHeight: 23,
  },
  aiReactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  aiReactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  aiReactEmoji: {
    fontSize: 12,
  },
  aiReactCount: {
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});

export const SmartFeedAiResponses = memo(SmartFeedAiResponsesComponent);
