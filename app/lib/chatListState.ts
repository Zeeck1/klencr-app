import type { ConversationRow, ConversationWithPeer, MessageRow } from './chatService';
import { displayMessageText } from './chatService';

export function sortConversations(rows: ConversationWithPeer[]): ConversationWithPeer[] {
  return [...rows].sort((a, b) => {
    const aTime = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
    const bTime = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

function messagePreview(text: string): string {
  const normalized = displayMessageText(text);
  return normalized.length > 300 ? normalized.slice(0, 300) : normalized;
}

export function applyMessageToConversations(
  conversations: ConversationWithPeer[],
  userId: string,
  message: MessageRow,
): { conversations: ConversationWithPeer[]; needsResync: boolean } {
  const index = conversations.findIndex((convo) => convo.id === message.conversation_id);
  if (index === -1) {
    return { conversations, needsResync: true };
  }

  const current = conversations[index];
  const isIncoming = message.sender_id !== userId;
  const updated: ConversationWithPeer = {
    ...current,
    last_message_text: messagePreview(message.text),
    last_message_sender_id: message.sender_id,
    last_message_at: message.created_at,
    unread_count: isIncoming ? (current.unread_count ?? 0) + 1 : current.unread_count ?? 0,
  };

  const next = conversations.filter((_, i) => i !== index);
  next.unshift(updated);
  return { conversations: next, needsResync: false };
}

export function applyConversationRow(
  conversations: ConversationWithPeer[],
  row: ConversationRow,
  userId: string,
): { conversations: ConversationWithPeer[]; needsResync: boolean } {
  if (row.user1_id !== userId && row.user2_id !== userId) {
    return { conversations, needsResync: false };
  }

  const index = conversations.findIndex((convo) => convo.id === row.id);
  if (index === -1) {
    return { conversations, needsResync: true };
  }

  const current = conversations[index];
  const currentTime = current.last_message_at ? new Date(current.last_message_at).getTime() : 0;
  const rowTime = row.last_message_at ? new Date(row.last_message_at).getTime() : 0;

  if (currentTime > rowTime) {
    return { conversations, needsResync: false };
  }

  const updated: ConversationWithPeer = {
    ...current,
    last_message_text: row.last_message_text,
    last_message_sender_id: row.last_message_sender_id ?? current.last_message_sender_id ?? null,
    last_message_at: row.last_message_at,
  };

  const next = [...conversations];
  next[index] = updated;
  return { conversations: sortConversations(next), needsResync: false };
}

export function mergeUnreadCounts(
  conversations: ConversationWithPeer[],
  counts: Record<string, number>,
): ConversationWithPeer[] {
  return conversations.map((convo) => ({
    ...convo,
    unread_count: counts[convo.id] ?? 0,
  }));
}
