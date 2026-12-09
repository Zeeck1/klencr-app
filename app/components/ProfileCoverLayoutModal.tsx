import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import {
  DEFAULT_PROFILE_COVER_LAYOUT,
  ProfileCoverMedia,
  parseProfileCoverLayout,
  withProfileCoverLayout,
  type ProfileCoverLayout,
} from '../lib/profileCoverMedia';

type ProfileCoverLayoutModalProps = {
  visible: boolean;
  uri: string | null;
  displayName?: string;
  onClose: () => void;
  onSave: (nextUriWithLayout: string) => Promise<void> | void;
};

type PresetItem = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  apply: (current: ProfileCoverLayout) => ProfileCoverLayout;
  isActive: (current: ProfileCoverLayout) => boolean;
};

const PREVIEW_HEIGHT = 272;

export function ProfileCoverLayoutModal({
  visible,
  uri,
  displayName = 'Profile',
  onClose,
  onSave,
}: ProfileCoverLayoutModalProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const previewWidth = Math.max(240, windowWidth - Spacing.lg * 2);

  const [layout, setLayout] = useState<ProfileCoverLayout>(DEFAULT_PROFILE_COVER_LAYOUT);
  const [mediaDims, setMediaDims] = useState<{ width: number; height: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const dimsRef = useRef(mediaDims);
  dimsRef.current = mediaDims;
  const previewWidthRef = useRef(previewWidth);
  previewWidthRef.current = previewWidth;
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  useEffect(() => {
    if (!visible || !uri) return;
    setLayout(parseProfileCoverLayout(uri));
    setMediaDims(null);
  }, [visible, uri]);

  const isHorizontalCrop = useMemo(() => {
    if (!mediaDims || mediaDims.width <= 0 || mediaDims.height <= 0) return false;
    return mediaDims.width / mediaDims.height > previewWidth / PREVIEW_HEIGHT + 0.05;
  }, [mediaDims, previewWidth]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => layoutRef.current.fit === 'cover',
        onMoveShouldSetPanResponder: () => layoutRef.current.fit === 'cover',
        onPanResponderGrant: () => {
          dragStartRef.current = { x: layoutRef.current.x, y: layoutRef.current.y };
        },
        onPanResponderMove: (_evt, gesture) => {
          if (layoutRef.current.fit !== 'cover') return;
          const cw = previewWidthRef.current;
          const ch = PREVIEW_HEIGHT;
          const dims = dimsRef.current;

          let travelX = 180;
          let travelY = 180;
          if (dims && dims.width > 0 && dims.height > 0) {
            const scale = Math.max(cw / dims.width, ch / dims.height);
            travelX = Math.max(80, dims.width * scale - cw);
            travelY = Math.max(80, dims.height * scale - ch);
          }

          // Dragging finger down reveals higher parts of the media (smaller `y` fraction).
          const nextX = Math.max(0, Math.min(1, dragStartRef.current.x - gesture.dx / travelX));
          const nextY = Math.max(0, Math.min(1, dragStartRef.current.y - gesture.dy / travelY));
          setLayout((prev) => ({
            ...prev,
            x: Number(nextX.toFixed(2)),
            y: Number(nextY.toFixed(2)),
          }));
        },
      }),
    [],
  );

  const presets: PresetItem[] = useMemo(() => {
    if (isHorizontalCrop) {
      return [
        {
          key: 'left',
          label: 'Left',
          icon: 'arrow-back-outline',
          apply: (cur) => ({ ...cur, fit: 'cover', x: 0 }),
          isActive: (cur) => cur.fit === 'cover' && cur.x <= 0.15,
        },
        {
          key: 'center',
          label: 'Center',
          icon: 'scan-outline',
          apply: (cur) => ({ ...cur, fit: 'cover', x: 0.5, y: 0.5 }),
          isActive: (cur) => cur.fit === 'cover' && Math.abs(cur.x - 0.5) < 0.15,
        },
        {
          key: 'right',
          label: 'Right',
          icon: 'arrow-forward-outline',
          apply: (cur) => ({ ...cur, fit: 'cover', x: 1 }),
          isActive: (cur) => cur.fit === 'cover' && cur.x >= 0.85,
        },
        {
          key: 'contain',
          label: 'Fit Full',
          icon: 'contract-outline',
          apply: (cur) => ({ ...cur, fit: 'contain' }),
          isActive: (cur) => cur.fit === 'contain',
        },
      ];
    }

    return [
      {
        key: 'top',
        label: 'Top',
        icon: 'arrow-up-outline',
        apply: (cur) => ({ ...cur, fit: 'cover', y: 0 }),
        isActive: (cur) => cur.fit === 'cover' && cur.y <= 0.15,
      },
      {
        key: 'center',
        label: 'Center',
        icon: 'scan-outline',
        apply: (cur) => ({ ...cur, fit: 'cover', x: 0.5, y: 0.5 }),
        isActive: (cur) => cur.fit === 'cover' && Math.abs(cur.y - 0.5) < 0.15,
      },
      {
        key: 'bottom',
        label: 'Bottom',
        icon: 'arrow-down-outline',
        apply: (cur) => ({ ...cur, fit: 'cover', y: 1 }),
        isActive: (cur) => cur.fit === 'cover' && cur.y >= 0.85,
      },
      {
        key: 'contain',
        label: 'Fit Full',
        icon: 'contract-outline',
        apply: (cur) => ({ ...cur, fit: 'contain' }),
        isActive: (cur) => cur.fit === 'contain',
      },
    ];
  }, [isHorizontalCrop]);

  const handleSave = async () => {
    if (!uri || saving) return;
    setSaving(true);
    try {
      await onSave(withProfileCoverLayout(uri, layout));
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!uri) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
          onPress={onClose}
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.sm,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          <View style={styles.headerRow}>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.headerAction, { color: colors.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Cover Layout</Text>
            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={[styles.headerAction, { color: colors.primary, fontWeight: '700' }]}>
                {saving ? 'Saving...' : 'Apply'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {layout.fit === 'cover'
              ? 'Drag the cover or pick a position to choose which section shows.'
              : 'Showing full cover without cropping edges.'}
          </Text>

          {/* Live Banner Framing Preview */}
          <View
            style={[
              styles.previewFrame,
              {
                width: previewWidth,
                height: PREVIEW_HEIGHT,
                borderColor: colors.borderLight,
              },
            ]}
            {...panResponder.panHandlers}
          >
            <ProfileCoverMedia
              uri={uri}
              overrideLayout={layout}
              style={StyleSheet.absoluteFill}
              paused={!visible}
              loop
              onMediaDimensions={setMediaDims}
              accessibilityLabel="Cover layout preview"
            />

            {/* Bottom readability gradient matching ProfileScreen */}
            <View style={styles.previewFade} pointerEvents="none">
              <Svg width="100%" height="100%" preserveAspectRatio="none">
                <Defs>
                  <LinearGradient id={`coverModalFade-${isDark ? 'd' : 'l'}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor="#0B0918" stopOpacity="0" />
                    <Stop offset="0.65" stopColor="#0B0918" stopOpacity="0.52" />
                    <Stop offset="1" stopColor={colors.background} stopOpacity="0.96" />
                  </LinearGradient>
                </Defs>
                <Rect
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  fill={`url(#coverModalFade-${isDark ? 'd' : 'l'})`}
                />
              </Svg>
            </View>

            {/* Ghost avatar/name guide so users can frame around the profile overlay */}
            <View style={styles.guideOverlay} pointerEvents="none">
              <View style={[styles.guideAvatar, { borderColor: 'rgba(255,255,255,0.45)' }]} />
              <View style={styles.guideTextWrap}>
                <Text style={styles.guideName} numberOfLines={1}>
                  {displayName}
                </Text>
                <Text style={styles.guideHint}>Header overlay guide</Text>
              </View>
            </View>

            {layout.fit === 'cover' ? (
              <View style={styles.dragPill} pointerEvents="none">
                <Ionicons name="move-outline" size={14} color="#FFFFFF" />
                <Text style={styles.dragPillText}>Drag to reposition</Text>
              </View>
            ) : null}
          </View>

          {/* Layout section chips */}
          <View style={styles.presetsRow}>
            {presets.map((preset) => {
              const active = preset.isActive(layout);
              return (
                <TouchableOpacity
                  key={preset.key}
                  style={[
                    styles.presetChip,
                    {
                      backgroundColor: active ? colors.primary : colors.inputBackground,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => setLayout((prev) => preset.apply(prev))}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={preset.icon}
                    size={15}
                    color={active ? colors.white : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.presetLabel,
                      { color: active ? colors.white : colors.text },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  headerTitle: {
    fontSize: FontSize.md + 1,
    fontWeight: '700',
  },
  headerAction: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: FontSize.xs + 1,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  previewFrame: {
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    backgroundColor: '#130D2E',
    borderWidth: 1,
    alignSelf: 'center',
    position: 'relative',
  },
  previewFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
  },
  guideOverlay: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    bottom: Spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm + 2,
  },
  guideAvatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  guideTextWrap: {
    flex: 1,
    paddingBottom: 6,
  },
  guideName: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  guideHint: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  dragPill: {
    position: 'absolute',
    top: Spacing.sm,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(11, 9, 24, 0.58)',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  dragPillText: {
    color: '#FFFFFF',
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  presetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  presetChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  presetLabel: {
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
});
