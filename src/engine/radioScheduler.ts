import type { SpotifyEpisode, SpotifyTrack } from '../spotify/types';
import type {
  ActiveEpisodeState,
  EpisodeCandidate,
  RadioMode,
  RadioStation,
  RundownDisplayMode,
  RundownItem,
  StationProgress,
} from '../types/radio';
import { buildEpisodeSegments, parseEpisodeChapters } from './chapterParser';

export interface MusicBlockResult {
  tracks: SpotifyTrack[];
  updatedRecentUris: string[];
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pickMusicBlock(
  allTracks: SpotifyTrack[],
  songsPerBlock: number,
  recentTrackUris: string[],
  shuffle: boolean
): MusicBlockResult {
  if (allTracks.length === 0) {
    return { tracks: [], updatedRecentUris: [] };
  }

  const count = Math.min(Math.max(1, songsPerBlock), allTracks.length);
  const recentSet = new Set(recentTrackUris);
  let pool = allTracks.filter((t) => !recentSet.has(t.uri));

  // Si ya recorrimos toda la playlist, reiniciamos el historial reciente
  let resetRecent = false;
  if (pool.length < count) {
    const remaining = shuffle ? shuffleArray(pool) : pool;
    const needed = count - remaining.length;
    const usedIds = new Set(remaining.map((t) => t.uri));
    const freshPool = allTracks.filter((t) => !usedIds.has(t.uri));
    const orderedFresh = shuffle ? shuffleArray(freshPool) : freshPool;
    const selected = [...remaining, ...orderedFresh.slice(0, needed)];
    resetRecent = true;
    return {
      tracks: selected,
      updatedRecentUris: resetRecent ? selected.map((t) => t.uri) : [],
    };
  }

  pool = shuffle ? shuffleArray(pool) : pool;
  const selected = pool.slice(0, count);
  return {
    tracks: selected,
    updatedRecentUris: [...recentTrackUris, ...selected.map((t) => t.uri)],
  };
}

export interface ShowWithEpisodes {
  showId: string;
  showName: string;
  showImage?: string;
  episodes: SpotifyEpisode[];
}

export function isEpisodeNearEnd(positionMs: number, durationMs: number): boolean {
  if (durationMs <= 0) return false;
  const nearEndThresholdMs = Math.max(5_000, Math.min(90_000, Math.floor(durationMs * 0.1)));
  return positionMs >= durationMs - nearEndThresholdMs;
}

export function buildEpisodeQueue(
  showsWithEpisodes: ShowWithEpisodes[],
  progress: StationProgress
): EpisodeCandidate[] {
  const completedSet = new Set(progress.completedEpisodeIds);
  const candidates: EpisodeCandidate[] = [];

  for (const show of showsWithEpisodes) {
    for (const ep of show.episodes) {
      if (completedSet.has(ep.id)) continue;
      if (ep.resume_point?.fully_played) continue;

      const isActive = progress.activeEpisode?.episodeId === ep.id;
      const initialPositionMs = isActive
        ? progress.activeEpisode!.positionMs
        : ep.resume_point?.resume_position_ms ?? 0;

      if (isEpisodeNearEnd(initialPositionMs, ep.duration_ms)) continue;

      candidates.push({
        episodeId: ep.id,
        showId: show.showId,
        showName: show.showName,
        title: ep.name,
        uri: ep.uri,
        image: ep.images?.[0]?.url ?? show.showImage,
        durationMs: ep.duration_ms,
        initialPositionMs,
        releaseDate: ep.release_date,
        description: ep.description || ep.html_description || '',
        isInProgress: isActive || initialPositionMs > 10_000,
      });
    }
  }

  candidates.sort((a, b) => {
    // 1. El episodio activo guardado tiene prioridad máxima para terminarlo antes de cambiar de podcast
    const aIsActive = progress.activeEpisode?.episodeId === a.episodeId ? 1 : 0;
    const bIsActive = progress.activeEpisode?.episodeId === b.episodeId ? 1 : 0;
    if (aIsActive !== bIsActive) return bIsActive - aIsActive;

    // 2. Más reciente primero por release_date (YYYY-MM-DD)
    return b.releaseDate.localeCompare(a.releaseDate);
  });

  return candidates;
}

export function pickNextEpisode(
  showsWithEpisodes: ShowWithEpisodes[],
  progress: StationProgress
): EpisodeCandidate | null {
  // Si hay un episodio activo que todavía no terminó, lo retomamos directamente
  if (
    progress.activeEpisode &&
    !progress.completedEpisodeIds.includes(progress.activeEpisode.episodeId) &&
    !isEpisodeNearEnd(progress.activeEpisode.positionMs, progress.activeEpisode.durationMs)
  ) {
    const active = progress.activeEpisode;
    return {
      episodeId: active.episodeId,
      showId: active.showId,
      showName: active.showName,
      title: active.title,
      uri: active.uri,
      image: active.image,
      durationMs: active.durationMs,
      initialPositionMs: active.positionMs,
      releaseDate: active.releaseDate,
      description: '',
      isInProgress: true,
    };
  }

  const queue = buildEpisodeQueue(showsWithEpisodes, progress);
  return queue[0] ?? null;
}

export function candidateToActiveEpisode(candidate: EpisodeCandidate) {
  return {
    episodeId: candidate.episodeId,
    showId: candidate.showId,
    showName: candidate.showName,
    title: candidate.title,
    uri: candidate.uri,
    image: candidate.image,
    durationMs: candidate.durationMs,
    positionMs: candidate.initialPositionMs,
    releaseDate: candidate.releaseDate,
    chapters: parseEpisodeChapters(candidate.description, candidate.durationMs),
  };
}

export interface BuildRadioRundownParams {
  station: RadioStation;
  mode: RadioMode;
  playlistTracks: SpotifyTrack[];
  currentMusicBlock: SpotifyTrack[];
  currentTrackIndex: number;
  currentEpisode: ActiveEpisodeState | null;
  upcomingEpisodes: EpisodeCandidate[];
  recentTrackUris: string[];
  rundownMode?: RundownDisplayMode;
  playedHistory?: RundownItem[];
  maxItems?: number;
}

export function buildRadioRundown({
  station,
  mode,
  playlistTracks,
  currentMusicBlock,
  currentTrackIndex,
  currentEpisode,
  upcomingEpisodes,
  recentTrackUris,
  rundownMode = 'shift_played',
  playedHistory = [],
  maxItems = 24,
}: BuildRadioRundownParams): RundownItem[] {
  const items: RundownItem[] = [];
  if (rundownMode === 'keep_played' && playedHistory.length > 0) {
    for (const prevItem of playedHistory.slice(-10)) {
      items.push({ ...prevItem, isCurrent: false, isPlayed: true });
    }
  }
  const usedTrackUris = new Set<string>(recentTrackUris);
  currentMusicBlock.forEach((t) => usedTrackUris.add(t.uri));

  let trackPool = playlistTracks.filter((t) => !usedTrackUris.has(t.uri));
  let poolCursor = 0;

  const takeNextTrack = (): SpotifyTrack | null => {
    if (playlistTracks.length === 0) return null;
    if (poolCursor >= trackPool.length) {
      // Reiniciamos el pool si agotamos las canciones disponibles
      trackPool = playlistTracks;
      poolCursor = 0;
    }
    const track = trackPool[poolCursor] ?? null;
    poolCursor += 1;
    return track;
  };

  let musicSeq = 0;
  const pushMusicSlots = (
    count: number,
    blockReason: 'intro' | 'between_segments' | 'between_podcasts'
  ) => {
    for (let i = 0; i < count && items.length < maxItems; i++) {
      const track = takeNextTrack();
      musicSeq += 1;
      items.push({
        kind: 'music',
        key: `m-${blockReason}-${musicSeq}-${track?.id ?? 'ctx'}`,
        blockReason,
        isCurrent: false,
        track,
        label: track?.name ?? `Canción de ${station.playlistName}`,
        subtitle: track
          ? (track.artists ?? []).map((a) => a.name).join(', ')
          : station.playlistName,
        image: track?.album?.images?.[0]?.url ?? station.playlistImage,
        durationMs: track?.duration_ms,
      });
    }
  };

  // 1. Si estamos en tanda musical actual, mostrar primero las canciones restantes de esa tanda
  if (mode === 'PLAYING_MUSIC') {
    if (currentMusicBlock.length > 0) {
      const startIdx = rundownMode === 'keep_played' ? 0 : currentTrackIndex;
      for (let i = startIdx; i < currentMusicBlock.length && items.length < maxItems; i++) {
        const track = currentMusicBlock[i];
        items.push({
          kind: 'music',
          key: `cur-m-${track.id}-${i}`,
          blockReason: 'intro',
          isCurrent: i === currentTrackIndex,
          isPlayed: rundownMode === 'keep_played' && i < currentTrackIndex,
          track,
          label: track.name,
          subtitle: (track.artists ?? []).map((a) => a.name).join(', '),
          image: track.album?.images?.[0]?.url ?? station.playlistImage,
          durationMs: track.duration_ms,
        });
      }
    } else {
      // Fallback por context_uri: mostrar placeholders de la tanda actual
      const remainingCount = Math.max(1, station.songsBetweenPodcasts - currentTrackIndex);
      for (let i = 0; i < remainingCount && items.length < maxItems; i++) {
        musicSeq += 1;
        items.push({
          kind: 'music',
          key: `cur-ctx-${i}`,
          blockReason: 'intro',
          isCurrent: i === 0,
          track: null,
          label: `Canción de ${station.playlistName}`,
          subtitle: station.playlistName,
          image: station.playlistImage,
        });
      }
    }
  } else if (mode !== 'PLAYING_PODCAST') {
    // IDLE / PAUSED antes de arrancar: la estación empieza con tanda musical
    pushMusicSlots(station.songsBetweenPodcasts, 'intro');
  }

  // 2. Armar lista ordenada de episodios (primero el activo si no está en upcomingEpisodes)
  const episodesQueue: EpisodeCandidate[] = [...upcomingEpisodes];
  if (
    currentEpisode &&
    !episodesQueue.some((e) => e.episodeId === currentEpisode.episodeId)
  ) {
    episodesQueue.unshift({
      episodeId: currentEpisode.episodeId,
      showId: currentEpisode.showId,
      showName: currentEpisode.showName,
      title: currentEpisode.title,
      uri: currentEpisode.uri,
      image: currentEpisode.image,
      durationMs: currentEpisode.durationMs,
      initialPositionMs: currentEpisode.positionMs,
      releaseDate: currentEpisode.releaseDate,
      description: '',
      isInProgress: true,
    });
  }

  const episodesToShow = episodesQueue.slice(0, 3);

  for (let epIdx = 0; epIdx < episodesToShow.length && items.length < maxItems; epIdx++) {
    const ep = episodesToShow[epIdx];
    const isActiveEp = currentEpisode?.episodeId === ep.episodeId;
    const chapters = isActiveEp
      ? currentEpisode!.chapters
      : parseEpisodeChapters(ep.description, ep.durationMs);
    const startMs = isActiveEp ? currentEpisode!.positionMs : ep.initialPositionMs;

    const segments = buildEpisodeSegments(
      ep.durationMs,
      startMs,
      chapters,
      station.podcastBlockMinutes,
      station.preferChapters
    );

    if (epIdx > 0) {
      pushMusicSlots(station.songsBetweenPodcasts, 'between_podcasts');
    }

    for (let segIdx = 0; segIdx < segments.length && items.length < maxItems; segIdx++) {
      const seg = segments[segIdx];
      if (segIdx > 0) {
        pushMusicSlots(station.songsBetweenSegments, 'between_segments');
        if (items.length >= maxItems) break;
      }

      items.push({
        kind: 'podcast_segment',
        key: `pod-${ep.episodeId}-${seg.index}`,
        isCurrent: mode === 'PLAYING_PODCAST' && isActiveEp && segIdx === 0,
        episode: ep,
        segment: seg,
      });
    }
  }

  return items;
}
