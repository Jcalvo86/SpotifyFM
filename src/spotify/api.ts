import { getValidAccessToken, logout, refreshAccessToken } from './auth';
import type {
  PagingObject,
  SpotifyDevice,
  SpotifyEpisode,
  SpotifyPlaybackState,
  SpotifyPlaylist,
  SpotifyShow,
  SpotifyTrack,
  SpotifyUser,
} from './types';

const API_BASE = 'https://api.spotify.com/v1';

export class SpotifyApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function spotifyFetch<T>(
  path: string,
  options: RequestInit = {},
  attempt = 0
): Promise<T> {
  const token = await getValidAccessToken();
  if (!token) {
    throw new SpotifyApiError('Sesión de Spotify expirada. Volvé a iniciar sesión.', 401);
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  if (response.status === 401 && attempt === 0) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return spotifyFetch<T>(path, options, attempt + 1);
    }
    logout();
    throw new SpotifyApiError('Sesión expirada. Conectá tu cuenta nuevamente.', 401);
  }

  if (response.status === 429 && attempt < 2) {
    const retryAfterSec = Number(response.headers.get('Retry-After') ?? '2');
    await delay(Math.min(Math.max(retryAfterSec, 1), 10) * 1000);
    return spotifyFetch<T>(path, options, attempt + 1);
  }

  if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt < 1) {
    await delay(1000);
    return spotifyFetch<T>(path, options, attempt + 1);
  }

  if (response.status === 204 || response.status === 202) {
    return undefined as T;
  }

  const text = await response.text();
  if (!response.ok) {
    let message = `Error de Spotify (${response.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      if (text) message = text;
    }
    throw new SpotifyApiError(message, response.status);
  }

  if (!text) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return undefined as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined as T;
  }
}

export async function getCurrentUser(): Promise<SpotifyUser> {
  return spotifyFetch<SpotifyUser>('/me');
}

export async function getDevices(): Promise<SpotifyDevice[]> {
  const data = await spotifyFetch<{ devices: SpotifyDevice[] }>('/me/player/devices');
  return data.devices ?? [];
}

export async function transferPlayback(deviceId: string, play = false): Promise<void> {
  await spotifyFetch<void>('/me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play }),
  });
}

export async function getPlaybackState(): Promise<SpotifyPlaybackState | null> {
  // CRÍTICO: additional_types=track,episode es obligatorio para recibir episodios de podcast
  const data = await spotifyFetch<SpotifyPlaybackState | undefined>(
    '/me/player?additional_types=track,episode'
  );
  return data ?? null;
}

export async function playUris(params: {
  deviceId?: string | null;
  uris: string[];
  positionMs?: number;
}): Promise<void> {
  const query = params.deviceId ? `?device_id=${encodeURIComponent(params.deviceId)}` : '';
  const body: { uris: string[]; position_ms?: number } = { uris: params.uris };
  if (typeof params.positionMs === 'number' && params.positionMs >= 0) {
    body.position_ms = Math.floor(params.positionMs);
  }
  await spotifyFetch<void>(`/me/player/play${query}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function playContext(params: {
  deviceId?: string | null;
  contextUri: string;
}): Promise<void> {
  const query = params.deviceId ? `?device_id=${encodeURIComponent(params.deviceId)}` : '';
  await spotifyFetch<void>(`/me/player/play${query}`, {
    method: 'PUT',
    body: JSON.stringify({ context_uri: params.contextUri }),
  });
}

export async function setShuffle(state: boolean, deviceId?: string | null): Promise<void> {
  const params = new URLSearchParams({ state: String(state) });
  if (deviceId) params.set('device_id', deviceId);
  await spotifyFetch<void>(`/me/player/shuffle?${params.toString()}`, { method: 'PUT' });
}

export async function resumePlayback(deviceId?: string | null): Promise<void> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch<void>(`/me/player/play${query}`, { method: 'PUT' });
}

export async function pausePlayback(deviceId?: string | null): Promise<void> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch<void>(`/me/player/pause${query}`, { method: 'PUT' });
}

export async function skipToNext(deviceId?: string | null): Promise<void> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch<void>(`/me/player/next${query}`, { method: 'POST' });
}

export async function skipToPrevious(deviceId?: string | null): Promise<void> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch<void>(`/me/player/previous${query}`, { method: 'POST' });
}

export async function seekToPosition(positionMs: number, deviceId?: string | null): Promise<void> {
  const params = new URLSearchParams({
    position_ms: String(Math.max(0, Math.floor(positionMs))),
  });
  if (deviceId) params.set('device_id', deviceId);
  await spotifyFetch<void>(`/me/player/seek?${params.toString()}`, { method: 'PUT' });
}

export async function setPlaybackVolume(volumePercent: number, deviceId?: string | null): Promise<void> {
  const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
  const params = new URLSearchParams({ volume_percent: String(clamped) });
  if (deviceId) params.set('device_id', deviceId);
  await spotifyFetch<void>(`/me/player/volume?${params.toString()}`, { method: 'PUT' });
}

export async function setRepeatMode(
  state: 'off' | 'track' | 'context',
  deviceId?: string | null
): Promise<void> {
  const params = new URLSearchParams({ state });
  if (deviceId) params.set('device_id', deviceId);
  await spotifyFetch<void>(`/me/player/repeat?${params.toString()}`, { method: 'PUT' });
}

export async function getUserPlaylists(limit = 50): Promise<SpotifyPlaylist[]> {
  const data = await spotifyFetch<PagingObject<SpotifyPlaylist | null>>(`/me/playlists?limit=${limit}`);
  return (data.items ?? []).filter((pl): pl is SpotifyPlaylist => Boolean(pl && pl.id));
}

interface PlaylistTrackItem {
  item?: SpotifyTrack | null;
  track?: SpotifyTrack | null;
}

export async function getPlaylistTracks(playlistId: string, maxTracks = 200): Promise<SpotifyTrack[]> {
  const tracks: SpotifyTrack[] = [];
  let offset = 0;
  const pageSize = 100;

  while (tracks.length < maxTracks) {
    const page = await spotifyFetch<PagingObject<PlaylistTrackItem | null>>(
      `/playlists/${encodeURIComponent(playlistId)}/items?limit=${pageSize}&offset=${offset}&market=from_token`
    );

    for (const entry of page.items ?? []) {
      const candidate = entry?.item ?? entry?.track;
      if (
        candidate &&
        candidate.type === 'track' &&
        !candidate.is_local &&
        candidate.is_playable !== false &&
        candidate.uri
      ) {
        tracks.push(candidate);
      }
    }

    if (!page.next || (page.items?.length ?? 0) === 0) break;
    offset += pageSize;
  }

  return tracks.slice(0, maxTracks);
}

interface SavedShowItem {
  show: SpotifyShow | null;
}

export async function getSavedShows(limit = 50): Promise<SpotifyShow[]> {
  const data = await spotifyFetch<PagingObject<SavedShowItem | null>>(`/me/shows?limit=${limit}`);
  return (data.items ?? [])
    .map((item) => item?.show ?? null)
    .filter((show): show is SpotifyShow => Boolean(show && show.id));
}

export async function searchShows(query: string, limit = 12): Promise<SpotifyShow[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await spotifyFetch<{ shows: PagingObject<SpotifyShow | null> }>(
    `/search?q=${encodeURIComponent(trimmed)}&type=show&limit=${limit}`
  );
  return (data.shows?.items ?? []).filter((show): show is SpotifyShow => Boolean(show && show.id));
}

export async function getShowEpisodes(showId: string, limit = 15): Promise<SpotifyEpisode[]> {
  const data = await spotifyFetch<PagingObject<SpotifyEpisode | null>>(
    `/shows/${encodeURIComponent(showId)}/episodes?limit=${limit}`
  );
  return (data.items ?? []).filter((ep): ep is SpotifyEpisode => Boolean(ep && ep.id && ep.uri));
}
