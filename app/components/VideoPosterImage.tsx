import React from 'react';
import { View, ActivityIndicator, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageContentFit } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useVideoPoster } from '../hooks/useVideoPoster';

type VideoPosterImageProps = {
  videoUrl: string;
  videoThumbnailUrl?: string | null;
  style?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  recyclingKey?: string;
};

/** Still frame extracted from the video — not the post's image_url. */
export function VideoPosterImage({
  videoUrl,
  videoThumbnailUrl,
  style,
  contentFit = 'cover',
  recyclingKey,
}: VideoPosterImageProps) {
  const { posterUri, loading } = useVideoPoster(videoUrl, videoThumbnailUrl);

  if (posterUri) {
    return (
      <Image
        source={{ uri: posterUri }}
        style={style}
        contentFit={contentFit}
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey ?? videoUrl}
        transition={0}
      />
    );
  }

  return (
    <View style={[styles.fallback, style]}>
      {loading ? (
        <ActivityIndicator size="small" color="rgba(255,255,255,0.55)" />
      ) : (
        <Ionicons name="videocam-outline" size={28} color="rgba(255,255,255,0.35)" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111',
  },
});
