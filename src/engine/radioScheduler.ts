import type { SpotifyEpisode, SpotifyTrack } from '../spotify/types';
import type {
  ActiveEpisodeState,
  EpisodeCandidate,
  MediaProvider,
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

export function findTrackIndexInBlock(
  block: SpotifyTrack[],
  item: SpotifyTrack | SpotifyEpisode | null | undefined
): number {
  if (!item || item.type !== 'track') return -1;

  const byUri = block.findIndex((t) => t.uri === item.uri);
  if (byUri >= 0) return byUri;

  if (item.id) {
    const byId = block.findIndex((t) => t.id === item.id);
    if (byId >= 0) return byId;
  }

  const targetName = item.name?.trim().toLowerCase();
  const targetArtist = item.artists?.[0]?.name?.trim().toLowerCase();
  if (targetName) {
    const byNameAndArtist = block.findIndex((t) => {
      const nameMatch = t.name?.trim().toLowerCase() === targetName;
      if (!nameMatch) return false;
      if (!targetArtist) return true;
      const blockArtist = t.artists?.[0]?.name?.trim().toLowerCase();
      return blockArtist === targetArtist;
    });
    if (byNameAndArtist >= 0) return byNameAndArtist;
  }

  return -1;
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
  provider?: MediaProvider;
  episodes: SpotifyEpisode[];
}

export function isEpisodeNearEnd(positionMs: number, durationMs: number): boolean {
  if (durationMs <= 0) return false;
  const nearEndThresholdMs = Math.max(5_000, Math.min(90_000, Math.floor(durationMs * 0.1)));
  return positionMs >= durationMs - nearEndThresholdMs;
}

/**
 * Marca un episodio como completado y limpia activeEpisode si coincide,
 * para saltar todos sus segmentos restantes y pasar al siguiente episodio.
 */
export function skipEpisodeInProgress(
  progress: StationProgress,
  episodeId: string
): StationProgress {
  const completedEpisodeIds = progress.completedEpisodeIds.includes(episodeId)
    ? progress.completedEpisodeIds
    : [...progress.completedEpisodeIds, episodeId];

  const activeEpisode =
    progress.activeEpisode?.episodeId === episodeId ? null : progress.activeEpisode;

  return {
    ...progress,
    activeEpisode,
    completedEpisodeIds,
  };
}

export function restoreEpisodeInProgress(
  progress: StationProgress,
  episodeId: string,
  restoreActiveEpisode?: ActiveEpisodeState | null
): StationProgress {
  return {
    ...progress,
    activeEpisode:
      restoreActiveEpisode !== undefined && restoreActiveEpisode !== null
        ? restoreActiveEpisode
        : progress.activeEpisode,
    completedEpisodeIds: progress.completedEpisodeIds.filter((id) => id !== episodeId),
  };
}

export function buildEpisodeQueue(
  showsWithEpisodes: ShowWithEpisodes[],
  progress: StationProgress,
  options?: { shufflePodcasts?: boolean }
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
        provider: ep.provider ?? show.provider ?? 'spotify',
      });
    }
  }

  if (options?.shufflePodcasts) {
    const activeId = progress.activeEpisode?.episodeId;
    const activeCandidate = activeId
      ? candidates.find((c) => c.episodeId === activeId)
      : undefined;
    const rest = activeCandidate
      ? candidates.filter((c) => c.episodeId !== activeCandidate.episodeId)
      : candidates;
    const shuffled = shuffleArray(rest);
    return activeCandidate ? [activeCandidate, ...shuffled] : shuffled;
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

export function buildCompletedEpisodes(
  showsWithEpisodes: ShowWithEpisodes[],
  progress: StationProgress
): EpisodeCandidate[] {
  const completedOrder = new Map<string, number>();
  progress.completedEpisodeIds.forEach((id, idx) => {
    completedOrder.set(id, idx);
  });

  const completed: EpisodeCandidate[] = [];
  for (const show of showsWithEpisodes) {
    for (const ep of show.episodes) {
      const isMarkedCompleted = completedOrder.has(ep.id);
      const isFullyPlayed = Boolean(ep.resume_point?.fully_played);
      if (!isMarkedCompleted && !isFullyPlayed) continue;

      completed.push({
        episodeId: ep.id,
        showId: show.showId,
        showName: show.showName,
        title: ep.name,
        uri: ep.uri,
        image: ep.images?.[0]?.url ?? show.showImage,
        durationMs: ep.duration_ms,
        initialPositionMs: 0,
        releaseDate: ep.release_date,
        description: ep.description || ep.html_description || '',
        isInProgress: false,
        provider: ep.provider ?? show.provider ?? 'spotify',
      });
    }
  }

  completed.sort((a, b) => {
    const aIdx = completedOrder.get(a.episodeId) ?? -1;
    const bIdx = completedOrder.get(b.episodeId) ?? -1;
    if (aIdx !== bIdx) return bIdx - aIdx;
    return b.releaseDate.localeCompare(a.releaseDate);
  });

  return completed;
}

export function pickNextEpisode(
  showsWithEpisodes: ShowWithEpisodes[],
  progress: StationProgress,
  options?: { shufflePodcasts?: boolean; preferredNextEpisode?: EpisodeCandidate | null }
): EpisodeCandidate | null {
  // Si hay un episodio activo que todavía no terminó, lo retomamos directamente
  if (
    progress.activeEpisode &&
    !progress.completedEpisodeIds.includes(progress.activeEpisode.episodeId) &&
    !isEpisodeNearEnd(progress.activeEpisode.positionMs, progress.activeEpisode.durationMs)
  ) {
    const active = progress.activeEpisode;
    const matched = showsWithEpisodes
      .flatMap((s) => s.episodes)
      .find((ep) => ep.id === active.episodeId);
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
      description: matched?.description || matched?.html_description || '',
      isInProgress: true,
      chapters: active.chapters,
      provider: active.provider ?? matched?.provider ?? 'spotify',
    };
  }

  if (
    options?.preferredNextEpisode &&
    !progress.completedEpisodeIds.includes(options.preferredNextEpisode.episodeId)
  ) {
    const preferredId = options.preferredNextEpisode.episodeId;
    const existsInShows = showsWithEpisodes.some((s) =>
      s.episodes.some((ep) => ep.id === preferredId)
    );
    if (existsInShows) {
      return options.preferredNextEpisode;
    }
  }

  const queue = buildEpisodeQueue(showsWithEpisodes, progress, {
    shufflePodcasts: options?.shufflePodcasts,
  });
  return queue[0] ?? null;
}

export function candidateToActiveEpisode(candidate: EpisodeCandidate) {
  const parsed = parseEpisodeChapters(candidate.description, candidate.durationMs);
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
    chapters: parsed.length > 0 ? parsed : (candidate.chapters ?? []),
    provider: candidate.provider ?? 'spotify',
  };
}

export interface BuildRadioRundownParams {
  station: RadioStation;
  mode: RadioMode;
  lastActiveMode?: 'PLAYING_MUSIC' | 'PLAYING_PODCAST';
  currentPlaybackItem?: SpotifyTrack | SpotifyEpisode | null;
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
  lastActiveMode,
  currentPlaybackItem,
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
  const effectiveMode = mode === 'PAUSED' && lastActiveMode ? lastActiveMode : mode;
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
    blockReason: 'intro' | 'between_segments' | 'between_podcasts',
    isPlayed = false
  ) => {
    for (let i = 0; i < count && items.length < maxItems; i++) {
      const track = takeNextTrack();
      musicSeq += 1;
      items.push({
        kind: 'music',
        key: `m-${blockReason}-${musicSeq}-${track?.id ?? 'ctx'}`,
        blockReason,
        isCurrent: false,
        ...(isPlayed ? { isPlayed: true } : {}),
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
  if (effectiveMode === 'PLAYING_MUSIC') {
    if (currentMusicBlock.length > 0) {
      const safeTrackIdx = Math.min(Math.max(0, currentTrackIndex), currentMusicBlock.length - 1);
      const startIdx = rundownMode === 'keep_played' ? 0 : safeTrackIdx;
      for (let i = startIdx; i < currentMusicBlock.length && items.length < maxItems; i++) {
        const track = currentMusicBlock[i];
        items.push({
          kind: 'music',
          key: `cur-m-${track.id}-${i}`,
          blockReason: 'intro',
          isCurrent: i === safeTrackIdx,
          isPlayed: rundownMode === 'keep_played' && i < safeTrackIdx,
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
        const activeTrack =
          i === 0 && currentPlaybackItem?.type === 'track' ? currentPlaybackItem : null;
        items.push({
          kind: 'music',
          key: `cur-ctx-${i}`,
          blockReason: 'intro',
          isCurrent: i === 0,
          track: activeTrack,
          label: activeTrack?.name ?? `Canción de ${station.playlistName}`,
          subtitle: activeTrack
            ? (activeTrack.artists ?? []).map((a) => a.name).join(', ')
            : station.playlistName,
          image: activeTrack?.album?.images?.[0]?.url ?? station.playlistImage,
          durationMs: activeTrack?.duration_ms,
        });
      }
    }
  } else if (effectiveMode !== 'PLAYING_PODCAST') {
    // IDLE / PAUSED antes de arrancar: la estación empieza con tanda musical
    pushMusicSlots(station.songsBetweenPodcasts, 'intro');
  }

  // 2. Armar lista ordenada de episodios (siempre colocando el activo al frente)
  const episodesQueue: EpisodeCandidate[] = [...upcomingEpisodes];
  if (currentEpisode) {
    const existingEpIdx = episodesQueue.findIndex(
      (e) => e.episodeId === currentEpisode.episodeId
    );
    if (existingEpIdx > 0) {
      const [activeCandidate] = episodesQueue.splice(existingEpIdx, 1);
      episodesQueue.unshift(activeCandidate);
    } else if (existingEpIdx === -1) {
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
        chapters: currentEpisode.chapters,
      });
    }
  }

  const episodesToShow = episodesQueue.slice(0, 3);

  for (let epIdx = 0; epIdx < episodesToShow.length && items.length < maxItems; epIdx++) {
    const ep = episodesToShow[epIdx];
    const isActiveEp = currentEpisode?.episodeId === ep.episodeId;
    const parsedFromDesc = parseEpisodeChapters(ep.description, ep.durationMs);
    const chapters = isActiveEp
      ? currentEpisode!.chapters.length > 0
        ? currentEpisode!.chapters
        : parsedFromDesc
      : parsedFromDesc.length > 0
        ? parsedFromDesc
        : (ep.chapters ?? []);
    const startMs = isActiveEp ? currentEpisode!.positionMs : ep.initialPositionMs;

    const allSegments = buildEpisodeSegments(
      ep.durationMs,
      0,
      chapters,
      station.podcastBlockMinutes,
      station.preferChapters
    );
    const segments =
      isActiveEp && effectiveMode === 'PLAYING_PODCAST' && allSegments.length === 0
        ? [
            {
              index: 1,
              total: 1,
              title: chapters[chapters.length - 1]?.title ?? 'Final',
              startMs: Math.min(startMs, ep.durationMs),
              endMs: ep.durationMs,
              cutReason: 'episode_end' as const,
            },
          ]
        : allSegments;

    let activeSegIdx = segments.findIndex((s) => startMs >= s.startMs && startMs < s.endMs);
    if (activeSegIdx < 0) {
      activeSegIdx =
        startMs >= (segments[segments.length - 1]?.startMs ?? 0)
          ? Math.max(0, segments.length - 1)
          : 0;
    }

    const startSegIdx = isActiveEp && rundownMode === 'keep_played' ? 0 : activeSegIdx;

    if (epIdx > 0) {
      pushMusicSlots(station.songsBetweenPodcasts, 'between_podcasts');
    }

    for (let segIdx = startSegIdx; segIdx < segments.length && items.length < maxItems; segIdx++) {
      const seg = segments[segIdx];
      if (segIdx > startSegIdx) {
        const isPlayedMusic = isActiveEp && rundownMode === 'keep_played' && segIdx <= activeSegIdx;
        pushMusicSlots(station.songsBetweenSegments, 'between_segments', isPlayedMusic);
        if (items.length >= maxItems) break;
      }

      items.push({
        kind: 'podcast_segment',
        key: `pod-${ep.episodeId}-${seg.index}`,
        isCurrent: effectiveMode === 'PLAYING_PODCAST' && isActiveEp && segIdx === activeSegIdx,
        isPlayed: isActiveEp && rundownMode === 'keep_played' && segIdx < activeSegIdx,
        episode: ep,
        segment: seg,
      });
    }
  }

  return items;
}
