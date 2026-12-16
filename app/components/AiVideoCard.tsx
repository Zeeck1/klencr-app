import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Linking,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { Video, ResizeMode } from '../lib/expoAvCompat';
import { Ionicons } from '@expo/vector-icons';
import { getLinkDisplayMeta } from '../lib/parseAiResponseLinks';
import {
  getVideoPlatformLabel,
  getVideoPosterUrl,
  isDirectVideoFile,
} from '../lib/classifyMediaUrl';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

type AiVideoCardProps = {
  url: string;
  label?: string;
  isDark: boolean;
  colors: ThemeColors;
};

export function AiVideoCard({ url, label, isDark, colors }: AiVideoCardProps) {
  const videoRef = useRef<Video>(null);
  const meta = useMemo(() => getLinkDisplayMeta(url, label), [url, label]);
  const posterUrl = useMemo(() => getVideoPosterUrl(url), [url]);
  const platform = useMemo(() => getVideoPlatformLabel(url), [url]);
  const directFile = useMemo(() => isDirectVideoFile(url), [url]);
  const displayPlatform = platform.toLowerCase().includes('tiktok') ? 'Video' : platform;
  const title = label?.trim() || meta.title;

  const [posterLoading, setPosterLoading] = useState(Boolean(posterUrl));
  const [posterFailed, setPosterFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);

  const openExternal = useCallback(async () => {
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        Alert.alert('Cannot open video', 'This link is not supported on your device.');
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert('Cannot open video', 'Please try again or copy the URL manually.');
    }
  }, [url]);

  const handlePress = useCallback(async () => {
    if (directFile) {
      if (playing) {
        await videoRef.current?.pauseAsync();
        setPlaying(false);
        return;
      }
      setVideoLoading(true);
      setPlaying(true);
      await videoRef.current?.playAsync();
      return;
    }
    await openExternal();
  }, [directFile, openExternal, playing]);

  const showPoster = Boolean(posterUrl) && !posterFailed && !playing;

  return (
    <Pressable
      onPress={() => void handlePress()}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surface,
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.borderLight,
          opacity: pressed ? 0.94 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={directFile ? `Play video: ${title}` : `Open video: ${title}`}
    >
      <View style={[styles.mediaWrap, { backgroundColor: isDark ? '#0A0A0F' : '#111118' }]}>
        {directFile && playing ? (
          <Video
            ref={videoRef}
            source={{ uri: url }}
            style={styles.player}
            resizeMode={ResizeMode.CONTAIN}
            useNativeControls
            shouldPlay
            onLoad={() => setVideoLoading(false)}
            onError={() => {
              setVideoLoading(false);
              setPlaying(false);
              void openExternal();
            }}
          />
        ) : null}

        {showPoster ? (
          <Image
            source={{ uri: posterUrl! }}
            style={styles.poster}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={200}
            onLoadStart={() => setPosterLoading(true)}
            onLoad={() => setPosterLoading(false)}
            onError={() => {
              setPosterLoading(false);
              setPosterFailed(true);
            }}
          />
        ) : null}

        {!playing && (!showPoster || posterFailed) ? (
          <View style={styles.posterFallback}>
            <Ionicons name="film-outline" size={42} color={isDark ? 'rgba(255,255,255,0.35)' : colors.textTertiary} />
          </View>
        ) : null}

        {(posterLoading && showPoster) || videoLoading ? (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color="#fff" />
          </View>
        ) : null}

        {!playing ? (
          <>
            <View style={styles.overlay} pointerEvents="none" />
            <View style={styles.playWrap} pointerEvents="none">
              <View style={styles.playCircle}>
                <Ionicons name={directFile ? 'play' : 'open-outline'} size={28} color="#111" />
              </View>
            </View>
          </>
        ) : null}

        {!playing ? (
          <View style={styles.footerOverlay} pointerEvents="none">
            <View style={styles.platformBadge}>
              <Ionicons name="videocam" size={12} color="#fff" />
              <Text style={styles.platformText}>{displayPlatform}</Text>
            </View>
            <Text style={styles.title} numberOfLines={2}>
              {title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {directFile ? 'Tap to play' : 'Tap to watch'}
            </Text>
          </View>
        ) : null}

        {!playing && !directFile ? (
          <View style={[styles.openFab, { backgroundColor: 'rgba(0,0,0,0.55)' }]}>
            <Ionicons name="open-outline" size={16} color="#fff" />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '72%',
    maxWidth: 260,
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    marginTop: Spacing.sm,
    overflow: 'hidden',
  },
  mediaWrap: {
    width: '100%',
    minHeight: 220,
    maxHeight: 360,
    aspectRatio: 9 / 14,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  poster: {
    ...StyleSheet.absoluteFill,
  },
  posterFallback: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  player: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  playWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 4,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  footerOverlay: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    bottom: Spacing.sm + 2,
    gap: 4,
  },
  platformBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  platformText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  title: {
    color: '#fff',
    fontSize: FontSize.md,
    fontWeight: '700',
    lineHeight: 20,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: FontSize.xs,
    fontWeight: '500',
  },
  openFab: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
