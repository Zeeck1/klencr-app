import { useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { subscribeChatMessages } from '../lib/chatMessageEvents';
import { patchConversationPreviewFromMessage } from '../lib/chatListPreviewCache';

/** Keep Recent preview cache fresh while anywhere in the Chat tab (including threads). */
export function ChatListLiveSync() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user?.id) return;

    return subscribeChatMessages((message) => {
      patchConversationPreviewFromMessage(message);
    });
  }, [user?.id]);

  return null;
}
