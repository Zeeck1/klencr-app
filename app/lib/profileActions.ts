import { Alert, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import Toast from 'react-native-toast-message';
import { APP_NAME } from '../constants/appBranding';
import { supabase } from './supabase';

export type UserReportReason =
  | 'impersonation'
  | 'spam'
  | 'harassment'
  | 'inappropriate'
  | 'other';

export type ProfileShareChannel = 'share_sheet' | 'copy_link';

const USER_REPORT_LABELS: Record<UserReportReason, string> = {
  impersonation: 'Fake account or impersonation',
  spam: 'Spam or scam',
  harassment: 'Harassment or bullying',
  inappropriate: 'Inappropriate profile',
  other: 'Something else',
};

/** Deep link / share URL for a user profile (`flip://profile/{id}`). */
export function getProfileShareUrl(userId: string): string {
  return Linking.createURL(`profile/${userId}`);
}

/** Record a profile share event in Supabase `profile_shares` (best-effort, non-blocking). */
export async function logProfileShare(
  sharedUserId: string,
  channel: ProfileShareChannel,
): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || !sharedUserId) return;

    await supabase.from('profile_shares').insert({
      sharer_id: session.user.id,
      shared_user_id: sharedUserId,
      channel,
    });
  } catch {
    // Non-fatal — sharing itself already succeeded on the device.
  }
}

/** Open the native share sheet for a user's profile and record the share in Supabase. */
export async function shareUserProfile(
  userId: string,
  displayName?: string | null,
): Promise<boolean> {
  const url = getProfileShareUrl(userId);
  const name = displayName?.trim() || 'this profile';
  const message = `Check out ${name} on ${APP_NAME}\n${url}`;

  const result = await Share.share(
    Platform.OS === 'ios'
      ? { title: `${name} on ${APP_NAME}`, message: `Check out ${name} on ${APP_NAME}`, url }
      : { title: `${name} on ${APP_NAME}`, message },
  );

  if (result.action === Share.dismissedAction) {
    return false;
  }

  void logProfileShare(userId, 'share_sheet');
  return true;
}

/** Copy a user's profile link to the clipboard, show a toast, and log the share in Supabase. */
export async function copyProfileLink(userId: string): Promise<void> {
  const url = getProfileShareUrl(userId);
  await Clipboard.setStringAsync(url);
  void logProfileShare(userId, 'copy_link');
  Toast.show({
    type: 'success',
    text1: 'Profile link copied',
    text2: url,
    position: 'bottom',
    visibilityTime: 2200,
  });
}

export type ReportedUserIdentity = {
  username?: string | null;
  email?: string | null;
};

/** Persist a profile report into Supabase `public.user_reports` (with username & email). */
export async function reportUserProfile(
  reportedUserId: string,
  reason: UserReportReason,
  reportedIdentity?: ReportedUserIdentity,
): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  if (session.user.id === reportedUserId) {
    throw new Error('You cannot report your own profile.');
  }

  const meta = (session.user.user_metadata ?? {}) as Record<string, unknown>;
  const reporterUsername =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    session.user.email?.split('@')[0] ||
    null;

  const { error } = await supabase.from('user_reports').insert({
    reporter_id: session.user.id,
    reported_user_id: reportedUserId,
    reason,
    reported_username: reportedIdentity?.username?.trim() || null,
    reported_email: reportedIdentity?.email?.trim() || null,
    reporter_username: reporterUsername,
    reporter_email: session.user.email?.trim() || null,
  });

  if (error) {
    if (error.code === '23505') {
      throw new Error('You already reported this profile.');
    }
    throw error;
  }
}

/** Prompt the user to choose a report reason and submit the profile report to Supabase. */
export function promptReportUserProfile(
  reportedUserId: string,
  displayName?: string | null,
  options?: { reportedEmail?: string | null; onComplete?: () => void },
): void {
  const name = displayName?.trim() || 'this profile';
  const reasons = Object.keys(USER_REPORT_LABELS) as UserReportReason[];
  Alert.alert(
    `Report ${name}`,
    'Why are you reporting this profile? Our team will review it.',
    [
      ...reasons.map((key) => ({
        text: USER_REPORT_LABELS[key],
        onPress: () => {
          void (async () => {
            try {
              await reportUserProfile(reportedUserId, key, {
                username: displayName,
                email: options?.reportedEmail,
              });
              Toast.show({
                type: 'success',
                text1: 'Report submitted',
                text2: `Thanks for helping keep ${APP_NAME} safe.`,
                position: 'bottom',
              });
            } catch (e) {
              Alert.alert(
                'Could not report',
                e instanceof Error ? e.message : 'Please try again.',
              );
            } finally {
              options?.onComplete?.();
            }
          })();
        },
      })),
      { text: 'Cancel', style: 'cancel', onPress: options?.onComplete },
    ],
  );
}
