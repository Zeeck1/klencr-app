import React, { useState, useEffect, useMemo, useLayoutEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Alert,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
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

const COVER_PREVIEW_HEIGHT = 152;
const AVATAR_PREVIEW_SIZE = 86;
const AVATAR_OVERLAP = 38;
const PROFILE_LIVE_VIDEO_MAX_DURATION_SEC = 4;
const TAG_SLOTS = 3;
const BIO_MAX = 120;
const TAG_MAX = 30;

const TAG_PLACEHOLDERS = ['Singer', 'Designer', 'Creator'];

export function EditProfileScreen() {
  const isFocused = useIsFocused();
  const navigation = useNavigation<any>();
  const { user, refreshUser } = useAuth();
  const { colors, isDark } = useTheme();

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

  const handleSave = useCallback(async () => {
    if (!user) return;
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
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('UserProfile', { userId: user.id });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      Alert.alert('Error', message);
    } finally {
      setSaving(false);
    }
  }, [bio, displayName, navigation, refreshUser, tagsCleaned, user]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: 'Edit Profile',
      headerShadowVisible: false,
      headerRight: () => (
        <TouchableOpacity
          onPress={() => void handleSave()}
          disabled={saving}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.headerSaveBtn}
          accessibilityRole="button"
          accessibilityLabel="Save profile"
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.headerSaveText, { color: colors.primary }]}>Done</Text>
          )}
        </TouchableOpacity>
      ),
    });
  }, [colors.primary, handleSave, navigation, saving]);

  if (!user) return null;

  const LIVE_PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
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

  const cardBg = isDark ? colors.surface : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255,255,255,0.08)' : colors.borderLight;
  const fieldBg = isDark ? 'rgba(255,255,255,0.04)' : colors.inputBackground;
  const fieldBorder = isDark ? 'rgba(255,255,255,0.09)' : colors.borderLight;

  return (
    <>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: colors.background }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
      >
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Unified Cover + Overlapping Circle Avatar Preview ── */}
          <View style={styles.heroSection}>
            <Pressable
              style={[
                styles.coverCard,
                {
                  backgroundColor: isDark ? '#181626' : colors.primary + '14',
                  borderColor: cardBorder,
                },
              ]}
              onPress={pickBackground}
              disabled={bgBusy}
              accessibilityRole="button"
              accessibilityLabel="Change profile cover"
            >
              {backgroundUrl ? (
                <ProfileCoverMedia
                  uri={backgroundUrl}
                  style={StyleSheet.absoluteFill}
                  paused={!isFocused || layoutModalVisible}
                />
              ) : (
                <View style={styles.coverEmpty}>
                  <View style={[styles.coverEmptyIconWrap, { backgroundColor: colors.primary + '1E' }]}>
                    <Ionicons name="image-outline" size={22} color={colors.primary} />
                  </View>
                  <Text style={[styles.coverEmptyLabel, { color: colors.textSecondary }]}>
                    Add cover
                  </Text>
                </View>
              )}

              {bgBusy ? (
                <View style={[StyleSheet.absoluteFill, styles.busyOverlay]}>
                  <ActivityIndicator color="#FFFFFF" size="small" />
                </View>
              ) : (
                <View style={styles.coverPillBar}>
                  <TouchableOpacity
                    style={styles.coverActionPill}
                    onPress={pickBackground}
                    activeOpacity={0.82}
                    accessibilityRole="button"
                    accessibilityLabel={backgroundUrl ? 'Change cover' : 'Add cover'}
                  >
                    <Ionicons name="camera-outline" size={15} color="#FFFFFF" />
                    <Text style={styles.coverActionPillText}>
                      {backgroundUrl ? 'Cover' : 'Add'}
                    </Text>
                  </TouchableOpacity>

                  {backgroundUrl ? (
                    <TouchableOpacity
                      style={styles.coverIconPill}
                      onPress={() => openLayoutPicker(backgroundUrl)}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityLabel="Adjust cover layout"
                    >
                      <Ionicons name="crop-outline" size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                  ) : null}

                  {backgroundUrl ? (
                    <TouchableOpacity
                      style={styles.coverIconPill}
                      onPress={clearBackground}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityLabel="Remove cover"
                    >
                      <Ionicons name="trash-outline" size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </Pressable>

            <View style={styles.avatarBar}>
              <Pressable
                style={[
                  styles.avatarOuter,
                  {
                    backgroundColor: colors.background,
                  },
                ]}
                onPress={pickAvatar}
                disabled={avatarBusy}
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
              >
                <View style={[styles.avatarCircle, { backgroundColor: colors.primary }]}>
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
                    <View style={[StyleSheet.absoluteFill, styles.busyOverlay]}>
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    </View>
                  ) : null}
                </View>

                <View
                  style={[
                    styles.avatarCameraBadge,
                    {
                      backgroundColor: colors.primary,
                      borderColor: colors.background,
                    },
                  ]}
                >
                  <Ionicons name="camera" size={13} color="#FFFFFF" />
                </View>
              </Pressable>

              <View style={styles.mediaMetaRow}>
                <Text style={[styles.mediaCaption, { color: colors.textTertiary }]}>
                  Photo, Live Photo, or {PROFILE_LIVE_VIDEO_MAX_DURATION_SEC}s video
                </Text>
                {avatarUrl ? (
                  <TouchableOpacity
                    onPress={clearAvatar}
                    disabled={avatarBusy}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={[styles.removePhotoText, { color: colors.textSecondary }]}>
                      Remove photo
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>

          {/* ── Clean Form Card ── */}
          <View
            style={[
              styles.formCard,
              {
                backgroundColor: cardBg,
                borderColor: cardBorder,
              },
            ]}
          >
            {/* Name */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: fieldBg,
                    borderColor: fieldBorder,
                    color: colors.text,
                  },
                ]}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Your name"
                placeholderTextColor={colors.textTertiary}
                maxLength={50}
                autoCapitalize="words"
              />
            </View>

            {/* Bio */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary, marginBottom: 0 }]}>
                  Bio
                </Text>
                <Text style={[styles.counterInline, { color: colors.textTertiary }]}>
                  {bio.length}/{BIO_MAX}
                </Text>
              </View>
              <TextInput
                style={[
                  styles.input,
                  styles.bioInput,
                  {
                    backgroundColor: fieldBg,
                    borderColor: fieldBorder,
                    color: colors.text,
                  },
                ]}
                value={bio}
                onChangeText={(t) => setBio(t.slice(0, BIO_MAX))}
                placeholder="Write a short bio…"
                placeholderTextColor={colors.textTertiary}
                maxLength={BIO_MAX}
                multiline
                textAlignVertical="top"
              />
            </View>

            {/* Tags */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary, marginBottom: 0 }]}>
                  Tags
                </Text>
                <Text style={[styles.counterInline, { color: colors.textTertiary }]}>
                  {tagsCleaned.length}/{TAG_SLOTS}
                </Text>
              </View>
              <View style={styles.tagsStack}>
                {tags.map((tag, i) => (
                  <View
                    key={i}
                    style={[
                      styles.tagFieldWrap,
                      {
                        backgroundColor: fieldBg,
                        borderColor: fieldBorder,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.tagDot,
                        {
                          backgroundColor: tag.trim() ? colors.primary : colors.textTertiary,
                          opacity: tag.trim() ? 1 : 0.45,
                        },
                      ]}
                    />
                    <TextInput
                      style={[styles.tagTextInput, { color: colors.text }]}
                      value={tag}
                      onChangeText={(v) => updateTagAt(i, v)}
                      placeholder={TAG_PLACEHOLDERS[i] ?? `Tag ${i + 1}`}
                      placeholderTextColor={colors.textTertiary}
                      maxLength={TAG_MAX}
                      autoCapitalize="words"
                      returnKeyType={i === TAG_SLOTS - 1 ? 'done' : 'next'}
                    />
                    {tag.length > 0 ? (
                      <TouchableOpacity
                        onPress={() => updateTagAt(i, '')}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={`Clear tag ${i + 1}`}
                      >
                        <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>

            {/* Email (read-only) */}
            <View style={[styles.emailRow, { borderTopColor: cardBorder }]}>
              <Text style={[styles.emailLabel, { color: colors.textSecondary }]}>Email</Text>
              <View style={styles.emailValueWrap}>
                <Text
                  style={[styles.emailValue, { color: colors.textTertiary }]}
                  numberOfLines={1}
                >
                  {user.email}
                </Text>
                <Ionicons name="lock-closed-outline" size={13} color={colors.textTertiary} />
              </View>
            </View>
          </View>

          {/* ── Primary Pill Save Button ── */}
          <TouchableOpacity
            style={[
              styles.savePillBtn,
              {
                backgroundColor: colors.primary,
                opacity: saving ? 0.6 : 1,
              },
            ]}
            onPress={() => void handleSave()}
            disabled={saving}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Save changes"
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.savePillBtnText}>Save</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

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
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl + Spacing.md,
  },
  headerSaveBtn: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: 4,
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  headerSaveText: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  heroSection: {
    marginBottom: Spacing.md + 2,
  },
  coverCard: {
    height: COVER_PREVIEW_HEIGHT,
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  coverEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  coverEmptyIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverEmptyLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  coverPillBar: {
    position: 'absolute',
    top: Spacing.sm + 2,
    right: Spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  coverActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(12, 10, 24, 0.56)',
  },
  coverActionPillText: {
    color: '#FFFFFF',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  coverIconPill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12, 10, 24, 0.56)',
  },
  busyOverlay: {
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    marginTop: -AVATAR_OVERLAP,
  },
  avatarOuter: {
    width: AVATAR_PREVIEW_SIZE + 8,
    height: AVATAR_PREVIEW_SIZE + 8,
    borderRadius: (AVATAR_PREVIEW_SIZE + 8) / 2,
    padding: 4,
    position: 'relative',
  },
  avatarCircle: {
    flex: 1,
    borderRadius: AVATAR_PREVIEW_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
  },
  avatarCameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaMetaRow: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingBottom: 6,
    paddingLeft: Spacing.sm,
    gap: 3,
  },
  mediaCaption: {
    fontSize: 11,
    fontWeight: '500',
  },
  removePhotoText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  formCard: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.lg,
    gap: Spacing.md + 2,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  counterInline: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md + 2,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 11 : 9,
    fontSize: FontSize.md,
  },
  bioInput: {
    minHeight: 82,
    paddingTop: 11,
    lineHeight: 20,
  },
  tagsStack: {
    gap: Spacing.xs + 3,
  },
  tagFieldWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md + 2,
    paddingHorizontal: Spacing.md,
    height: 42,
    gap: Spacing.sm,
  },
  tagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tagTextInput: {
    flex: 1,
    fontSize: FontSize.sm + 1,
    paddingVertical: 0,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.md,
  },
  emailLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  emailValueWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  emailValue: {
    fontSize: FontSize.sm,
    flexShrink: 1,
  },
  savePillBtn: {
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.lg,
  },
  savePillBtnText: {
    color: '#FFFFFF',
    fontSize: FontSize.md,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
});
