import React, { useState, useEffect, useMemo } from 'react';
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
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  updateProfile,
  uploadProfileBackgroundImage,
  uploadProfileBackgroundVideo,
  removeProfileBackgroundFromStorage,
  uploadUserAvatarImage,
  uploadUserAvatarVideo,
  removeUserAvatarsFromStorage,
} from '../lib/api';
import { ProfileCoverMedia } from '../lib/profileCoverMedia';
import { ProfileCoverLayoutModal } from '../components/ProfileCoverLayoutModal';
import { supabase } from '../lib/supabase';
import { Spacing, FontSize, BorderRadius } from '../constants/theme';
import { Ionicons } from '@expo/vector-icons';

const COVER_PREVIEW_HEIGHT = 140;
const AVATAR_PREVIEW_SIZE = 96;
const PROFILE_LIVE_VIDEO_MAX_DURATION_SEC = 4;
const TAG_SLOTS = 3;
const BIO_MAX = 200;
const TAG_MAX = 30;

const TAG_PLACEHOLDERS = ['Singer', 'IT Technician', 'Composer'];

export function EditProfileScreen() {
  const isFocused = useIsFocused();
  const { user, refreshUser } = useAuth();
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [tags, setTags] = useState<string[]>(() => {
    const initial = [...(user?.tags ?? [])];
    while (initial.length < TAG_SLOTS) initial.push('');
    return initial.slice(0, TAG_SLOTS);
  });
  const [saving, setSaving] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [layoutModalVisible, setLayoutModalVisible] = useState(false);
  const [layoutModalUri, setLayoutModalUri] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.display_name);
    setBio(user.bio ?? '');
    const next = [...(user.tags ?? [])];
    while (next.length < TAG_SLOTS) next.push('');
    setTags(next.slice(0, TAG_SLOTS));
  }, [user?.id, user?.display_name, user?.bio, user?.tags]);

  const backgroundUrl = user?.background_avatar_url ?? null;
  const avatarUrl = user?.avatar_url ?? null;

  const tagsCleaned = useMemo(
    () => tags.map((t) => t.trim()).filter((t) => t.length > 0).slice(0, TAG_SLOTS),
    [tags],
  );

  if (!user) return null;

  const handleSave = async () => {
    if (!displayName.trim()) {
      Alert.alert('Display name required', 'Please enter a display name.');
      return;
    }
    setSaving(true);
    try {
      await updateProfile({
        display_name: displayName.trim(),
        bio: bio.trim(),
        tags: tagsCleaned,
      });
      await refreshUser();
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      Alert.alert('Error', message);
    } finally {
      setSaving(false);
    }
  };

  const LIVE_PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
    // Disable built-in cropper so iOS preserves Live Photo `pairedVideoAsset` clips intact,
    // and enable network download so iCloud-offloaded Live Photos export their paired video.
    mediaTypes: ['images', 'livePhotos', 'videos'],
    allowsEditing: false,
    videoMaxDuration: PROFILE_LIVE_VIDEO_MAX_DURATION_SEC,
    quality: 0.85,
    shouldDownloadFromNetwork: true,
  };

  const resolveLiveOrVideoUri = (asset: ImagePicker.ImagePickerAsset): string | null =>
    asset.pairedVideoAsset?.uri ??
    (asset.type === 'video' || asset.type === 'pairedVideo' ? asset.uri : null);

  const isWithinMaxVideoDuration = (
    asset: ImagePicker.ImagePickerAsset,
    liveOrVideoUri: string | null,
  ): boolean => {
    if (!liveOrVideoUri) return true;
    const durationMs = asset.pairedVideoAsset?.duration ?? asset.duration ?? 0;
    const durationSec = durationMs > 0 ? durationMs / 1000 : 0;
    if (durationSec > PROFILE_LIVE_VIDEO_MAX_DURATION_SEC + 0.25) {
      Alert.alert(
        'Video too long',
        `Profile videos must be ${PROFILE_LIVE_VIDEO_MAX_DURATION_SEC} seconds or less.`,
      );
      return false;
    }
    return true;
  };

  const pickAvatar = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Allow photo library access to set a profile picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync(LIVE_PICKER_OPTIONS);
    const asset = result.assets?.[0];
    if (result.canceled || !asset?.uri) return;

    const liveOrVideoUri = resolveLiveOrVideoUri(asset);
    if (!isWithinMaxVideoDuration(asset, liveOrVideoUri)) return;

    setAvatarBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');
      const publicUrl = liveOrVideoUri
        ? await uploadUserAvatarVideo(
            liveOrVideoUri,
            session.user.id,
            asset.pairedVideoAsset?.uri ? asset.uri : null,
          )
        : await uploadUserAvatarImage(asset.uri, session.user.id, asset.mimeType);
      await updateProfile({ avatar_url: publicUrl });
      await refreshUser();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      Alert.alert('Error', message);
    } finally {
      setAvatarBusy(false);
    }
  };

  const clearAvatar = () => {
    Alert.alert('Remove profile picture', 'Your avatar will fall back to your initials.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setAvatarBusy(true);
          try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error('Not authenticated');
            await removeUserAvatarsFromStorage(session.user.id);
            await updateProfile({ avatar_url: null });
            await refreshUser();
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not remove';
            Alert.alert('Error', message);
          } finally {
            setAvatarBusy(false);
          }
        },
      },
    ]);
  };

  const pickBackground = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Allow photo library access to set a profile background.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync(LIVE_PICKER_OPTIONS);
    const asset = result.assets?.[0];
    if (result.canceled || !asset?.uri) return;

    const liveOrVideoUri = resolveLiveOrVideoUri(asset);
    if (!isWithinMaxVideoDuration(asset, liveOrVideoUri)) return;

    setBgBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');
      const publicUrl = liveOrVideoUri
        ? await uploadProfileBackgroundVideo(liveOrVideoUri, session.user.id)
        : await uploadProfileBackgroundImage(asset.uri, session.user.id, asset.mimeType);
      await updateProfile({ background_avatar_url: publicUrl });
      await refreshUser();
      setLayoutModalUri(publicUrl);
      setLayoutModalVisible(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      Alert.alert('Error', message);
    } finally {
      setBgBusy(false);
    }
  };

  const clearBackground = () => {
    Alert.alert('Remove background', 'Your profile header will use the default solid color.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setBgBusy(true);
          try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error('Not authenticated');
            await removeProfileBackgroundFromStorage(session.user.id);
            await updateProfile({ background_avatar_url: null });
            await refreshUser();
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not remove';
            Alert.alert('Error', message);
          } finally {
            setBgBusy(false);
          }
        },
      },
    ]);
  };

  const updateTagAt = (index: number, value: string) => {
    setTags((prev) => {
      const next = [...prev];
      next[index] = value.slice(0, TAG_MAX);
      return next;
    });
  };

  const initial = (displayName || user.display_name || 'U')[0]?.toUpperCase() ?? 'U';

  const openLayoutPicker = (uriToAdjust?: string | null) => {
    const targetUri = uriToAdjust ?? backgroundUrl;
    if (!targetUri) return;
    setLayoutModalUri(targetUri);
    setLayoutModalVisible(true);
  };

  const handleSaveCoverLayout = async (nextUriWithLayout: string) => {
    await updateProfile({ background_avatar_url: nextUriWithLayout });
    await refreshUser();
  };

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: Spacing.xxl, paddingBottom: 100 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={{ fontSize: FontSize.sm, color: colors.textSecondary, marginBottom: Spacing.lg, lineHeight: 20 }}>
        Update how your name, picture and details appear on your profile. Email is managed by your sign-in provider and
        cannot be changed here.
      </Text>

      {/* Profile picture */}
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Profile picture</Text>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          Photo, Live Photo, or short clip (max {PROFILE_LIVE_VIDEO_MAX_DURATION_SEC}s) shown as your circle avatar across the app.
        </Text>

        <View style={styles.avatarRow}>
          <View
            style={[
              styles.avatarPreview,
              { backgroundColor: colors.primary, borderColor: colors.borderLight },
            ]}
          >
            {avatarUrl ? (
              <ProfileCoverMedia
                uri={avatarUrl}
                style={StyleSheet.absoluteFill}
                paused={!isFocused}
                accessibilityLabel="Current profile picture"
              />
            ) : (
              <Text style={styles.avatarInitial}>{initial}</Text>
            )}
            {avatarBusy ? (
              <View style={[StyleSheet.absoluteFill, styles.coverLoading]}>
                <ActivityIndicator color={colors.white} />
              </View>
            ) : null}
          </View>

          <View style={{ flex: 1, gap: Spacing.sm }}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.inputBackground }]}
              onPress={pickAvatar}
              disabled={avatarBusy}
              activeOpacity={0.85}
            >
              <Ionicons name="camera-outline" size={20} color={colors.primary} style={{ marginRight: Spacing.sm }} />
              <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>
                {avatarUrl ? 'Change photo' : 'Choose photo'}
              </Text>
            </TouchableOpacity>
            {avatarUrl ? (
              <TouchableOpacity
                style={styles.textBtn}
                onPress={clearAvatar}
                disabled={avatarBusy}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={{ color: colors.textSecondary, fontWeight: '600', fontSize: FontSize.sm }}>Remove</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {/* Background cover */}
      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: Spacing.lg }]}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Profile background</Text>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          Wide photo, Live Photo, or short video (max {PROFILE_LIVE_VIDEO_MAX_DURATION_SEC}s) shown behind your header.
        </Text>

        <View
          style={[
            styles.coverPreview,
            { backgroundColor: colors.borderLight, borderColor: colors.borderLight },
          ]}
        >
          {backgroundUrl ? (
            <ProfileCoverMedia
              uri={backgroundUrl}
              style={styles.coverImage}
              paused={!isFocused || layoutModalVisible}
            />
          ) : (
            <View style={[styles.coverPlaceholder, { backgroundColor: colors.primary + '22' }]}>
              <Ionicons name="image-outline" size={40} color={colors.primary} />
              <Text style={[styles.coverPlaceholderText, { color: colors.textSecondary }]}>No background yet</Text>
            </View>
          )}
          {bgBusy ? (
            <View style={[StyleSheet.absoluteFill, styles.coverLoading]}>
              <ActivityIndicator color={colors.white} size="large" />
            </View>
          ) : null}
        </View>

        <View style={styles.bgActions}>
          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.inputBackground }]}
            onPress={pickBackground}
            disabled={bgBusy}
            activeOpacity={0.85}
          >
            <Ionicons name="images-outline" size={20} color={colors.primary} style={{ marginRight: Spacing.sm }} />
            <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>
              {backgroundUrl ? 'Change cover' : 'Choose cover'}
            </Text>
          </TouchableOpacity>
          {backgroundUrl ? (
            <TouchableOpacity
              style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.inputBackground }]}
              onPress={() => openLayoutPicker(backgroundUrl)}
              disabled={bgBusy}
              activeOpacity={0.85}
            >
              <Ionicons name="crop-outline" size={18} color={colors.primary} style={{ marginRight: Spacing.xs + 2 }} />
              <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>Layout</Text>
            </TouchableOpacity>
          ) : null}
          {backgroundUrl ? (
            <TouchableOpacity
              style={styles.textBtn}
              onPress={clearBackground}
              disabled={bgBusy}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={{ color: colors.textSecondary, fontWeight: '600', fontSize: FontSize.sm }}>Remove</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Details */}
      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: Spacing.lg }]}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Display name</Text>
        <TextInput
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBackground,
            },
          ]}
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Your name"
          placeholderTextColor={colors.textTertiary}
          maxLength={50}
          autoCapitalize="words"
        />

        <Text style={[styles.label, { color: colors.textSecondary, marginTop: Spacing.lg }]}>Bio</Text>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          A short description shown on your profile (max {BIO_MAX} characters).
        </Text>
        <TextInput
          style={[
            styles.input,
            styles.bioInput,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBackground,
            },
          ]}
          value={bio}
          onChangeText={(t) => setBio(t.slice(0, BIO_MAX))}
          placeholder="Tell others about yourself…"
          placeholderTextColor={colors.textTertiary}
          maxLength={BIO_MAX}
          multiline
          textAlignVertical="top"
        />
        <Text style={[styles.counter, { color: colors.textTertiary }]}>
          {bio.length}/{BIO_MAX}
        </Text>

        <Text style={[styles.label, { color: colors.textSecondary, marginTop: Spacing.lg }]}>Tags</Text>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          Add up to {TAG_SLOTS} short tags that describe you (e.g. Singer, IT Technician, Composer).
        </Text>
        {tags.map((tag, i) => (
          <View key={i} style={styles.tagRow}>
            <View style={[styles.tagIndex, { backgroundColor: colors.primary + '18' }]}>
              <Text style={[styles.tagIndexText, { color: colors.primary }]}>{i + 1}</Text>
            </View>
            <TextInput
              style={[
                styles.input,
                styles.tagInput,
                {
                  borderColor: colors.border,
                  color: colors.text,
                  backgroundColor: colors.inputBackground,
                },
              ]}
              value={tag}
              onChangeText={(v) => updateTagAt(i, v)}
              placeholder={TAG_PLACEHOLDERS[i] ?? `Tag ${i + 1}`}
              placeholderTextColor={colors.textTertiary}
              maxLength={TAG_MAX}
              autoCapitalize="words"
              returnKeyType={i === TAG_SLOTS - 1 ? 'done' : 'next'}
            />
            {tag ? (
              <TouchableOpacity
                onPress={() => updateTagAt(i, '')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Clear tag ${i + 1}`}
              >
                <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}

        <Text
          style={{
            fontSize: FontSize.sm,
            fontWeight: '600',
            color: colors.textSecondary,
            marginBottom: Spacing.xs,
            marginTop: Spacing.lg,
          }}
        >
          Email
        </Text>
        <Text style={{ fontSize: FontSize.md, color: colors.textSecondary, paddingVertical: Spacing.sm }}>
          {user.email}
        </Text>

        <TouchableOpacity
          style={{
            backgroundColor: colors.primary,
            borderRadius: BorderRadius.md,
            paddingVertical: Spacing.md,
            alignItems: 'center',
            marginTop: Spacing.lg,
            opacity: saving ? 0.5 : 1,
          }}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={{ color: colors.white, fontWeight: '600', fontSize: FontSize.md }}>Save changes</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
    <ProfileCoverLayoutModal
      visible={layoutModalVisible}
      uri={layoutModalUri ?? backgroundUrl}
      displayName={displayName || user.display_name || 'Your Name'}
      onClose={() => setLayoutModalVisible(false)}
      onSave={handleSaveCoverLayout}
    />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginBottom: Spacing.xs,
  },
  hint: {
    fontSize: FontSize.xs,
    marginBottom: Spacing.md,
    lineHeight: 18,
  },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? Spacing.sm + 2 : Spacing.sm,
    fontSize: FontSize.md,
  },
  bioInput: {
    minHeight: 96,
    paddingTop: Spacing.sm + 2,
  },
  counter: {
    fontSize: FontSize.xs,
    alignSelf: 'flex-end',
    marginTop: Spacing.xs,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
  },
  avatarPreview: {
    width: AVATAR_PREVIEW_SIZE,
    height: AVATAR_PREVIEW_SIZE,
    borderRadius: AVATAR_PREVIEW_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '800',
  },
  coverPreview: {
    height: COVER_PREVIEW_HEIGHT,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  coverPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  coverPlaceholderText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  coverLoading: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bgActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.md,
    marginTop: Spacing.md,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  secondaryBtnText: {
    fontWeight: '600',
    fontSize: FontSize.sm,
  },
  textBtn: {
    paddingVertical: Spacing.sm,
    alignSelf: 'flex-start',
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  tagIndex: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagIndexText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  tagInput: {
    flex: 1,
  },
});
