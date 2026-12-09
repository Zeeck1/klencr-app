import type { MessageRow } from './chatService';

type ChatListPreviewListener = (message: MessageRow, userId: string) => void;

const listeners = new Set<ChatListPreviewListener>();

/** Push a message into the Messages RECENT list immediately (e.g. while sending in a thread). */
export function notifyChatListPreview(message: MessageRow, userId: string): void {
  for (const listener of listeners) {
    listener(message, userId);
  }
}

export function subscribeChatListPreview(listener: ChatListPreviewListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
