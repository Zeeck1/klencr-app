import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Modal,
  StatusBar,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Video, ResizeMode, type AVPlaybackStatus } from '../lib/expoAvCompat';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AIAttachment } from '../types/aiStudio';
import { formatVideoDuration } from '../lib/videoUpload';
import { CachedImageViewer, makeImageViewerHeader } from './ImageViewerSafeHeader';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiStudioComposerMediaPreviewProps = {
  attachment: AIAttachment;
  isDark: boolean;
  colors: ThemeColors;
  onRemove: () => void;
  uploading?: boolean;
};

export function AiStudioComposerMediaPreview({
  attachment,
  isDark,
  colors,
  onRemove,
  uploading = false,
}: AiStudioComposerMediaPreviewProps) {
  const insets = useSafeAreaInsets();
  const fullVideoRef = useRef<Video>(null);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [videoViewerOpen, setVideoViewerOpen] = useState(false);
  const [posterLoading, setPosterLoading] = useState(attachment.type === 'video');

  const isVideo = attachment.type === 'video';
  const frameBorder = isDark ? 'rgba(255,255,255,0.1)' : colors.borderLight;
  const frameBg = isDark ? '#121214' : '#F3F4F8';

  const ImageViewerHeader = useMemo(
    () => makeImageViewerHeader(() => setImageViewerOpen(false)),
    [],
  );

  const openFullView = useCallback(() => {
    if (uploading) return;
    if (isVideo) {
      setVideoViewerOpen(true);
    } else {
      setImageViewerOpen(true);
    }
  }, [isVideo, uploading]);

  const closeVideoViewer = useCallback(async () => {
    try {
      await fullVideoRef.current?.pauseAsync();
    } catch {
      /* ignore */
    }
    setVideoViewerOpen(false);
  }, []);

  const onPosterStatus = useCallback((status: AVPlaybackStatus) => {
    if (status.isLoaded) setPosterLoading(false);
  }, []);

  return (
    <>
      <View style={styles.wrap}>
        <Pressable
          onPress={openFullView}
          disabled={uploading}
          style={[styles.frame, { backgroundColor: frameBg, borderColor: frameBorder }]}
          accessibilityRole="button"
          accessibilityLabel={isVideo ? 'View full video' : 'View full photo'}
        >
          {isVideo ? (
            <>
              <Video
                source={{ uri: attachment.uri }}
                style={StyleSheet.absoluteFill}
                resizeMode={ResizeMode.COVER}
                isMuted
                shouldPlay={false}
                onPlaybackStatusUpdate={onPosterStatus}
              />
              <View style={styles.scrim} pointerEvents="none" />
              {posterLoading ? (
                <View style={styles.center}>
                  <ActivityIndicator color="#fff" />
                </View>
              ) : (
                <View style={styles.center} pointerEvents="none">
                  <View style={[styles.playBtn, { backgroundColor: colors.primary }]}>
                    <Ionicons name="play" size={22} color="#fff" style={styles.playIcon} />
                  </View>
                </View>
              )}
              {attachment.durationSec != null ? (
                <View style={styles.durationBadge} pointerEvents="none">
                  <Text style={styles.durationText}>{formatVideoDuration(attachment.durationSec)}</Text>
                </View>
              ) : null}
              <View
                style={[styles.typeBadge, { backgroundColor: `${colors.primary}${isDark ? 'CC' : 'E6'}` }]}
                pointerEvents="none"
              >
                <Ionicons name="videocam" size={11} color="#fff" />
                <Text style={styles.typeBadgeText}>Video</Text>
              </View>
            </>
          ) : (
            <>
              <Image
                source={{ uri: attachment.uri }}
                style={styles.mediaFill}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
              <View
                style={[styles.typeBadge, { backgroundColor: `${colors.primary}${isDark ? 'CC' : 'E6'}` }]}
                pointerEvents="none"
              >
                <Ionicons name="image" size={11} color="#fff" />
                <Text style={styles.typeBadgeText}>Photo</Text>
              </View>
            </>
          )}

          {!uploading ? (
            <View style={styles.expandHint} pointerEvents="none">
              <Ionicons name="expand-outline" size={14} color="#fff" />
            </View>
          ) : null}

          {uploading ? (
            <View style={styles.uploadOverlay}>
              <ActivityIndicator color="#fff" size="small" />
              <Text style={styles.uploadText}>Uploading…</Text>
            </View>
          ) : null}
        </Pressable>

        <TouchableOpacity
          style={[styles.removeBtn, { backgroundColor: isDark ? '#2C2C2E' : '#fff', borderColor: frameBorder }]}
          onPress={onRemove}
          disabled={uploading}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${isVideo ? 'video' : 'photo'}`}
        >
          <Ionicons name="close" size={16} color={isDark ? '#fff' : colors.text} />
        </TouchableOpacity>
      </View>

      {!isVideo ? (
        <CachedImageViewer
          visible={imageViewerOpen}
          uri={attachment.uri}
          onRequestClose={() => setImageViewerOpen(false)}
          HeaderComponent={ImageViewerHeader}
        />
      ) : (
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
              source={{ uri: attachment.uri }}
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
      )}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    marginBottom: Spacing.sm,
  },
  frame: {
    width: '100%',
    height: 148,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  mediaFill: {
    width: '100%',
    height: '100%',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  playIcon: {
    marginLeft: 3,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  uploadOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  uploadText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  removeBtn: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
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
