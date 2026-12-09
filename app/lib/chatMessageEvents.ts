import type { MessageRow } from './chatService';

const listeners = new Set<(message: MessageRow) => void>();

export function emitChatMessage(message: MessageRow): void {
  for (const listener of listeners) {
    listener(message);
  }
}

export function subscribeChatMessages(listener: (message: MessageRow) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
