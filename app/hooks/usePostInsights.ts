import { useCallback, useEffect, useState } from 'react';
import {
  fetchPostById,
  fetchComments,
  getPostCollectors,
  getReactionUsers,
  type CollectorRow,
  type ReactorRow,
} from '../lib/api';
import type { Comment, QuestionWithAnswers } from '../types/database';

export function usePostInsights(postId: string | null) {
  const [post, setPost] = useState<QuestionWithAnswers | null>(null);
  const [reactors, setReactors] = useState<ReactorRow[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [collectors, setCollectors] = useState<CollectorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (!postId) {
        setPost(null);
        setReactors([]);
        setComments([]);
        setCollectors([]);
        setError(null);
        return;
      }

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [postData, reactorRows, commentRows, collectorRows] = await Promise.all([
          fetchPostById(postId),
          getReactionUsers(postId, 200),
          fetchComments(postId),
          getPostCollectors(postId).catch(() => [] as CollectorRow[]),
        ]);

        setPost(postData);
        setReactors(reactorRows);
        setComments(commentRows);
        setCollectors(collectorRows);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load insights');
        setPost(null);
        setReactors([]);
        setComments([]);
        setCollectors([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [postId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  return {
    post,
    reactors,
    comments,
    collectors,
    loading,
    refreshing,
    error,
    refresh: () => load(true),
  };
}
