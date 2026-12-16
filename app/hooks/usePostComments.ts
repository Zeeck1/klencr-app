import { useState, useEffect, useCallback, useRef } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { fetchComments, addComment, addAiMentionComment, toggleCommentLike } from '../lib/api';
import { emitPostCommentCountChanged } from '../lib/postActions';
import type { Comment } from '../types/database';

type AdviceMentionModel = 'claude' | 'chatgpt' | 'gemini' | 'grok';

export function usePostComments(postId: string) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  /** When set, the next sent advice is stored as a reply to this comment. */
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const loadComments = useCallback(async () => {
    try {
      const next = await fetchComments(postId);
      setComments(next);
      emitPostCommentCountChanged({ postId, commentCount: next.length });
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
          const [{ data: u }, { data: mentionRow }] = await Promise.all([
            supabase
              .from('users')
              .select('display_name, avatar_url, is_premium')
              .eq('id', nc.user_id)
              .single(),
            supabase
              .from('advice_ai_mentions')
              .select('model_name, prompt_text')
              .eq('comment_id', nc.id)
              .maybeSingle(),
          ]);
          setComments((prev) => {
            if (prev.some((c) => c.id === nc.id)) return prev;
            const next = [
              ...prev,
              {
                ...nc,
                user: u ?? undefined,
                ai_mention: mentionRow
                  ? {
                      model_name: mentionRow.model_name as AdviceMentionModel,
                      prompt_text: mentionRow.prompt_text,
                    }
                  : null,
              },
            ].sort(
              (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
            );
            emitPostCommentCountChanged({ postId, commentCount: next.length });
            return next;
          });
        },
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [postId]);

  const handleSend = async (
    mentionModel?: string | null,
    postContext?: string | null,
    modelTier?: 'normal' | 'latest',
  ) => {
    const trimmed = text.trim();
    if ((!trimmed && !mentionModel) || sending) return;
    const parentId = replyTo?.id ?? null;
    setSending(true);
    try {
      if (
        mentionModel === 'claude' ||
        mentionModel === 'chatgpt' ||
        mentionModel === 'gemini' ||
        mentionModel === 'grok'
      ) {
        await addAiMentionComment(postId, mentionModel, trimmed, {
          parentId,
          postContext,
          modelTier,
        });
      } else {
        await addComment(postId, trimmed, parentId ? { parentId } : undefined);
      }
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

  const toggleLike = useCallback(
    async (commentId: string) => {
      const target = comments.find((c) => c.id === commentId);
      if (!target) return;
      const wasLiked = Boolean(target.liked_by_me);
      const prevCount = target.likes_count ?? 0;
      const nextLiked = !wasLiked;
      const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, liked_by_me: nextLiked, likes_count: nextCount } : c,
        ),
      );

      try {
        await toggleCommentLike(commentId, wasLiked);
      } catch (e: unknown) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === commentId ? { ...c, liked_by_me: wasLiked, likes_count: prevCount } : c,
          ),
        );
        const msg =
          e instanceof Error ? e.message : 'Could not update like';
        Alert.alert('Like failed', msg);
      }
    },
    [comments],
  );

  return {
    comments,
    text,
    setText,
    sending,
    handleSend,
    reload: loadComments,
    replyTo,
    setReplyTo,
    toggleLike,
  };
}
