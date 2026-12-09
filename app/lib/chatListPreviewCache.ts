import type { ConversationWithPeer, MessageRow } from './chatService';
import { displayMessageText } from './chatService';

export type ConversationPreviewPatch = {
  last_message_text: string;
  last_message_sender_id: string;
  last_message_at: string;
};

const patches = new Map<string, ConversationPreviewPatch>();
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function messagePreview(text: string): string {
  const normalized = displayMessageText(text);
  return normalized.length > 300 ? normalized.slice(0, 300) : normalized;
}

export function patchConversationPreviewFromMessage(message: MessageRow): void {
  patches.set(message.conversation_id, {
    last_message_text: messagePreview(message.text),
    last_message_sender_id: message.sender_id,
    last_message_at: message.created_at,
  });
  emitChange();
}

export function getConversationPreviewPatch(conversationId: string): ConversationPreviewPatch | undefined {
  return patches.get(conversationId);
}

export function mergeConversationPreviewPatch(conversation: ConversationWithPeer): ConversationWithPeer {
  const patch = patches.get(conversation.id);
  if (!patch) return conversation;

  const currentTime = conversation.last_message_at ? new Date(conversation.last_message_at).getTime() : 0;
  const patchTime = new Date(patch.last_message_at).getTime();
  if (patchTime < currentTime) return conversation;

  return {
    ...conversation,
    last_message_text: patch.last_message_text,
    last_message_sender_id: patch.last_message_sender_id,
    last_message_at: patch.last_message_at,
  };
}

export function mergeAllConversationPreviewPatches(
  conversations: ConversationWithPeer[],
): ConversationWithPeer[] {
  return conversations.map(mergeConversationPreviewPatch);
}

export function subscribeConversationPreviewPatches(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatConversationPreview(
  conversation: ConversationWithPeer,
  viewerUserId: string | undefined,
): string {
  const raw = conversation.last_message_text ?? '';
  const preview = displayMessageText(raw);
  if (preview.length === 0) return 'Start the conversation\u2026';
  if (viewerUserId && conversation.last_message_sender_id === viewerUserId) {
    return `You: ${preview}`;
  }
  return preview;
}
