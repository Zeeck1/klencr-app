import { supabase } from './supabase';
import { emitChatMessage } from './chatMessageEvents';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface ConversationRow {
  id: string;
  user1_id: string;
  user2_id: string;
  last_message_text: string | null;
  last_message_sender_id?: string | null;
  last_message_at: string | null;
  created_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  created_at: string;
  read_at: string | null;
  reply_to_message_id?: string | null;
}

/** Plaintext for UI — legacy encrypted payloads are no longer decrypted. */
export function displayMessageText(text: string): string {
  if (text.startsWith('e2e:') || text.includes('Encrypted message')) {
    return 'Encrypted message (no longer available)';
  }
  return text;
}

export interface ConversationWithPeer {
  id: string;
  peer: {
    id: string;
    display_name: string;
    avatar_url: string | null;
    is_premium: boolean;
  };
  last_message_text: string | null;
  last_message_sender_id?: string | null;
  last_message_at: string | null;
  created_at: string;
  unread_count: number;
}

/* ------------------------------------------------------------------ */
/*  Queries                                                            */
/* ------------------------------------------------------------------ */

/**
 * Fetch all conversations for the current user, enriched with peer info.
 */
export interface ChatRelationshipState {
  iBlockedThem: boolean;
  theyBlockedMe: boolean;
  iMutedThem: boolean;
}

/** Block / mute flags for the current user vs this peer (requires RLS tables from migration 009). */
export async function getChatRelationshipState(myId: string, peerId: string): Promise<ChatRelationshipState> {
  const [outBlock, inBlock, mute] = await Promise.all([
    supabase.from('user_blocks').select('blocker_id').eq('blocker_id', myId).eq('blocked_id', peerId).maybeSingle(),
    supabase.from('user_blocks').select('blocker_id').eq('blocker_id', peerId).eq('blocked_id', myId).maybeSingle(),
    supabase.from('user_chat_mutes').select('peer_id').eq('user_id', myId).eq('peer_id', peerId).maybeSingle(),
  ]);

  return {
    iBlockedThem: !!outBlock.data,
    theyBlockedMe: !!inBlock.data,
    iMutedThem: !!mute.data,
  };
}

export async function blockUser(peerId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('user_blocks')
    .insert({ blocker_id: session.user.id, blocked_id: peerId });
  if (error) throw error;
}

export async function unblockUser(peerId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', session.user.id)
    .eq('blocked_id', peerId);
  if (error) throw error;
}

export async function muteChatPeer(peerId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('user_chat_mutes')
    .insert({ user_id: session.user.id, peer_id: peerId });
  if (error) throw error;
}

export async function unmuteChatPeer(peerId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('user_chat_mutes')
    .delete()
    .eq('user_id', session.user.id)
    .eq('peer_id', peerId);
  if (error) throw error;
}

/** Peer ids involved in a block with this user (either direction). */
export async function getBlockedPeerIdsForUser(userId: string): Promise<Set<string>> {
  const [outRows, inRows] = await Promise.all([
    supabase.from('user_blocks').select('blocked_id').eq('blocker_id', userId),
    supabase.from('user_blocks').select('blocker_id').eq('blocked_id', userId),
  ]);
  if (outRows.error) throw outRows.error;
  if (inRows.error) throw inRows.error;
  const set = new Set<string>();
  (outRows.data ?? []).forEach((r: { blocked_id: string }) => set.add(r.blocked_id));
  (inRows.data ?? []).forEach((r: { blocker_id: string }) => set.add(r.blocker_id));
  return set;
}

/** Accounts you have blocked (you are `blocker_id`), newest first, with profile fields. */
export interface BlockedUserRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  blocked_at: string;
}

export async function getUsersIBlocked(userId: string): Promise<BlockedUserRow[]> {
  const { data: blocks, error } = await supabase
    .from('user_blocks')
    .select('blocked_id, created_at')
    .eq('blocker_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  if (!blocks?.length) return [];

  const ids = (blocks as { blocked_id: string }[]).map((b) => b.blocked_id);
  const { data: users, error: uErr } = await supabase
    .from('users')
    .select('id, display_name, avatar_url')
    .in('id', ids);

  if (uErr) throw uErr;

  const byId = new Map((users ?? []).map((u: { id: string; display_name: string; avatar_url: string | null }) => [u.id, u]));

  return (blocks as { blocked_id: string; created_at: string }[]).map((b) => {
    const u = byId.get(b.blocked_id);
    return {
      id: b.blocked_id,
      display_name: u?.display_name ?? 'Unknown',
      avatar_url: u?.avatar_url ?? null,
      blocked_at: b.created_at,
    };
  });
}

export async function getConversationUnreadCounts(userId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('get_conversation_unread_counts', {
    p_user_id: userId,
  });

  if (error) {
    console.warn('Failed to load conversation unread counts:', error.message);
    return {};
  }

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { conversation_id: string; unread_count: number }[]) {
    counts[row.conversation_id] = row.unread_count;
  }
  return counts;
}

async function fetchLastMessageMeta(
  conversationIds: string[],
): Promise<Map<string, { sender_id: string; text: string; created_at: string }>> {
  if (conversationIds.length === 0) return new Map();

  const { data, error } = await supabase
    .from('messages')
    .select('conversation_id, sender_id, text, created_at')
    .in('conversation_id', conversationIds)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('Failed to load latest message metadata:', error.message);
    return new Map();
  }

  const map = new Map<string, { sender_id: string; text: string; created_at: string }>();
  for (const row of (data ?? []) as { conversation_id: string; sender_id: string; text: string; created_at: string }[]) {
    if (!map.has(row.conversation_id)) {
      map.set(row.conversation_id, {
        sender_id: row.sender_id,
        text: row.text.length > 300 ? row.text.slice(0, 300) : row.text,
        created_at: row.created_at,
      });
    }
  }
  return map;
}

export async function getConversations(userId: string): Promise<ConversationWithPeer[]> {
  const [conversationsResult, blockedPeerIds, clearsResult, unreadCounts] = await Promise.all([
    supabase
      .from('conversations')
      .select('*')
      .or(`user1_id.eq.${userId},user2_id.eq.${userId}`)
      .order('last_message_at', { ascending: false, nullsFirst: false }),
    getBlockedPeerIdsForUser(userId).catch(() => new Set<string>()),
    supabase
      .from('user_conversation_clears')
      .select('conversation_id, cleared_at')
      .eq('user_id', userId)
      .then((result) => result)
      .catch(() => ({ data: [] as { conversation_id: string; cleared_at: string }[], error: null })),
    getConversationUnreadCounts(userId).catch(() => ({} as Record<string, number>)),
  ]);

  const { data, error } = conversationsResult;
  if (error) throw error;
  if (!data || data.length === 0) return [];

  const peerIds = (data as ConversationRow[]).map((c) =>
    c.user1_id === userId ? c.user2_id : c.user1_id,
  );

  const { data: peers, error: peerError } = await supabase
    .from('users')
    .select('id, display_name, avatar_url, is_premium')
    .in('id', peerIds);

  if (peerError) throw peerError;

  const peerMap = new Map(
    (peers ?? []).map((p: { id: string; display_name: string; avatar_url: string | null; is_premium: boolean }) => [p.id, p]),
  );

  const clearTimes = new Map<string, string>();
  (clearsResult.data ?? []).forEach((r: { conversation_id: string; cleared_at: string }) => {
    clearTimes.set(r.conversation_id, r.cleared_at);
  });

  const conversationIds = (data as ConversationRow[]).map((c) => c.id);
  const lastMessageMeta = await fetchLastMessageMeta(conversationIds);

  return (data as ConversationRow[])
    .map((c) => {
      const peerId = c.user1_id === userId ? c.user2_id : c.user1_id;
      const peer = peerMap.get(peerId) ?? {
        id: peerId,
        display_name: 'Unknown',
        avatar_url: null,
        is_premium: false,
      };
      const latest = lastMessageMeta.get(c.id);
      const lastAt = latest?.created_at ?? c.last_message_at;
      const lastText = latest?.text ?? c.last_message_text;
      const lastSenderId = c.last_message_sender_id ?? latest?.sender_id ?? null;

      return {
        id: c.id,
        peer,
        last_message_text: lastText,
        last_message_sender_id: lastSenderId,
        last_message_at: lastAt,
        created_at: c.created_at,
        unread_count: unreadCounts[c.id] ?? 0,
      };
    })
    .filter((row) => {
      if (blockedPeerIds.has(row.peer.id)) return false;
      const clearedAt = clearTimes.get(row.id);
      if (!clearedAt) return true;
      if (!row.last_message_at) return false;
      return new Date(row.last_message_at) > new Date(clearedAt);
    });
}

export async function fetchPeerProfiles(
  peerIds: string[],
): Promise<Map<string, ConversationWithPeer['peer']>> {
  if (peerIds.length === 0) return new Map();

  const { data: peers, error } = await supabase
    .from('users')
    .select('id, display_name, avatar_url, is_premium')
    .in('id', peerIds);

  if (error) throw error;

  return new Map(
    (peers ?? []).map((p: { id: string; display_name: string; avatar_url: string | null; is_premium: boolean }) => [
      p.id,
      p,
    ]),
  );
}

export function conversationRowToListItem(
  row: ConversationRow,
  peer: ConversationWithPeer['peer'],
  unreadCount = 0,
): ConversationWithPeer {
  return {
    id: row.id,
    peer,
    last_message_text: row.last_message_text,
    last_message_sender_id: row.last_message_sender_id ?? null,
    last_message_at: row.last_message_at,
    created_at: row.created_at,
    unread_count: unreadCount,
  };
}

export async function getConversationById(conversationId: string): Promise<ConversationRow | null> {
  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .maybeSingle();

  if (error) throw error;
  return (data as ConversationRow | null) ?? null;
}

/** Resolves the current user from the session; pass only the peer id. */
export async function getOrCreateConversation(peerId: string): Promise<string> {
  const { data, error } = await supabase.rpc('get_or_create_conversation', {
    p_peer_id: peerId,
  });

  if (error) {
    const msg = (error.message ?? '').toLowerCase();
    if (msg.includes('not accepting messages')) {
      throw new Error('This user is not accepting messages.');
    }
    if (msg.includes('can’t message') || msg.includes("can't message") || msg.includes('cant message')) {
      throw new Error('You can’t message this user.');
    }
    throw error;
  }
  return data as string;
}

/**
 * Fetch messages for a conversation, oldest first.
 * When `viewerUserId` is set, messages at or before that user's `cleared_at` for this thread are omitted (per-user delete).
 */
export async function getMessages(
  conversationId: string,
  limit = 50,
  beforeDate?: string,
  viewerUserId?: string,
  /** When set (including `null`), skips loading clear time; `null` means no per-user delete. */
  clearedAfterKnown?: string | null,
): Promise<MessageRow[]> {
  let clearedAfter: string | null = null;
  if (viewerUserId) {
    if (clearedAfterKnown !== undefined) {
      clearedAfter = clearedAfterKnown;
    } else {
      const { data: clearRow } = await supabase
        .from('user_conversation_clears')
        .select('cleared_at')
        .eq('user_id', viewerUserId)
        .eq('conversation_id', conversationId)
        .maybeSingle();
      clearedAfter = (clearRow as { cleared_at?: string } | null)?.cleared_at ?? null;
    }
  }

  let query = supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (clearedAfter) {
    query = query.gt('created_at', clearedAfter);
  }

  if (beforeDate) {
    query = query.lt('created_at', beforeDate);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as MessageRow[];
}

/** Hide all messages in this thread for the current user only (other participant unchanged). */
export async function clearConversationHistoryForMe(conversationId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const { error } = await supabase.from('user_conversation_clears').upsert(
    {
      user_id: session.user.id,
      conversation_id: conversationId,
      cleared_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,conversation_id' },
  );
  if (error) throw error;
}

/**
 * Send a message and update the conversation's last_message preview.
 */
export async function sendMessage(
  conversationId: string,
  senderId: string,
  text: string,
  replyToMessageId?: string | null,
): Promise<MessageRow> {
  const payload: {
    conversation_id: string;
    sender_id: string;
    text: string;
    reply_to_message_id?: string;
  } = { conversation_id: conversationId, sender_id: senderId, text };

  if (replyToMessageId) {
    payload.reply_to_message_id = replyToMessageId;
  }

  const { data: msg, error: msgError } = await supabase
    .from('messages')
    .insert(payload)
    .select('*')
    .single();

  if (msgError) throw msgError;

  emitChatMessage(msg as MessageRow);

  return msg as MessageRow;
}

/**
 * Mark all unread messages from peer as read in a conversation.
 */
export async function markMessagesAsRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_messages_read', {
    p_conversation_id: conversationId,
  });
  if (error) console.warn('Failed to mark messages as read:', error.message);
}

/**
 * Fetch users the current user follows (for "New Chat" screen).
 */
/** True if this user has blocked incoming DMs (others cannot send them new messages). */
export async function getUserIncomingMessagesDisabled(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('users')
    .select('incoming_messages_disabled')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return false;
  return !!(data as { incoming_messages_disabled?: boolean }).incoming_messages_disabled;
}

export async function getFollowedUsers(
  userId: string,
  searchQuery?: string,
): Promise<
  {
    id: string;
    display_name: string;
    avatar_url: string | null;
    is_premium: boolean;
    incoming_messages_disabled?: boolean;
  }[]
> {
  // Get IDs of followed users
  const { data: follows, error: fErr } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId);

  if (fErr) throw fErr;
  if (!follows || follows.length === 0) return [];

  const ids = follows.map((f: any) => f.following_id);

  let query = supabase
    .from('users')
    .select('id, display_name, avatar_url, is_premium, incoming_messages_disabled')
    .in('id', ids)
    .order('display_name', { ascending: true });

  if (searchQuery && searchQuery.trim()) {
    query = query.ilike('display_name', `%${searchQuery.trim()}%`);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as any[];
}
