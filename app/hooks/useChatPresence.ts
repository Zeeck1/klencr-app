import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { isUserOnline, subscribeChatPresence, ensureChatPresenceBroadcast } from '../lib/chatPresence';

/** Broadcasts online status while the user is signed in and the app is foregrounded. */
export function useChatPresenceBroadcast() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user?.id) return;
    return ensureChatPresenceBroadcast(user.id);
  }, [user?.id]);
}

export function useChatPresence() {
  const { user } = useAuth();
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user?.id) {
      setOnlineIds(new Set());
      return;
    }

    return subscribeChatPresence(setOnlineIds);
  }, [user?.id]);

  const isPeerOnline = useCallback(
    (peerId: string | null | undefined) => {
      if (!peerId || !user?.id || peerId === user.id) return false;
      return isUserOnline(peerId, onlineIds);
    },
    [onlineIds, user?.id],
  );

  return { isPeerOnline, onlineIds };
}
