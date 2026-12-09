import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { getReactionUsers, type ReactorRow } from '../lib/api';
import { REACTIONS, type ReactionType } from '../types/models';
import { PremiumBlueMark } from './PremiumBlueMark';

const STACK_PREVIEW_MAX = 3;
const AVATAR_SIZE = 26;
const GRID_AVATAR_SIZE = 18;
const GRID_AVATAR_OVERLAP = 7;
/** Overlap amount — each subsequent avatar sits this many px under the previous. */
const AVATAR_OVERLAP = 10;

interface ReactorStackProps {
  postId: string;
  /** Total reactor count across all reaction types (sum of ReactionCounts). Used as a fallback label. */
  totalCount: number;
  /** When set, re-fetch preview the next time this value changes (e.g. after a local reaction). */
  refreshKey?: number | string;
  onUserPress?: (userId: string) => void;
  style?: StyleProp<ViewStyle>;
  /** Compact = small avatars with a short “reacted” label (Smart Feed, post detail). Grid = avatars only for mini tiles. */
  variant?: 'default' | 'compact' | 'grid';
  /** Adds each user's reaction emoji inside the avatar; used by post card previews. */
  showReactionBadge?: boolean;
}

function reactionEmoji(type: ReactionType): string {
  return REACTIONS.find((r) => r.type === type)?.emoji ?? '';
}

/**
 * Shows the most recent reactors as an overlapping avatar stack (max 3).
 * When more than 3 people reacted, a dotted overflow circle is shown at the end.
 * Tap to open a modal listing every reactor (paged up to 100 for responsiveness).
 */
export function ReactorStack({
  postId,
  totalCount,
  refreshKey,
  onUserPress,
  style,
  variant = 'default',
  showReactionBadge = false,
}: ReactorStackProps) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState<ReactorRow[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

  useEffect(() => {
    if (totalCount <= 0) {
      setPreview([]);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    getReactionUsers(postId, STACK_PREVIEW_MAX)
      .then((rows) => {
        if (!cancelled) setPreview(rows);
      })
      .catch(() => {
        if (!cancelled) setPreview([]);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [postId, totalCount, refreshKey]);

  const openModal = useCallback(() => {
    if (totalCount === 0) return;
    setModalVisible(true);
  }, [totalCount]);
  const closeModal = useCallback(() => setModalVisible(false), []);

  if (totalCount === 0) return null;

  if (previewLoading && preview.length === 0) {
    return (
      <View style={[styles.row, style]}>
        <ActivityIndicator size="small" color={colors.textTertiary} />
      </View>
    );
  }

  const visible = preview.slice(0, STACK_PREVIEW_MAX);
  const showOverflow = totalCount > STACK_PREVIEW_MAX;
  const overflowCount = Math.max(0, totalCount - STACK_PREVIEW_MAX);
  const stackSlotCount = visible.length + (showOverflow ? 1 : 0);
  const isGrid = variant === 'grid';
  const avatarSize = isGrid ? GRID_AVATAR_SIZE : AVATAR_SIZE;
  const avatarOverlap = isGrid ? GRID_AVATAR_OVERLAP : AVATAR_OVERLAP;
  const label =
    variant === 'grid'
      ? null
      : variant === 'compact'
        ? showOverflow
          ? `+${overflowCount.toLocaleString()} reacted`
          : 'reacted'
        : totalCount === 1
          ? `${visible[0]?.display_name ?? '1 person'} reacted`
          : `${totalCount.toLocaleString()} reactions`;

  return (
    <>
      <TouchableOpacity
        onPress={openModal}
        activeOpacity={0.75}
        style={[styles.row, style]}
        accessibilityRole="button"
        accessibilityLabel={
          variant === 'grid' || variant === 'compact'
            ? `See all ${totalCount} people who reacted`
            : `See all ${totalCount} reactors`
        }
      >
        <View
          style={[
            styles.stack,
            isGrid && styles.stackGrid,
            {
              width:
                stackSlotCount > 0
                  ? avatarSize + Math.max(0, stackSlotCount - 1) * (avatarSize - avatarOverlap)
                  : 0,
              height: avatarSize,
            },
          ]}
        >
          {visible.map((user, i) => (
            <View
              key={user.id}
              style={[
                styles.avatarWrap,
                {
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                  left: i * (avatarSize - avatarOverlap),
                  zIndex: STACK_PREVIEW_MAX - i,
                  backgroundColor: colors.primary,
                  borderColor: colors.surface,
                  borderWidth: isGrid ? 1.5 : 2,
                },
              ]}
            >
              {user.avatar_url ? (
                <Image
                  source={{ uri: user.avatar_url }}
                  style={styles.avatarImage}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  accessibilityIgnoresInvertColors
                />
              ) : (
                <Text
                  style={[
                    styles.avatarInitial,
                    isGrid && styles.avatarInitialGrid,
                    { color: colors.white },
                  ]}
                >
                  {(user.display_name ?? '?')[0]?.toUpperCase() ?? '?'}
                </Text>
              )}
              {showReactionBadge ? (
                <View style={[styles.avatarReactionBadge, { backgroundColor: colors.surface }]}>
                  <Text style={styles.avatarReactionEmoji}>{reactionEmoji(user.reaction_type)}</Text>
                </View>
              ) : null}
            </View>
          ))}
          {showOverflow ? (
            <View
              style={[
                styles.avatarWrap,
                styles.overflowWrap,
                {
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                  left: visible.length * (avatarSize - avatarOverlap),
                  zIndex: 0,
                  backgroundColor: colors.borderLight,
                  borderColor: colors.surface,
                  borderWidth: isGrid ? 1.5 : 2,
                },
              ]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {isGrid ? (
                <Text style={[styles.gridOverflowText, { color: colors.textSecondary }]}>
                  +{overflowCount}
                </Text>
              ) : (
                <View style={styles.overflowDots}>
                  {[0, 1, 2].map((dot) => (
                    <View
                      key={dot}
                      style={[styles.overflowDot, { backgroundColor: colors.textTertiary }]}
                    />
                  ))}
                </View>
              )}
            </View>
          ) : null}
        </View>
        {label ? (
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {label}
          </Text>
        ) : null}
      </TouchableOpacity>

      <ReactorsModal
        visible={modalVisible}
        onClose={closeModal}
        postId={postId}
        totalCount={totalCount}
        onUserPress={(uid) => {
          setModalVisible(false);
          onUserPress?.(uid);
        }}
      />
    </>
  );
}

interface ReactorsModalProps {
  visible: boolean;
  postId: string;
  totalCount: number;
  onClose: () => void;
  onUserPress?: (userId: string) => void;
}

function ReactorsModal({ visible, postId, totalCount, onClose, onUserPress }: ReactorsModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<ReactorRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    getReactionUsers(postId, 100)
      .then((r) => {
        if (!cancelled) setRows(r);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, postId]);

  const title = useMemo(
    () => `${totalCount.toLocaleString()} ${totalCount === 1 ? 'reaction' : 'reactions'}`,
    [totalCount],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <Pressable style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.borderLight,
              paddingBottom: Math.max(insets.bottom, Spacing.md) + Spacing.sm,
            },
          ]}
        >
          <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>{title}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : rows.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              No reactions yet.
            </Text>
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(r) => r.id + r.reacted_at}
              keyboardShouldPersistTaps="handled"
              style={styles.list}
              contentContainerStyle={{ paddingBottom: Spacing.md }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  activeOpacity={0.75}
                  style={styles.reactorRow}
                  onPress={() => onUserPress?.(item.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.display_name} reacted ${reactionEmoji(item.reaction_type)}`}
                >
                  <View style={[styles.modalAvatar, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
                    {item.avatar_url ? (
                      <Image
                        source={{ uri: item.avatar_url }}
                        style={styles.avatarImage}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        accessibilityIgnoresInvertColors
                      />
                    ) : (
                      <Text style={[styles.modalAvatarInitial, { color: colors.white }]}>
                        {(item.display_name ?? '?')[0]?.toUpperCase() ?? '?'}
                      </Text>
                    )}
                  </View>
                  <View style={styles.reactorMeta}>
                    <View style={styles.reactorNameRow}>
                      <Text
                        style={[styles.reactorName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.display_name}
                      </Text>
                      {item.is_premium ? <PremiumBlueMark size={14} /> : null}
                    </View>
                  </View>
                  <Text style={styles.reactorEmoji}>{reactionEmoji(item.reaction_type)}</Text>
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
  },
  stack: {
    height: AVATAR_SIZE,
    position: 'relative',
    flexShrink: 1,
    minWidth: 0,
  },
  stackGrid: {
    height: GRID_AVATAR_SIZE,
  },
  avatarWrap: {
    position: 'absolute',
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitial: {
    fontSize: 11,
    fontWeight: '800',
  },
  avatarInitialGrid: {
    fontSize: 8,
  },
  gridOverflowText: {
    fontSize: 8,
    fontWeight: '800',
  },
  avatarReactionBadge: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarReactionEmoji: {
    fontSize: 8,
    lineHeight: 10,
  },
  overflowWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowDots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  overflowDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  label: {
    marginLeft: Spacing.sm,
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    maxHeight: '70%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  sheetTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  loadingWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.xxl,
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: Spacing.xxl,
    fontSize: FontSize.md,
  },
  list: {
    flexGrow: 0,
  },
  reactorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    gap: Spacing.md,
  },
  modalAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  modalAvatarInitial: {
    fontSize: FontSize.sm,
    fontWeight: '800',
  },
  reactorMeta: {
    flex: 1,
    minWidth: 0,
  },
  reactorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  reactorName: {
    fontSize: FontSize.md,
    fontWeight: '600',
    flexShrink: 1,
  },
  reactorEmoji: {
    fontSize: 20,
  },
});
