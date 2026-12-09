import { useEffect, useState } from 'react';
import { resolveVideoPosterUri } from '../lib/videoThumbnail';

/** Poster frame from video file (or stored video_thumbnail_url) — not post image_url. */
export function useVideoPoster(
  videoUrl: string | null | undefined,
  storedThumbnailUrl?: string | null,
): { posterUri: string | null; loading: boolean } {
  const [posterUri, setPosterUri] = useState<string | null>(storedThumbnailUrl ?? null);
  const [loading, setLoading] = useState(Boolean(videoUrl && !storedThumbnailUrl));

  useEffect(() => {
    if (!videoUrl) {
      setPosterUri(null);
      setLoading(false);
      return;
    }
    if (storedThumbnailUrl) {
      setPosterUri(storedThumbnailUrl);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    void resolveVideoPosterUri(videoUrl, null).then((uri) => {
      if (cancelled) return;
      if (uri) setPosterUri(uri);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [videoUrl, storedThumbnailUrl]);

  return { posterUri, loading };
}
