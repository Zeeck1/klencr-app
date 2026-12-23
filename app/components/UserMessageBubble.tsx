import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { VideoPosterImage } from './VideoPosterImage';
import { CachedImageViewer, makeImageViewerHeader } from './ImageViewerSafeHeader';
import { useSmartFeedFullViewOverlay } from '../contexts/SmartFeedFullViewOverlayContext';
import { setSmartFeedHeroRect } from '../contexts/SmartFeedVideoActiveContext';
import { useAuth } from '../contexts/AuthContext';
import * as Clipboard from 'expo-clipboard';
import { showCopiedToast } from '../lib/copyToast';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import { chatMessageTextStyle } from '../lib/multilingualText';
import type { ThemeColors } from '../constants/theme';
import type { QuestionWithAnswers } from '../types/database';
import type { AIAttachment, AIStudioSharedPost } from '../types/aiStudio';

type UserMessageBubbleProps = {
  userText: string;
  attachments: AIAttachment[];
  sharedPost?: AIStudioSharedPost;
  isDark: boolean;
  colors: ThemeColors;
  onEdit?: () => void;
};

export function UserMessageBubble({
  userText,
  attachments,
  sharedPost,
  isDark,
  colors,
  onEdit,
}: UserMessageBubbleProps) {
  const { user } = useAuth();
  const { isFullViewOpen, openFullViewVideo } = useSmartFeedFullViewOverlay();
  const [hovered, setHovered] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [hideInlineImage, setHideInlineImage] = useState(false);
  const [imageAspect, setImageAspect] = useState<number | undefined>(undefined);
  const mediaFrameRef = useRef<React.ComponentRef<typeof View>>(null);

  const userBubbleBg = isDark ? '#2A2A2A' : '#E8E8ED';
  const userTextColor = isDark ? '#FFFFFF' : '#1C1C1E';
  const fileIconColor = isDark ? 'rgba(255,255,255,0.82)' : 'rgba(60,60,67,0.72)';
  const filePillBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.05)';
  const filePillBorder = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.07)';
  const actionIconColor = isDark ? 'rgba(255,255,255,0.72)' : colors.textSecondary;
  const actionBg = isDark ? 'rgba(255,255,255,0.08)' : colors.surface;
  const actionBorder = isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight;

  const imageAtt = attachments.find((a) => a.type === 'image');
  const videoAtt = attachments.find((a) => a.type === 'video');
  const fileAtts = attachments.filter((a) => a.type === 'file' || a.type === 'audio');

  const videoUri = videoAtt?.uploadedUrl ?? videoAtt?.uri ?? sharedPost?.videoUrl ?? null;
  const imageUri =
    imageAtt?.uploadedUrl ??
    imageAtt?.uri ??
    (!videoUri ? sharedPost?.imageUrl ?? null : null);
  const videoThumbUri =
    videoAtt?.thumbnailUrl ??
    sharedPost?.videoThumbnailUrl ??
    (videoUri ? sharedPost?.imageUrl ?? null : null);
  const videoDurationSec = videoAtt?.durationSec ?? sharedPost?.videoDurationSec ?? null;
  const hasVideo = Boolean(videoUri);
  const hasImage = Boolean(imageUri) && !hasVideo;

  const sharedCaption = sharedPost?.caption?.trim() ?? '';
  const displayUserText =
    sharedCaption && userText.trim() === sharedCaption ? '' : userText;
  const copyPayload = [sharedCaption, displayUserText.trim()].filter(Boolean).join('\n\n');
  const canCopy = copyPayload.length > 0;

  const mediaHeroId = useMemo(
    () =>
      imageAtt?.sourcePostId ??
      videoAtt?.sourcePostId ??
      sharedPost?.postId ??
      `thread-media-${imageUri ?? videoUri ?? 'item'}`,
    [imageAtt?.sourcePostId, imageUri, sharedPost?.postId, videoAtt?.sourcePostId, videoUri],
  );

  const measureMediaRect = useCallback(() => {
    if (!mediaFrameRef.current?.measureInWindow) return;
    mediaFrameRef.current.measureInWindow((x, y, w, h) => {
      if (w > 20 && h > 20) {
        setSmartFeedHeroRect(mediaHeroId, {
          x,
          y,
          width: w,
          height: h,
          borderRadius: BorderRadius.lg,
        });
      }
    });
  }, [mediaHeroId]);

  const ImageViewerHeader = useMemo(
    () =>
      makeImageViewerHeader(() => {
        setHideInlineImage(false);
        setImageViewerOpen(false);
      }),
    [],
  );

  const openImageFullView = useCallback(() => {
    if (!imageUri) return;
    if (mediaFrameRef.current?.measureInWindow) {
      mediaFrameRef.current.measureInWindow((x, y, w, h) => {
        if (w > 20 && h > 20) {
          setSmartFeedHeroRect(mediaHeroId, {
            x,
            y,
            width: w,
            height: h,
            borderRadius: BorderRadius.lg,
          });
        }
        setImageViewerOpen(true);
      });
      return;
    }
    setImageViewerOpen(true);
  }, [imageUri, mediaHeroId]);

  const openVideoFullView = useCallback(() => {
    if (!videoUri) return;
    const videoPost: QuestionWithAnswers = {
      id: mediaHeroId,
      user_id: user?.id ?? 'thread-user',
      question_text: userText,
      image_url: null,
      video_url: videoUri,
      video_thumbnail_url: videoThumbUri,
      video_duration_sec: videoDurationSec,
      is_published: true,
      is_surprised: false,
      created_at: new Date().toISOString(),
      ai_answers: [],
      reaction_counts: { funny: 0, smart: 0, god: 0 },
      comment_count: 0,
      user: {
        id: user?.id ?? 'thread-user',
        display_name: sharedPost?.authorName ?? user?.display_name ?? 'You',
        avatar_url: sharedPost?.authorAvatarUrl ?? user?.avatar_url ?? null,
        is_premium: false,
      },
    };
    if (mediaFrameRef.current?.measureInWindow) {
      mediaFrameRef.current.measureInWindow((x, y, w, h) => {
        if (w > 20 && h > 20) {
          setSmartFeedHeroRect(mediaHeroId, {
            x,
            y,
            width: w,
            height: h,
            borderRadius: BorderRadius.lg,
          });
        }
        openFullViewVideo(videoPost, 0, { keepPlayingOnClose: false });
      });
      return;
    }
    openFullViewVideo(videoPost, 0, { keepPlayingOnClose: false });
  }, [
    mediaHeroId,
    openFullViewVideo,
    sharedPost?.authorAvatarUrl,
    sharedPost?.authorName,
    user?.avatar_url,
    user?.display_name,
    user?.id,
    userText,
    videoDurationSec,
    videoThumbUri,
    videoUri,
  ]);

  const showActions =
    Platform.OS === 'web'
      ? hovered && (canCopy || Boolean(onEdit))
      : actionsOpen;

  const copyMessage = useCallback(async () => {
    if (!canCopy) return;
    await Clipboard.setStringAsync(copyPayload);
    showCopiedToast('Message copied');
  }, [canCopy, copyPayload]);

  const userMessageTextStyle = useMemo(
    () => chatMessageTextStyle([styles.text, { color: userTextColor }]),
    [userTextColor],
  );

  const mediaFrameBorder = isDark ? 'rgba(255,255,255,0.1)' : colors.borderLight;
  const mediaFrameBg = isDark ? '#121214' : '#F3F4F8';
  const sharedCardBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.055)';
  const sharedCardBorder = isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.09)';
  const sharedMetaColor = isDark ? 'rgba(255,255,255,0.68)' : 'rgba(60,60,67,0.72)';
  const hasCaption = displayUserText.length > 0 || sharedCaption.length > 0;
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
          {hasImage && imageUri ? (
            <View
              ref={mediaFrameRef}
              onLayout={measureMediaRect}
              collapsable={false}
              style={{ opacity: hideInlineImage ? 0 : 1 }}
            >
              <Pressable
                onPressIn={measureMediaRect}
                onPress={openImageFullView}
                style={[styles.mediaFrame, hasCaption ? styles.mediaFrameWithCaption : null]}
                accessibilityRole="button"
                accessibilityLabel="View full photo"
              >
                <Image
                  source={{ uri: imageUri }}
                  style={styles.mediaFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  onLoad={(ev) => {
                    const w = ev.source?.width;
                    const h = ev.source?.height;
                    if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
                      setImageAspect(w / h);
                    }
                  }}
                />
              </Pressable>
            </View>
          ) : null}

          {hasVideo && videoUri ? (
            <View
              ref={mediaFrameRef}
              onLayout={measureMediaRect}
              collapsable={false}
              style={{ opacity: isFullViewOpen ? 0.99 : 1 }}
            >
              <Pressable
                onPressIn={measureMediaRect}
                onPress={openVideoFullView}
                style={[
                  styles.mediaFrame,
                  { backgroundColor: mediaFrameBg, borderColor: mediaFrameBorder },
                  hasCaption ? styles.mediaFrameWithCaption : null,
                ]}
                accessibilityRole="button"
                accessibilityLabel="View full video"
              >
                <VideoPosterImage
                  videoUrl={videoUri}
                  videoThumbnailUrl={videoThumbUri}
                  style={styles.mediaFill}
                  recyclingKey={videoUri}
                />
                <View style={styles.videoPlayCenter} pointerEvents="none">
                  <View style={styles.simplePlayBtn}>
                    <Ionicons name="play" size={20} color="#FFFFFF" style={styles.playIcon} />
                  </View>
                </View>
              </Pressable>
            </View>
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

          {sharedCaption.length > 0 ? (
            <View
              style={[
                styles.sharedQuoteCard,
                {
                  backgroundColor: sharedCardBg,
                  borderColor: sharedCardBorder,
                  borderLeftColor: colors.primary,
                },
                displayUserText.length > 0 ? styles.sharedQuoteCardSpaced : null,
              ]}
            >
              <View style={styles.sharedQuoteHeader}>
                <Text style={[styles.sharedQuoteAuthor, { color: sharedMetaColor }]} numberOfLines={1}>
                  {sharedPost?.authorName ? `Shared from ${sharedPost.authorName}` : 'Shared Smart Feed post'}
                </Text>
              </View>
              <Text style={[styles.sharedQuoteBody, { color: userTextColor }]}>
                {sharedCaption}
              </Text>
            </View>
          ) : null}

          {displayUserText.length > 0 ? (
            <Text style={[userMessageTextStyle, hasImage || hasVideo ? styles.captionText : null]}>
              {displayUserText}
            </Text>
          ) : null}
        </View>
      </Pressable>

      {imageUri ? (
        <CachedImageViewer
          visible={imageViewerOpen}
          uri={imageUri}
          postId={mediaHeroId}
          initialAspectRatio={imageAspect}
          onViewerShown={() => setHideInlineImage(true)}
          onBeforeClose={() => setHideInlineImage(false)}
          onRequestClose={() => {
            setHideInlineImage(false);
            setImageViewerOpen(false);
          }}
          HeaderComponent={ImageViewerHeader}
        />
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
  videoPlayCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  simplePlayBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: {
    marginLeft: 2,
  },
  captionText: {
    paddingHorizontal: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  sharedQuoteCard: {
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 3,
    minWidth: 160,
  },
  sharedQuoteCardSpaced: {
    marginBottom: Spacing.xs + 2,
  },
  sharedQuoteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  sharedQuoteAuthor: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    flexShrink: 1,
  },
  sharedQuoteBody: {
    fontSize: FontSize.sm,
    lineHeight: 19,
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
