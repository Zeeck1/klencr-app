import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  Modal,
  StatusBar,
  TouchableOpacity,
} from 'react-native';
import { Image } from 'expo-image';
import { Video, ResizeMode } from '../lib/expoAvCompat';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoPosterImage } from './VideoPosterImage';
import { CachedImageViewer, makeImageViewerHeader } from './ImageViewerSafeHeader';
import * as Clipboard from 'expo-clipboard';
import { showCopiedToast } from '../lib/copyToast';
import { formatVideoDuration } from '../lib/videoUpload';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { chatMessageTextStyle } from '../lib/multilingualText';
import type { ThemeColors } from '../constants/theme';
import type { AIAttachment } from '../types/aiStudio';

type UserMessageBubbleProps = {
  userText: string;
  attachments: AIAttachment[];
  isDark: boolean;
  colors: ThemeColors;
  onEdit?: () => void;
};

export function UserMessageBubble({
  userText,
  attachments,
  isDark,
  colors,
  onEdit,
}: UserMessageBubbleProps) {
  const insets = useSafeAreaInsets();
  const fullVideoRef = useRef<Video>(null);
  const [hovered, setHovered] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [videoViewerOpen, setVideoViewerOpen] = useState(false);

  const userBubbleBg = isDark ? '#2A2A2A' : '#E8E8ED';
  const userTextColor = isDark ? '#FFFFFF' : '#1C1C1E';
  const fileIconColor = isDark ? 'rgba(255,255,255,0.82)' : 'rgba(60,60,67,0.72)';
  const filePillBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.05)';
  const filePillBorder = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.07)';
  const actionIconColor = isDark ? 'rgba(255,255,255,0.72)' : colors.textSecondary;
  const actionBg = isDark ? 'rgba(255,255,255,0.08)' : colors.surface;
  const actionBorder = isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight;

  const hasImage = attachments.some((a) => a.type === 'image');
  const hasVideo = attachments.some((a) => a.type === 'video');
  const imageAtt = attachments.find((a) => a.type === 'image');
  const videoAtt = attachments.find((a) => a.type === 'video');
  const fileAtts = attachments.filter((a) => a.type === 'file' || a.type === 'audio');
  const canCopy = userText.trim().length > 0;

  const imageUri = imageAtt?.uploadedUrl ?? imageAtt?.uri ?? null;

  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setImageViewerOpen(false)),
    [],
  );

  const closeVideoViewer = useCallback(async () => {
    try {
      await fullVideoRef.current?.pauseAsync();
    } catch {
      /* ignore */
    }
    setVideoViewerOpen(false);
  }, []);

  const showActions =
    Platform.OS === 'web'
      ? hovered && (canCopy || Boolean(onEdit))
      : actionsOpen;

  const copyMessage = useCallback(async () => {
    if (!canCopy) return;
    await Clipboard.setStringAsync(userText);
    showCopiedToast('Message copied');
  }, [canCopy, userText]);

  const userMessageTextStyle = useMemo(
    () => chatMessageTextStyle([styles.text, { color: userTextColor }]),
    [userTextColor],
  );

  const mediaFrameBorder = isDark ? 'rgba(255,255,255,0.1)' : colors.borderLight;
  const mediaFrameBg = isDark ? '#121214' : '#F3F4F8';
  const hasCaption = userText.length > 0;
  const imageOnly =
    hasImage && !hasVideo && !hasCaption && fileAtts.length === 0;

  const webHoverProps =
    Platform.OS === 'web'
      ? {
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
      }
      : undefined;

  const actionButtons = (
    <View style={styles.actions}>
      {canCopy ? (
        <Pressable
          onPress={() => void copyMessage()}
          style={({ pressed }) => [
            styles.actionBtn,
            { backgroundColor: actionBg, borderColor: actionBorder, opacity: pressed ? 0.82 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Copy message"
          hitSlop={8}
        >
          <Ionicons name="copy-outline" size={16} color={actionIconColor} />
        </Pressable>
      ) : null}
      {onEdit ? (
        <Pressable
          onPress={onEdit}
          style={({ pressed }) => [
            styles.actionBtn,
            { backgroundColor: actionBg, borderColor: actionBorder, opacity: pressed ? 0.82 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Edit message"
          hitSlop={8}
        >
          <Ionicons name="create-outline" size={16} color={actionIconColor} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.block} {...(webHoverProps ?? {})}>
      <Pressable
        style={styles.row}
        onPress={Platform.OS === 'web' ? undefined : () => setActionsOpen((v) => !v)}
        accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
        accessibilityLabel={Platform.OS === 'web' ? undefined : 'Show message actions'}
      >
        {showActions ? actionButtons : null}

        <View
          style={[
            styles.bubble,
            { backgroundColor: imageOnly ? 'transparent' : userBubbleBg },
            imageOnly ? styles.bubbleImageOnly : hasImage || hasVideo ? styles.bubbleWithMedia : null,
          ]}
        >
          {hasImage && imageAtt && imageUri ? (
            <Pressable
              onPress={() => setImageViewerOpen(true)}
              style={[styles.mediaFrame, hasCaption ? styles.mediaFrameWithCaption : null]}
              accessibilityRole="button"
              accessibilityLabel="View full photo"
            >
              <Image
                source={{ uri: imageUri }}
                style={styles.mediaFill}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            </Pressable>
          ) : null}

          {hasVideo && videoAtt ? (
            <Pressable
              onPress={() => setVideoViewerOpen(true)}
              style={[
                styles.mediaFrame,
                { backgroundColor: mediaFrameBg, borderColor: mediaFrameBorder },
                hasCaption ? styles.mediaFrameWithCaption : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="View full video"
            >
              <VideoPosterImage
                videoUrl={videoAtt.uri}
                style={styles.mediaFill}
                recyclingKey={videoAtt.uri}
              />
              <View style={styles.scrim} pointerEvents="none" />
              <View style={styles.videoPlayCenter} pointerEvents="none">
                <View style={[styles.playBtn, { backgroundColor: colors.primary }]}>
                  <Ionicons name="play" size={18} color="#fff" style={styles.playIcon} />
                </View>
              </View>
              {videoAtt.durationSec != null ? (
                <View style={styles.durationBadge} pointerEvents="none">
                  <Text style={styles.durationText}>{formatVideoDuration(videoAtt.durationSec)}</Text>
                </View>
              ) : null}
              <View
                style={[styles.typeBadge, { backgroundColor: `${colors.primary}${isDark ? 'CC' : 'E6'}` }]}
                pointerEvents="none"
              >
                <Ionicons name="videocam" size={11} color="#fff" />
                <Text style={styles.typeBadgeText}>Video</Text>
              </View>
              <View style={styles.expandHint} pointerEvents="none">
                <Ionicons name="expand-outline" size={14} color="#fff" />
              </View>
            </Pressable>
          ) : null}

          {fileAtts.map((att, i) => (
            <View
              key={`${att.uri}-${i}`}
              style={[styles.filePill, { backgroundColor: filePillBg, borderColor: filePillBorder }]}
            >
              <Ionicons
                name={att.type === 'audio' ? 'mic-outline' : 'document-outline'}
                size={13}
                color={fileIconColor}
              />
              <Text style={[styles.fileName, { color: fileIconColor }]} numberOfLines={1}>
                {att.type === 'audio'
                  ? `Audio (${Math.round((att.durationMs ?? 0) / 1000)}s)`
                  : att.name}
              </Text>
            </View>
          ))}

          {userText.length > 0 ? (
            <Text style={[userMessageTextStyle, hasImage || hasVideo ? styles.captionText : null]}>
              {userText}
            </Text>
          ) : null}
        </View>
      </Pressable>

      {imageUri ? (
        <CachedImageViewer
          visible={imageViewerOpen}
          uri={imageUri}
          onRequestClose={() => setImageViewerOpen(false)}
          HeaderComponent={ImageViewerHeader}
        />
      ) : null}

      {hasVideo && videoAtt ? (
        <Modal
          visible={videoViewerOpen}
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => void closeVideoViewer()}
        >
          {Platform.OS === 'android' ? (
            <StatusBar backgroundColor="#000" barStyle="light-content" translucent />
          ) : null}
          <View style={styles.videoViewerRoot}>
            <Video
              ref={fullVideoRef}
              source={{ uri: videoAtt.uri }}
              style={styles.videoViewerPlayer}
              resizeMode={ResizeMode.CONTAIN}
              useNativeControls
              shouldPlay
              isLooping={false}
            />
            <TouchableOpacity
              onPress={() => void closeVideoViewer()}
              hitSlop={{ top: 16, left: 16, bottom: 16, right: 16 }}
              style={[styles.videoViewerClose, { top: insets.top + 8 }]}
              accessibilityRole="button"
              accessibilityLabel="Close video"
            >
              <Ionicons name="close" size={22} color="#FFF" />
            </TouchableOpacity>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    alignItems: 'flex-end',
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    maxWidth: '100%',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 8,
  },
  actionBtn: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: 26,
    paddingHorizontal: Spacing.md + 6,
    paddingVertical: Spacing.sm + 6,
  },
  bubbleWithMedia: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    overflow: 'hidden',
  },
  bubbleImageOnly: {
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  mediaFrame: {
    width: 132,
    height: 176,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  mediaFrameWithCaption: {
    marginBottom: Spacing.sm,
  },
  mediaFill: {
    width: '100%',
    height: '100%',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  videoPlayCenter: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: {
    marginLeft: 2,
  },
  durationBadge: {
    position: 'absolute',
    left: Spacing.sm,
    bottom: Spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  durationText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  typeBadge: {
    position: 'absolute',
    left: Spacing.sm,
    top: Spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  typeBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  expandHint: {
    position: 'absolute',
    right: Spacing.sm,
    bottom: Spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionText: {
    paddingHorizontal: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  filePill: {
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
  fileName: {
    fontSize: FontSize.xs,
    flexShrink: 1,
  },
  text: {
    fontSize: FontSize.md,
    fontWeight: '400',
  },
  videoViewerRoot: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
  },
  videoViewerPlayer: {
    width: '100%',
    height: '100%',
  },
  videoViewerClose: {
    position: 'absolute',
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00000077',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
