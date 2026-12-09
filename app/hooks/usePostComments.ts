import { useState, useEffect, useCallback, useRef } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { fetchComments, addComment } from '../lib/api';
import type { Comment } from '../types/database';

export function usePostComments(postId: string) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  /** When set, the next sent advice is stored as a reply to this comment. */
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const loadComments = useCallback(async () => {
    try {
      setComments(await fetchComments(postId));
    } catch {
      /* ignore */
    }
  }, [postId]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  useEffect(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    const channelName = `comments-${postId}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'comments', filter: `post_id=eq.${postId}` },
        async (payload) => {
          const nc = payload.new as Comment;
          const { data: u } = await supabase
            .from('users')
            .select('display_name, avatar_url, is_premium')
            .eq('id', nc.user_id)
            .single();
          setComments((prev) =>
            prev.some((c) => c.id === nc.id) ? prev : [...prev, { ...nc, user: u ?? undefined }].sort(
              (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
            ),
          );
        },
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [postId]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const parentId = replyTo?.id ?? null;
    setSending(true);
    try {
      await addComment(postId, trimmed, parentId ? { parentId } : undefined);
      setText('');
      setReplyTo(null);
      await loadComments();
    } catch (e: unknown) {
      const msg =
        e instanceof Error
          ? e.message
          : e &&
              typeof e === 'object' &&
              'message' in e &&
              typeof (e as { message: unknown }).message === 'string'
            ? (e as { message: string }).message
            : 'Could not send';
      Alert.alert('Advice not sent', msg);
    } finally {
      setSending(false);
    }
  };

  return { comments, text, setText, sending, handleSend, reload: loadComments, replyTo, setReplyTo };
}
