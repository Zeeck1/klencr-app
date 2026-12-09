import { AppState, type AppStateStatus } from 'react-native';
import { supabase } from './supabase';

const CHANNEL_NAME = 'chat-presence';

type PresencePayload = { user_id?: string };

let channel: ReturnType<typeof supabase.channel> | null = null;
let currentUserId: string | null = null;
let onlineUserIds = new Set<string>();
let refCount = 0;
let appStateSub: { remove: () => void } | null = null;
let authSub: ReturnType<typeof supabase.auth.onAuthStateChange> | null = null;

const listeners = new Set<(ids: Set<string>) => void>();

function emit(): void {
  const snapshot = new Set(onlineUserIds);
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function parsePresenceState(state: Record<string, PresencePayload[]>): Set<string> {
  const ids = new Set<string>();
  for (const [presenceKey, presences] of Object.entries(state)) {
    if (presenceKey) ids.add(presenceKey);
    for (const presence of presences) {
      if (presence?.user_id) ids.add(presence.user_id);
    }
  }
  return ids;
}

function syncPresenceState(): void {
  if (!channel) return;
  onlineUserIds = parsePresenceState(channel.presenceState() as Record<string, PresencePayload[]>);
  emit();
}

async function syncRealtimeAuth(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (token) {
    await supabase.realtime.setAuth(token);
  }
}

async function trackIfActive(): Promise<void> {
  if (!channel || !currentUserId) return;
  if (AppState.currentState !== 'active') return;
  await channel.track({
    user_id: currentUserId,
    online_at: new Date().toISOString(),
  });
  syncPresenceState();
}

function ensureAppStateListener(): void {
  if (appStateSub) return;
  appStateSub = AppState.addEventListener('change', (next: AppStateStatus) => {
    if (next === 'active') {
      void trackIfActive();
      return;
    }
    if (channel) {
      void channel.untrack().catch(() => {});
    }
  });
}

function ensureAuthListener(): void {
  if (authSub) return;
  authSub = supabase.auth.onAuthStateChange((_event, session) => {
    void (async () => {
      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }
      if (channel && session?.user?.id === currentUserId) {
        await trackIfActive();
        syncPresenceState();
      }
    })();
  });
}

export function subscribeChatPresence(listener: (ids: Set<string>) => void): () => void {
  listeners.add(listener);
  listener(new Set(onlineUserIds));
  syncPresenceState();
  return () => {
    listeners.delete(listener);
  };
}

export function isUserOnline(userId: string, onlineIds: Set<string>): boolean {
  return onlineIds.has(userId);
}

/** Re-read presence from the shared channel (e.g. when opening Messages). */
export function refreshChatPresenceState(): void {
  syncPresenceState();
}

async function startChatPresence(userId: string): Promise<void> {
  if (currentUserId === userId && channel) {
    await syncRealtimeAuth();
    await trackIfActive();
    syncPresenceState();
    return;
  }

  await stopChatPresence();
  currentUserId = userId;
  ensureAppStateListener();
  ensureAuthListener();
  await syncRealtimeAuth();

  channel = supabase.channel(CHANNEL_NAME, {
    config: { presence: { key: userId } },
  });

  channel.on('presence', { event: 'sync' }, syncPresenceState);
  channel.on('presence', { event: 'join' }, syncPresenceState);
  channel.on('presence', { event: 'leave' }, syncPresenceState);

  await new Promise<void>((resolve) => {
    channel!.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await trackIfActive();
        syncPresenceState();
        resolve();
      }
    });
  });
}

async function stopChatPresence(): Promise<void> {
  if (channel) {
    await channel.untrack().catch(() => {});
    supabase.removeChannel(channel);
    channel = null;
  }
  currentUserId = null;
  onlineUserIds = new Set();
  emit();
}

/** Start broadcasting presence for the signed-in user (app foreground). */
export function ensureChatPresenceBroadcast(userId: string): () => void {
  refCount += 1;
  void startChatPresence(userId);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0) {
      void stopChatPresence();
    }
  };
}
