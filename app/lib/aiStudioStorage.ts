import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AIStudioChatSessionStored, AIStudioTurn } from '../types/aiStudio';

const MAX_SESSIONS = 40;

function storeKey(userId: string) {
  return `@flip/ai-studio-sessions/${userId}`;
}

export function aiStudioActiveSessionKey(userId: string) {
  return `@flip/ai-studio-active/${userId}`;
}

export function deriveSessionTitle(turns: AIStudioTurn[]): string {
  const first = turns.find(
    (t) =>
      (t.userText ?? '').trim().length > 0 ||
      (t.sharedPost?.caption ?? '').trim().length > 0,
  );
  if (!first) {
    const mediaTurn = turns.find(
      (t) =>
        t.attachments.length > 0 ||
        Boolean(t.sharedPost?.imageUrl || t.sharedPost?.videoUrl),
    );
    return mediaTurn ? 'Shared media chat' : 'New conversation';
  }
  const t = (first.userText ?? '').trim() || (first.sharedPost?.caption ?? '').trim();
  const max = 56;
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function newSessionId(): string {
  return `studio-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export { newSessionId };

export async function loadAiStudioSessions(userId: string): Promise<AIStudioChatSessionStored[]> {
  try {
    const raw = await AsyncStorage.getItem(storeKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as AIStudioChatSessionStored[];
  } catch {
    return [];
  }
}

async function saveAllSessions(userId: string, list: AIStudioChatSessionStored[]) {
  const trimmed = [...list]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, MAX_SESSIONS);
  await AsyncStorage.setItem(storeKey(userId), JSON.stringify(trimmed));
}

export async function upsertAiStudioSession(
  userId: string,
  session: AIStudioChatSessionStored,
): Promise<AIStudioChatSessionStored[]> {
  const sessions = await loadAiStudioSessions(userId);
  const idx = sessions.findIndex((s) => s.id === session.id);
  const nextRow: AIStudioChatSessionStored = {
    ...session,
    updatedAt: new Date().toISOString(),
    title: deriveSessionTitle(session.turns),
  };
  if (idx >= 0) {
    sessions[idx] = nextRow;
  } else {
    sessions.unshift(nextRow);
  }
  await saveAllSessions(userId, sessions);
  return loadAiStudioSessions(userId);
}

export async function removeAiStudioSession(userId: string, sessionId: string): Promise<AIStudioChatSessionStored[]> {
  const sessions = await loadAiStudioSessions(userId);
  const next = sessions.filter((s) => s.id !== sessionId);
  await saveAllSessions(userId, next);
  return loadAiStudioSessions(userId);
}
