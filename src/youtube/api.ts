import type { SpotifyEpisode, SpotifyTrack } from '../spotify/types';
import {
  disconnectYouTubeGoogle,
  getValidYouTubeAccessToken,
  getYouTubeApiKey,
  saveStoredYouTubeProfile,
} from './auth';
import {
  buildYouTubeVideoUri,
  MIN_YOUTUBE_PODCAST_DURATION_MS,
  parseIso8601DurationMs,
  parseYouTubeChannelInput,
  parseYouTubePlaylistId,
  type YouTubeChannel,
  type YouTubePlaylist,
  type YouTubePreviewVideo,
  type YouTubeSearchFilter,
  type YouTubeSourceSearchResult,
  type YouTubeUserProfile,
} from './types';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

export class YouTubeApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface YtThumbnailSet {
  default?: { url: string };
  medium?: { url: string };
  high?: { url: string };
}

function pickBestThumbnail(thumbs?: YtThumbnailSet): string | undefined {
  return thumbs?.high?.url ?? thumbs?.medium?.url ?? thumbs?.default?.url;
}

async function ytFetch<T>(
  endpoint: string,
  params: Record<string, string>,
  requireOAuth = false
): Promise<T> {
  const token = getValidYouTubeAccessToken();
  const apiKey = getYouTubeApiKey();

  if (requireOAuth && !token) {
    throw new YouTubeApiError(
      401,
      'Conectá tu cuenta de Google en Configuración para ver tus playlists y suscripciones de YouTube.'
    );
  }
  if (!token && !apiKey) {
    throw new YouTubeApiError(
      401,
      'Configurá una API Key de YouTube o conectá tu cuenta de Google en Configuración.'
    );
  }

  const query = new URLSearchParams(params);
  if (!token && apiKey) {
    query.set('key', apiKey);
  } else if (apiKey && !requireOAuth) {
    query.set('key', apiKey);
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${YT_API_BASE}/${endpoint}?${query.toString()}`, { headers });

  if (!res.ok) {
    let message = `Error de YouTube API (${res.status})`;
    let reason = '';
    try {
      const errJson = (await res.json()) as {
        error?: { message?: string; errors?: Array<{ reason?: string }> };
      };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
      reason = errJson?.error?.errors?.[0]?.reason ?? '';
    } catch {
      // ignore json parse error
    }

    if (res.status === 401 && token) {
      disconnectYouTubeGoogle();
      throw new YouTubeApiError(
        401,
        'Tu sesión de Google/YouTube expiró. Volvé a conectar tu cuenta en Configuración.'
      );
    }
    if (res.status === 403 && reason === 'quotaExceeded') {
      throw new YouTubeApiError(
        403,
        'Se alcanzó la cuota diaria de YouTube Data API v3 para esta API Key. Intentá más tarde o conectá tu cuenta OAuth.'
      );
    }
    throw new YouTubeApiError(res.status, message);
  }

  return (await res.json()) as T;
}

interface YtListResponse<T> {
  items?: T[];
  nextPageToken?: string;
}

interface YtPlaylistResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    thumbnails?: YtThumbnailSet;
  };
  contentDetails?: {
    itemCount?: number;
  };
}

interface YtChannelResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: YtThumbnailSet;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

interface YtSubscriptionResource {
  snippet?: {
    title?: string;
    description?: string;
    thumbnails?: YtThumbnailSet;
    resourceId?: {
      channelId?: string;
    };
  };
}

interface YtSearchResource {
  id?: {
    kind?: string;
    playlistId?: string;
    channelId?: string;
  };
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    thumbnails?: YtThumbnailSet;
  };
}

interface YtPlaylistItemResource {
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    channelId?: string;
    channelTitle?: string;
    videoOwnerChannelId?: string;
    videoOwnerChannelTitle?: string;
    thumbnails?: YtThumbnailSet;
    resourceId?: {
      videoId?: string;
    };
  };
  contentDetails?: {
    videoId?: string;
    videoPublishedAt?: string;
  };
}

interface YtVideoResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    channelId?: string;
    channelTitle?: string;
    thumbnails?: YtThumbnailSet;
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    embeddable?: boolean;
    privacyStatus?: string;
  };
}

function mapPlaylist(item: YtPlaylistResource): YouTubePlaylist {
  return {
    id: item.id,
    title: item.snippet?.title ?? 'Playlist de YouTube',
    description: item.snippet?.description ?? '',
    image: pickBestThumbnail(item.snippet?.thumbnails),
    channelTitle: item.snippet?.channelTitle ?? 'YouTube',
    itemCount: item.contentDetails?.itemCount ?? 0,
  };
}

export async function getMyYouTubeProfile(): Promise<YouTubeUserProfile | null> {
  const data = await ytFetch<YtListResponse<YtChannelResource>>(
    'channels',
    { part: 'snippet', mine: 'true' },
    true
  );
  const first = data.items?.[0];
  if (!first) {
    saveStoredYouTubeProfile(null);
    return null;
  }
  const profile: YouTubeUserProfile = {
    id: first.id,
    title: first.snippet?.title ?? 'Cuenta de YouTube',
    image: pickBestThumbnail(first.snippet?.thumbnails),
  };
  saveStoredYouTubeProfile(profile);
  return profile;
}

export async function getMyYouTubePlaylists(): Promise<YouTubePlaylist[]> {
  const data = await ytFetch<YtListResponse<YtPlaylistResource>>(
    'playlists',
    {
      part: 'snippet,contentDetails',
      mine: 'true',
      maxResults: '50',
    },
    true
  );
  return (data.items ?? []).map(mapPlaylist);
}

export async function getMyYouTubeSubscriptions(): Promise<YouTubeChannel[]> {
  const data = await ytFetch<YtListResponse<YtSubscriptionResource>>(
    'subscriptions',
    {
      part: 'snippet',
      mine: 'true',
      maxResults: '50',
      order: 'alphabetical',
    },
    true
  );
  return (data.items ?? [])
    .map((item): YouTubeChannel | null => {
      const id = item.snippet?.resourceId?.channelId;
      if (!id) return null;
      return {
        id,
        title: item.snippet?.title ?? 'Canal de YouTube',
        description: item.snippet?.description ?? '',
        image: pickBestThumbnail(item.snippet?.thumbnails),
      };
    })
    .filter((c): c is YouTubeChannel => c !== null);
}

const channelPlaylistsCache = new Map<string, YouTubePlaylist[]>();
const sourceSearchCache = new Map<string, YouTubeSourceSearchResult[]>();
const sourcePreviewCache = new Map<string, YouTubePreviewVideo[]>();

async function enrichPlaylistItemCounts(playlists: YouTubePlaylist[]): Promise<YouTubePlaylist[]> {
  const missingIds = Array.from(
    new Set(playlists.filter((p) => p.itemCount === 0).map((p) => p.id))
  );
  if (missingIds.length === 0) return playlists;

  try {
    const countsById = new Map<string, number>();
    for (let i = 0; i < missingIds.length; i += 50) {
      const chunk = missingIds.slice(i, i + 50);
      const data = await ytFetch<YtListResponse<YtPlaylistResource>>('playlists', {
        part: 'contentDetails',
        id: chunk.join(','),
      });
      for (const item of data.items ?? []) {
        if (typeof item.contentDetails?.itemCount === 'number') {
          countsById.set(item.id, item.contentDetails.itemCount);
        }
      }
    }

    return playlists.map((pl) => {
      const count = countsById.get(pl.id);
      return count !== undefined ? { ...pl, itemCount: count } : pl;
    });
  } catch {
    return playlists;
  }
}

export async function searchYouTubePlaylists(query: string): Promise<YouTubePlaylist[]> {
  if (!query.trim()) return [];
  const data = await ytFetch<YtListResponse<YtSearchResource>>('search', {
    part: 'snippet',
    type: 'playlist',
    q: query.trim(),
    maxResults: '15',
  });
  const playlists = (data.items ?? [])
    .map((item): YouTubePlaylist | null => {
      const id = item.id?.playlistId;
      if (!id) return null;
      return {
        id,
        title: item.snippet?.title ?? 'Playlist',
        description: item.snippet?.description ?? '',
        image: pickBestThumbnail(item.snippet?.thumbnails),
        channelTitle: item.snippet?.channelTitle ?? 'YouTube',
        itemCount: 0,
      };
    })
    .filter((p): p is YouTubePlaylist => p !== null);

  return enrichPlaylistItemCounts(playlists);
}

export async function getYouTubeChannelPlaylists(channelId: string): Promise<YouTubePlaylist[]> {
  const cached = channelPlaylistsCache.get(channelId);
  if (cached) return cached;

  const data = await ytFetch<YtListResponse<YtPlaylistResource>>('playlists', {
    part: 'snippet,contentDetails',
    channelId,
    maxResults: '50',
  });
  const playlists = (data.items ?? []).map(mapPlaylist);
  channelPlaylistsCache.set(channelId, playlists);
  return playlists;
}

export async function searchYouTubeSources(
  query: string,
  filter: YouTubeSearchFilter = 'all'
): Promise<YouTubeSourceSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const cacheKey = `${filter}:${trimmed.toLowerCase()}`;
  const cached = sourceSearchCache.get(cacheKey);
  if (cached) return cached;

  const data = await ytFetch<YtListResponse<YtSearchResource>>('search', {
    part: 'snippet',
    type: filter === 'all' ? 'channel,playlist' : filter,
    q: trimmed,
    maxResults: '20',
  });

  const results: YouTubeSourceSearchResult[] = [];
  const playlistResults: YouTubePlaylist[] = [];

  for (const item of data.items ?? []) {
    if (item.id?.channelId) {
      results.push({
        kind: 'channel',
        id: item.id.channelId,
        title: item.snippet?.title ?? 'Canal',
        description: item.snippet?.description ?? '',
        image: pickBestThumbnail(item.snippet?.thumbnails),
      });
    } else if (item.id?.playlistId) {
      const playlist: YouTubePlaylist = {
        id: item.id.playlistId,
        title: item.snippet?.title ?? 'Playlist',
        description: item.snippet?.description ?? '',
        image: pickBestThumbnail(item.snippet?.thumbnails),
        channelTitle: item.snippet?.channelTitle ?? 'YouTube',
        itemCount: 0,
      };
      playlistResults.push(playlist);
      results.push({ kind: 'playlist', ...playlist });
    }
  }

  let finalResults = results;
  if (playlistResults.length > 0) {
    const enriched = await enrichPlaylistItemCounts(playlistResults);
    const enrichedById = new Map(enriched.map((pl) => [pl.id, pl.itemCount]));
    finalResults = results.map((res) =>
      res.kind === 'playlist'
        ? { ...res, itemCount: enrichedById.get(res.id) ?? res.itemCount }
        : res
    );
  }

  sourceSearchCache.set(cacheKey, finalResults);
  return finalResults;
}

export async function getYouTubeSourcePreview(
  sourceId: string,
  sourceKind: 'channel' | 'playlist',
  limit = 8
): Promise<YouTubePreviewVideo[]> {
  const cacheKey = `${sourceKind}:${sourceId}:${limit}`;
  const cached = sourcePreviewCache.get(cacheKey);
  if (cached) return cached;

  let targetPlaylistId = sourceId;
  if (sourceKind === 'channel') {
    const chData = await ytFetch<YtListResponse<YtChannelResource>>('channels', {
      part: 'contentDetails',
      id: sourceId,
    });
    const uploadsId = chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) {
      sourcePreviewCache.set(cacheKey, []);
      return [];
    }
    targetPlaylistId = uploadsId;
  }

  const rawItems = await fetchPlaylistItems(targetPlaylistId, limit);
  const videoIds = Array.from(
    new Set(
      rawItems
        .map((it) => it.contentDetails?.videoId ?? it.snippet?.resourceId?.videoId)
        .filter((id): id is string => Boolean(id))
    )
  );

  if (videoIds.length === 0) {
    sourcePreviewCache.set(cacheKey, []);
    return [];
  }

  const detailsMap = await fetchVideosDetailsBatch(videoIds);
  const previews: YouTubePreviewVideo[] = [];

  for (const videoId of videoIds) {
    const video = detailsMap.get(videoId);
    if (!video) continue;
    if (video.status?.privacyStatus === 'private') continue;
    const title = video.snippet?.title ?? 'Video de YouTube';
    if (title === 'Deleted video' || title === 'Private video') continue;

    const durationMs = parseIso8601DurationMs(video.contentDetails?.duration ?? '');
    const embeddable = video.status?.embeddable !== false;
    const isShort = durationMs > 0 && durationMs < MIN_YOUTUBE_PODCAST_DURATION_MS;

    previews.push({
      id: videoId,
      title,
      channelTitle: video.snippet?.channelTitle ?? 'YouTube',
      image: pickBestThumbnail(video.snippet?.thumbnails),
      durationMs,
      embeddable,
      isShort,
    });
  }

  sourcePreviewCache.set(cacheKey, previews);
  return previews;
}

export async function searchYouTubeChannels(query: string): Promise<YouTubeChannel[]> {
  if (!query.trim()) return [];
  const data = await ytFetch<YtListResponse<YtSearchResource>>('search', {
    part: 'snippet',
    type: 'channel',
    q: query.trim(),
    maxResults: '15',
  });
  return (data.items ?? [])
    .map((item): YouTubeChannel | null => {
      const id = item.id?.channelId;
      if (!id) return null;
      return {
        id,
        title: item.snippet?.title ?? 'Canal',
        description: item.snippet?.description ?? '',
        image: pickBestThumbnail(item.snippet?.thumbnails),
      };
    })
    .filter((c): c is YouTubeChannel => c !== null);
}

export async function resolveYouTubePlaylist(input: string): Promise<YouTubePlaylist> {
  const playlistId = parseYouTubePlaylistId(input);
  if (!playlistId) {
    throw new Error('Pegá una URL válida de playlist de YouTube (con ?list=...) o su ID.');
  }
  const data = await ytFetch<YtListResponse<YtPlaylistResource>>('playlists', {
    part: 'snippet,contentDetails',
    id: playlistId,
  });
  const first = data.items?.[0];
  if (!first) {
    throw new Error('No se encontró la playlist en YouTube o es privada.');
  }
  return mapPlaylist(first);
}

export async function resolveYouTubeSource(input: string): Promise<{
  kind: 'channel' | 'playlist';
  id: string;
  name: string;
  image?: string;
  subtitle?: string;
}> {
  const parsed = parseYouTubeChannelInput(input);
  if (!parsed) {
    throw new Error(
      'Pegá una URL de canal (/@nombre o /channel/UC...) o de playlist (?list=...) de YouTube.'
    );
  }

  if (parsed.type === 'playlist') {
    const pl = await resolveYouTubePlaylist(parsed.value);
    return {
      kind: 'playlist',
      id: pl.id,
      name: pl.title,
      image: pl.image,
      subtitle: `Playlist · ${pl.channelTitle}`,
    };
  }

  const params: Record<string, string> = { part: 'snippet' };
  if (parsed.type === 'id') {
    params.id = parsed.value;
  } else {
    params.forHandle = parsed.value;
  }

  const data = await ytFetch<YtListResponse<YtChannelResource>>('channels', params);
  const channel = data.items?.[0];
  if (!channel) {
    throw new Error('No se encontró ese canal de YouTube.');
  }

  return {
    kind: 'channel',
    id: channel.id,
    name: channel.snippet?.title ?? 'Canal de YouTube',
    image: pickBestThumbnail(channel.snippet?.thumbnails),
    subtitle: channel.snippet?.customUrl ?? 'Canal de YouTube',
  };
}

async function fetchVideosDetailsBatch(videoIds: string[]): Promise<Map<string, YtVideoResource>> {
  const map = new Map<string, YtVideoResource>();
  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    if (chunk.length === 0) continue;
    const data = await ytFetch<YtListResponse<YtVideoResource>>('videos', {
      part: 'snippet,contentDetails,status',
      id: chunk.join(','),
    });
    for (const v of data.items ?? []) {
      map.set(v.id, v);
    }
  }
  return map;
}

async function fetchPlaylistItems(playlistId: string, maxTotal: number): Promise<YtPlaylistItemResource[]> {
  const collected: YtPlaylistItemResource[] = [];
  let pageToken: string | undefined;

  while (collected.length < maxTotal) {
    const pageSize = Math.min(50, maxTotal - collected.length);
    const params: Record<string, string> = {
      part: 'snippet,contentDetails',
      playlistId,
      maxResults: String(pageSize),
    };
    if (pageToken) {
      params.pageToken = pageToken;
    }

    const data = await ytFetch<YtListResponse<YtPlaylistItemResource>>('playlistItems', params);
    const items = data.items ?? [];
    collected.push(...items);

    if (!data.nextPageToken || items.length === 0) break;
    pageToken = data.nextPageToken;
  }

  return collected;
}

export async function getYouTubePlaylistTracks(
  playlistId: string,
  playlistName = 'Playlist de YouTube'
): Promise<SpotifyTrack[]> {
  const rawItems = await fetchPlaylistItems(playlistId, 150);
  const videoIds = Array.from(
    new Set(
      rawItems
        .map((it) => it.contentDetails?.videoId ?? it.snippet?.resourceId?.videoId)
        .filter((id): id is string => Boolean(id))
    )
  );

  if (videoIds.length === 0) return [];

  const detailsMap = await fetchVideosDetailsBatch(videoIds);
  const tracks: SpotifyTrack[] = [];

  for (const videoId of videoIds) {
    const video = detailsMap.get(videoId);
    if (!video) continue;
    if (video.status?.embeddable === false || video.status?.privacyStatus === 'private') continue;
    const durationMs = parseIso8601DurationMs(video.contentDetails?.duration ?? '');
    if (durationMs <= 0) continue;

    const title = video.snippet?.title ?? 'Video de YouTube';
    if (title === 'Deleted video' || title === 'Private video') continue;

    const channelTitle = video.snippet?.channelTitle ?? 'YouTube';
    const image = pickBestThumbnail(video.snippet?.thumbnails);

    tracks.push({
      type: 'track',
      provider: 'youtube',
      id: videoId,
      uri: buildYouTubeVideoUri(videoId),
      name: title,
      duration_ms: durationMs,
      is_playable: true,
      artists: [{ id: video.snippet?.channelId ?? 'yt', name: channelTitle }],
      album: {
        id: playlistId,
        name: playlistName,
        images: image ? [{ url: image }] : [],
      },
    });
  }

  return tracks;
}

export async function getYouTubeSourceEpisodes(
  sourceId: string,
  sourceKind: 'channel' | 'playlist',
  showName: string,
  limit = 20
): Promise<SpotifyEpisode[]> {
  let targetPlaylistId = sourceId;

  if (sourceKind === 'channel') {
    const chData = await ytFetch<YtListResponse<YtChannelResource>>('channels', {
      part: 'contentDetails',
      id: sourceId,
    });
    const uploadsId = chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return [];
    targetPlaylistId = uploadsId;
  }

  // Pedimos el doble para compensar Shorts/clips filtrados
  const rawItems = await fetchPlaylistItems(targetPlaylistId, Math.min(50, limit * 2));
  const videoIds = Array.from(
    new Set(
      rawItems
        .map((it) => it.contentDetails?.videoId ?? it.snippet?.resourceId?.videoId)
        .filter((id): id is string => Boolean(id))
    )
  );

  if (videoIds.length === 0) return [];

  const detailsMap = await fetchVideosDetailsBatch(videoIds);
  const episodes: SpotifyEpisode[] = [];

  for (const videoId of videoIds) {
    const video = detailsMap.get(videoId);
    if (!video) continue;
    if (video.status?.embeddable === false || video.status?.privacyStatus === 'private') continue;

    const durationMs = parseIso8601DurationMs(video.contentDetails?.duration ?? '');
    // Excluir transmisiones sin duración y Shorts/clips < 3 min
    if (durationMs < MIN_YOUTUBE_PODCAST_DURATION_MS) continue;

    const title = video.snippet?.title ?? 'Episodio de YouTube';
    if (title === 'Deleted video' || title === 'Private video') continue;

    const image = pickBestThumbnail(video.snippet?.thumbnails);
    const published = video.snippet?.publishedAt ?? new Date().toISOString();

    episodes.push({
      type: 'episode',
      provider: 'youtube',
      id: videoId,
      uri: buildYouTubeVideoUri(videoId),
      name: title,
      description: video.snippet?.description ?? '',
      duration_ms: durationMs,
      release_date: published.slice(0, 10),
      images: image ? [{ url: image }] : [],
      show: {
        id: sourceId,
        name: showName,
      },
    });

    if (episodes.length >= limit) break;
  }

  return episodes;
}

export interface YouTubeEmbeddabilityReport {
  checkedCount: number;
  embeddableCount: number;
  blockedCount: number;
  sampleBlockedTitles: string[];
}

export async function checkYouTubePlaylistEmbeddability(
  playlistId: string,
  knownBlockedUris: Set<string>,
  sampleLimit = 50
): Promise<YouTubeEmbeddabilityReport> {
  const rawItems = await fetchPlaylistItems(playlistId, sampleLimit);
  const videoIds = Array.from(
    new Set(
      rawItems
        .map((it) => it.contentDetails?.videoId ?? it.snippet?.resourceId?.videoId)
        .filter((id): id is string => Boolean(id))
    )
  );

  if (videoIds.length === 0) {
    return {
      checkedCount: 0,
      embeddableCount: 0,
      blockedCount: 0,
      sampleBlockedTitles: [],
    };
  }

  const detailsMap = await fetchVideosDetailsBatch(videoIds);
  let checkedCount = 0;
  let embeddableCount = 0;
  let blockedCount = 0;
  const sampleBlockedTitles: string[] = [];

  for (const videoId of videoIds) {
    const video = detailsMap.get(videoId);
    if (!video) continue;
    const title = video.snippet?.title ?? 'Video de YouTube';
    if (title === 'Deleted video' || title === 'Private video') continue;
    if (video.status?.privacyStatus === 'private') continue;

    checkedCount += 1;
    const isBlocked =
      video.status?.embeddable === false || knownBlockedUris.has(buildYouTubeVideoUri(videoId));

    if (isBlocked) {
      blockedCount += 1;
      if (sampleBlockedTitles.length < 3) {
        sampleBlockedTitles.push(title);
      }
    } else {
      embeddableCount += 1;
    }
  }

  return {
    checkedCount,
    embeddableCount,
    blockedCount,
    sampleBlockedTitles,
  };
}
