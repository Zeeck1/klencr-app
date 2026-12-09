import { useCallback, useEffect, useState } from 'react';
import { savePost, unsavePost } from '../lib/api';

export function useSavePost(postId: string, initialSaved = false) {
  const [saved, setSaved] = useState(initialSaved);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSaved(initialSaved);
  }, [initialSaved, postId]);

  const toggle = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    const next = !saved;
    setSaved(next);
    try {
      if (next) await savePost(postId);
      else await unsavePost(postId);
    } catch {
      setSaved(!next);
      throw new Error('Could not update collected post');
    } finally {
      setBusy(false);
    }
  }, [busy, postId, saved]);

  return { saved, busy, toggle, setSaved };
}
