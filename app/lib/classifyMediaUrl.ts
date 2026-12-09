const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic|heif)(\?|#|$)/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i;

const VIDEO_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
  'vimeo.com',
  'player.vimeo.com',
  'tiktok.com',
  'vm.tiktok.com',
  'instagram.com',
  'www.instagram.com',
]);

const IMAGE_HOST_HINTS = ['i.imgur.com', 'images.unsplash.com', 'pbs.twimg.com', 'cdn.discordapp.com'];

export type MediaKind = 'image' | 'video' | 'link';

export function classifyMediaUrl(rawUrl: string): MediaKind {
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search}`;
    if (IMAGE_EXT_RE.test(path)) return 'image';
    if (VIDEO_EXT_RE.test(path)) return 'video';

    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (VIDEO_HOSTS.has(host) || VIDEO_HOSTS.has(parsed.hostname.toLowerCase())) {
      return 'video';
    }

    if (IMAGE_HOST_HINTS.some((hint) => host === hint || host.endsWith(`.${hint}`))) {
      return 'image';
    }

    if (host === 'imgur.com' && parsed.pathname.startsWith('/a/')) {
      return 'link';
    }
    if (host.endsWith('imgur.com') && parsed.pathname.length > 1) {
      return 'image';
    }
  } catch {
    return 'link';
  }

  return 'link';
}

export function isDirectVideoFile(url: string): boolean {
  try {
    const path = new URL(url).pathname;
    return VIDEO_EXT_RE.test(path);
  } catch {
    return false;
  }
}

export function youtubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      return parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      return parsed.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

export function getVideoPosterUrl(url: string): string | null {
  const ytId = youtubeVideoId(url);
  if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      if (id && /^\d+$/.test(id)) {
        return `https://vumbnail.com/${id}.jpg`;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function getVideoPlatformLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
    if (host.includes('youtube') || host === 'youtu.be') return 'YouTube';
    if (host.includes('vimeo')) return 'Vimeo';
    if (host.includes('tiktok')) return 'TikTok';
    if (host.includes('instagram')) return 'Instagram';
    if (isDirectVideoFile(url)) return 'Video clip';
  } catch {
    return 'Video';
  }
  return 'Video';
}
