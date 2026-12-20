export interface YouTubePlaylist {
  id: string;
  title: string;
  description: string;
  image?: string;
  channelTitle: string;
  itemCount: number;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  description: string;
  image?: string;
  customUrl?: string;
}

export interface YouTubeUserProfile {
  id: string;
  title: string;
  image?: string;
}

export type YouTubeSearchFilter = 'all' | 'channel' | 'playlist';

export type YouTubeSourceSearchResult =
  | ({ kind: 'channel' } & YouTubeChannel)
  | ({ kind: 'playlist' } & YouTubePlaylist);

export interface YouTubePreviewVideo {
  id: string;
  title: string;
  channelTitle: string;
  image?: string;
  durationMs: number;
  embeddable: boolean;
  isShort: boolean;
}

/** Videos más cortos que 3 minutos se consideran Shorts/clips y se excluyen de podcasts. */
export const MIN_YOUTUBE_PODCAST_DURATION_MS = 180_000;

export function parseIso8601DurationMs(iso: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.trim().match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;

  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);

  if (Number.isNaN(days) || Number.isNaN(hours) || Number.isNaN(minutes) || Number.isNaN(seconds)) {
    return 0;
  }

  return ((days * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
}

export function parseYouTubePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^(PL|UU|FL|RD|OLAK5uy_)[A-Za-z0-9_-]{8,}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalized = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    if (!url.hostname.includes('youtube.com') && !url.hostname.includes('youtu.be')) {
      return null;
    }
    const list = url.searchParams.get('list')?.trim();
    return list || null;
  } catch {
    return null;
  }
}

export function parseYouTubeChannelInput(
  input: string
): { type: 'id' | 'handle' | 'playlist'; value: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const playlistId = parseYouTubePlaylistId(trimmed);
  if (playlistId) {
    return { type: 'playlist', value: playlistId };
  }

  if (/^UC[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
    return { type: 'id', value: trimmed };
  }

  if (/^@[A-Za-z0-9_.-]{2,}$/.test(trimmed)) {
    return { type: 'handle', value: trimmed.slice(1) };
  }

  try {
    const normalized = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    if (!url.hostname.includes('youtube.com') && !url.hostname.includes('youtu.be')) {
      return null;
    }
    const path = url.pathname;
    const channelMatch = path.match(/\/channel\/(UC[A-Za-z0-9_-]+)/);
    if (channelMatch?.[1]) {
      return { type: 'id', value: channelMatch[1] };
    }
    const handleMatch = path.match(/\/@([A-Za-z0-9_.-]+)/);
    if (handleMatch?.[1]) {
      return { type: 'handle', value: handleMatch[1] };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildYouTubeVideoUri(videoId: string): string {
  return `youtube:video:${videoId}`;
}

export function extractYouTubeVideoIdFromUri(uri: string): string | null {
  if (!uri || !uri.startsWith('youtube:video:')) return null;
  const id = uri.slice('youtube:video:'.length).trim();
  return id || null;
}

export function isYouTubeUri(uri: string | undefined | null): boolean {
  return Boolean(uri && uri.startsWith('youtube:video:'));
}
