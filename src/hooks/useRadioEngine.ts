import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getNextCutPoint } from '../engine/chapterParser';
import {
  buildEpisodeQueue,
  buildRadioRundown,
  candidateToActiveEpisode,
  isEpisodeNearEnd,
  pickMusicBlock,
  pickNextEpisode,
  type ShowWithEpisodes,
} from '../engine/radioScheduler';
import { createBackgroundInterval } from '../engine/workerTimer';
import {
  getDevices,
  getPlaybackState,
  getPlaylistTracks,
  getShowEpisodes,
  pausePlayback,
  playContext,
  playUris,
  resumePlayback,
  seekToPosition,
  setPlaybackVolume,
  setRepeatMode,
  setShuffle,
  skipToNext,
  skipToPrevious,
  SpotifyApiError,
  transferPlayback,
} from '../spotify/api';
import { redirectToSpotifyLogin } from '../spotify/auth';
import type { SpotifyDevice, SpotifyPlaybackState, SpotifyTrack } from '../spotify/types';
import { useSpotifyWebPlayer } from '../spotify/webPlayback';
import {
  getStationProgress,
  loadSelectedDeviceId,
  saveSelectedDeviceId,
  saveStationProgress,
} from '../storage/stationsStore';
import type {
  ActiveEpisodeState,
  CutPoint,
  EpisodeCandidate,
  RadioMode,
  RadioStation,
  RundownDisplayMode,
  RundownItem,
  StationProgress,
} from '../types/radio';

export interface RadioEngineState {
  mode: RadioMode;
  playback: SpotifyPlaybackState | null;
  devices: SpotifyDevice[];
  selectedDeviceId: string | null;
  currentMusicBlock: SpotifyTrack[];
  currentTrackIndex: number;
  currentEpisode: ActiveEpisodeState | null;
  cutPoint: CutPoint | null;
  upcomingEpisodes: EpisodeCandidate[];
  noNewEpisodesNotice: boolean;
  isLoading: boolean;
  error: string | null;
}

export function useRadioEngine(
  station: RadioStation | null,
  isAuthenticated: boolean,
  rundownMode: RundownDisplayMode = 'shift_played'
) {
  const [mode, setMode] = useState<RadioMode>('IDLE');
  const [playback, setPlayback] = useState<SpotifyPlaybackState | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(() => loadSelectedDeviceId());
  const [currentMusicBlock, setCurrentMusicBlock] = useState<SpotifyTrack[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<SpotifyTrack[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(0);
  const [currentEpisode, setCurrentEpisode] = useState<ActiveEpisodeState | null>(null);
  const [cutPoint, setCutPoint] = useState<CutPoint | null>(null);
  const [upcomingEpisodes, setUpcomingEpisodes] = useState<EpisodeCandidate[]>([]);
  const [sessionHistory, setSessionHistory] = useState<RundownItem[]>([]);
  const [noNewEpisodesNotice, setNoNewEpisodesNotice] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [displayProgressMs, setDisplayProgressMs] = useState<number>(0);

  const progressAnchorRef = useRef<{
    baseMs: number;
    syncedAt: number;
    durationMs: number;
    isPlaying: boolean;
  }>({
    baseMs: 0,
    syncedAt: Date.now(),
    durationMs: 0,
    isPlaying: false,
  });

  const syncProgressAnchor = useCallback(
    (baseMs: number, durationMs: number, isPlaying: boolean) => {
      const safeBase = Math.max(0, baseMs);
      progressAnchorRef.current = {
        baseMs: safeBase,
        syncedAt: Date.now(),
        durationMs: Math.max(0, durationMs),
        isPlaying,
      };
      setDisplayProgressMs(safeBase);
    },
    []
  );

  const {
    webDeviceId,
    webPlayerReady,
    needsStreamingReauth,
    activateWebPlayer,
    resumeWebPlayer,
    pauseWebPlayer,
    seekWebPlayer,
    setWebPlayerVolume,
  } = useSpotifyWebPlayer(isAuthenticated);

  const isUsingWebPlayer = useCallback(
    () => Boolean(webDeviceId && (deviceIdRef.current === webDeviceId || !deviceIdRef.current)),
    [webDeviceId]
  );

  const cachedTracksRef = useRef<{ playlistId: string; tracks: SpotifyTrack[] } | null>(null);
  const cachedShowsRef = useRef<{ stationId: string; data: ShowWithEpisodes[] } | null>(null);
  const playlistContextFallbackRef = useRef<boolean>(false);
  const contextPlayedUrisRef = useRef<string[]>([]);
  const activeMusicBlockTargetCountRef = useRef<number>(2);
  const transitionLockRef = useRef<boolean>(false);
  const modeRef = useRef<RadioMode>(mode);
  const stationRef = useRef<RadioStation | null>(station);
  const musicBlockRef = useRef<SpotifyTrack[]>(currentMusicBlock);
  const episodeRef = useRef<ActiveEpisodeState | null>(currentEpisode);
  const cutPointRef = useRef<CutPoint | null>(cutPoint);
  const deviceIdRef = useRef<string | null>(selectedDeviceId);
  const activeDeviceMetaRef = useRef<SpotifyDevice | null>(null);
  const lastPausedModeRef = useRef<'PLAYING_MUSIC' | 'PLAYING_PODCAST'>('PLAYING_MUSIC');

  modeRef.current = mode;
  stationRef.current = station;
  musicBlockRef.current = currentMusicBlock;
  episodeRef.current = currentEpisode;
  cutPointRef.current = cutPoint;
  deviceIdRef.current = selectedDeviceId;

  const appendHistory = useCallback((items: RundownItem[]) => {
    if (items.length === 0) return;
    setSessionHistory((prev) => [...prev, ...items].slice(-12));
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!isAuthenticated) return [];
    try {
      const apiList = await getDevices();
      const list = [...apiList];
      if (webDeviceId && !list.some((d) => d.id === webDeviceId)) {
        list.unshift({
          id: webDeviceId,
          name: 'SpotifyFM (Chrome)',
          type: 'Computer',
          is_active: false,
          is_private_session: false,
          is_restricted: false,
          volume_percent: 80,
        });
      }
      setDevices(list);

      const savedId = deviceIdRef.current;
      const savedStillExists = savedId && list.some((d) => d.id === savedId);
      if (!savedStillExists) {
        const active = list.find((d) => d.is_active && d.id) ?? list.find((d) => d.id);
        const nextId = active?.id ?? null;
        setSelectedDeviceId(nextId);
        saveSelectedDeviceId(nextId);
      }
      return list;
    } catch (err) {
      console.warn('No se pudieron cargar los dispositivos:', err);
      return [];
    }
  }, [isAuthenticated, webDeviceId]);

  const selectDevice = useCallback(async (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    saveSelectedDeviceId(deviceId);
    try {
      await transferPlayback(deviceId, modeRef.current === 'PLAYING_MUSIC' || modeRef.current === 'PLAYING_PODCAST');
      await refreshDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo transferir la reproducción.');
    }
  }, [refreshDevices]);

  const runPlayWithActivation = useCallback(
    async (
      deviceId: string,
      commandLabel: string,
      playFn: (targetDeviceId?: string) => Promise<void>
    ) => {
      try {
        await playFn(deviceId);
      } catch (err) {
        if (
          err instanceof SpotifyApiError &&
          err.message.toLowerCase().includes('restriction violated')
        ) {
          await transferPlayback(deviceId, true).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 500));
          try {
            await playFn(undefined);
            return;
          } catch (retryErr) {
            if (
              retryErr instanceof SpotifyApiError &&
              retryErr.message.toLowerCase().includes('restriction violated')
            ) {
              const dev = activeDeviceMetaRef.current;
              const devLabel = dev ? `${dev.name} (${dev.type})` : deviceId;
              const isWebPlayer =
                dev?.name?.toLowerCase().includes('web player') ||
                dev?.type?.toLowerCase().includes('web');
              const hint = isWebPlayer
                ? 'En Chrome/Edge, el Web Player de open.spotify.com bloquea autoplay remoto hasta que toques Play una vez en esa pestaña (o usá la app de Spotify Desktop/celular).'
                : 'Abrí esa app de Spotify, dale Play 1 segundo manualmente para despertarla (o elegí otro dispositivo abajo a la derecha) y verificá que tu cuenta tenga Spotify Premium.';
              throw new Error(
                `Spotify rechazó el comando "${commandLabel}" en "${devLabel}" (Restriction violated). ${hint}`
              );
            }
            throw retryErr;
          }
        }
        throw err;
      }
    },
    []
  );

  const ensureDevice = useCallback(async (): Promise<string> => {
    await activateWebPlayer();

    if (
      deviceIdRef.current &&
      ((activeDeviceMetaRef.current?.id === deviceIdRef.current &&
        activeDeviceMetaRef.current.is_active) ||
        (deviceIdRef.current === webDeviceId && webPlayerReady))
    ) {
      return deviceIdRef.current;
    }

    const list = await refreshDevices();
    const available = list.filter((d) => d.id && !d.is_restricted);
    const saved = deviceIdRef.current
      ? available.find((d) => d.id === deviceIdRef.current)
      : undefined;
    const active = available.find((d) => d.is_active);
    const webDev = webDeviceId ? available.find((d) => d.id === webDeviceId) : undefined;
    const chosen = (saved?.is_active ? saved : undefined) ?? active ?? saved ?? webDev ?? available[0];

    if (!chosen?.id) {
      if (needsStreamingReauth) {
        throw new Error(
          'No hay ningún dispositivo de Spotify abierto. Tocá "Activar reproductor en Chrome" en el menú de dispositivos para escuchar directamente en el navegador.'
        );
      }
      throw new Error(
        'No hay ningún dispositivo de Spotify disponible. Abrí Spotify en tu PC o celular y volvé a intentar.'
      );
    }
    activeDeviceMetaRef.current = chosen;
    if (chosen.id !== deviceIdRef.current) {
      setSelectedDeviceId(chosen.id);
      saveSelectedDeviceId(chosen.id);
    }
    if (!chosen.is_active) {
      await transferPlayback(chosen.id, false).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    return chosen.id;
  }, [activateWebPlayer, needsStreamingReauth, refreshDevices, webDeviceId, webPlayerReady]);

  const loadStationMedia = useCallback(async (targetStation: RadioStation, forceRefresh = false) => {
    let tracks: SpotifyTrack[] = [];
    if (!forceRefresh && cachedTracksRef.current?.playlistId === targetStation.playlistId) {
      tracks = cachedTracksRef.current.tracks;
    } else {
      try {
        tracks = await getPlaylistTracks(targetStation.playlistId);
        playlistContextFallbackRef.current = false;
      } catch (err) {
        if (err instanceof SpotifyApiError && err.status === 403) {
          playlistContextFallbackRef.current = true;
          tracks = [];
        } else {
          throw err;
        }
      }
      cachedTracksRef.current = { playlistId: targetStation.playlistId, tracks };
    }

    let showsData: ShowWithEpisodes[];
    if (!forceRefresh && cachedShowsRef.current?.stationId === targetStation.id) {
      showsData = cachedShowsRef.current.data;
    } else {
      showsData = await Promise.all(
        targetStation.shows.map(async (show) => ({
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          episodes: await getShowEpisodes(show.id, 15),
        }))
      );
      cachedShowsRef.current = { stationId: targetStation.id, data: showsData };
    }

    const progress = getStationProgress(targetStation.id);
    const queue = buildEpisodeQueue(showsData, progress);
    setPlaylistTracks(tracks);
    setUpcomingEpisodes(queue);
    if (progress.activeEpisode) {
      setCurrentEpisode(progress.activeEpisode);
    }

    return { tracks, showsData, progress, queue };
  }, []);

  const refreshEpisodes = useCallback(async () => {
    if (!station || !isAuthenticated) return;
    setIsLoading(true);
    setError(null);
    try {
      await loadStationMedia(station, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar episodios.');
    } finally {
      setIsLoading(false);
    }
  }, [station, isAuthenticated, loadStationMedia]);

  // Cargar episodios, dispositivos y estado inicial de reproducción
  useEffect(() => {
    if (!isAuthenticated) return;
    void refreshDevices();
    void getPlaybackState()
      .then((state) => {
        if (state) setPlayback(state);
      })
      .catch(() => undefined);
  }, [isAuthenticated, refreshDevices]);

  useEffect(() => {
    if (webDeviceId) {
      void refreshDevices();
    }
  }, [webDeviceId, refreshDevices]);

  useEffect(() => {
    setError(null);
    setNoNewEpisodesNotice(false);
    setCurrentMusicBlock([]);
    setCurrentTrackIndex(0);
    setCutPoint(null);
    setSessionHistory([]);

    if (!station || !isAuthenticated) {
      setUpcomingEpisodes([]);
      setCurrentEpisode(null);
      setMode('IDLE');
      return;
    }

    const progress = getStationProgress(station.id);
    setCurrentEpisode(progress.activeEpisode);
    setMode('IDLE');

    void (async () => {
      try {
        await loadStationMedia(station, false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar la estación.');
      }
    })();
  }, [station?.id, isAuthenticated, loadStationMedia]);

  const startMusicBlock = useCallback(
    async (
      targetStation: RadioStation,
      explicitDeviceId?: string,
      songCountOverride?: number
    ) => {
      const deviceId = explicitDeviceId ?? (await ensureDevice());
      const { tracks, progress } = await loadStationMedia(targetStation, false);
      const songCount = Math.max(
        1,
        songCountOverride ?? targetStation.songsBetweenPodcasts ?? targetStation.songsPerBlock ?? 2
      );
      activeMusicBlockTargetCountRef.current = songCount;

      if (tracks.length === 0) {
        if (!playlistContextFallbackRef.current) {
          throw new Error('La playlist seleccionada no tiene canciones reproducibles.');
        }
        // Fallback para playlists externas con restricción 403 en /items
        await setShuffle(targetStation.shufflePlaylist, deviceId).catch(() => undefined);
        await runPlayWithActivation(deviceId, 'música (contexto)', (targetId) =>
          playContext({
            deviceId: targetId,
            contextUri: `spotify:playlist:${targetStation.playlistId}`,
          })
        );
        contextPlayedUrisRef.current = [];
        setCurrentMusicBlock([]);
        setCurrentTrackIndex(0);
        setCutPoint(null);
        lastPausedModeRef.current = 'PLAYING_MUSIC';
        setMode('PLAYING_MUSIC');
        return;
      }

      const { tracks: blockTracks, updatedRecentUris } = pickMusicBlock(
        tracks,
        songCount,
        progress.recentTrackUris,
        targetStation.shufflePlaylist
      );

      const nextProgress: StationProgress = {
        ...progress,
        recentTrackUris: updatedRecentUris,
      };
      saveStationProgress(targetStation.id, nextProgress);

      try {
        await runPlayWithActivation(deviceId, 'música (URIs)', (targetId) =>
          playUris({
            deviceId: targetId,
            uris: blockTracks.map((t) => t.uri),
          })
        );
        contextPlayedUrisRef.current = [];
        setCurrentMusicBlock(blockTracks);
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes('restriction violated')) {
          await setShuffle(targetStation.shufflePlaylist, deviceId).catch(() => undefined);
          await runPlayWithActivation(deviceId, 'música (contexto)', (targetId) =>
            playContext({
              deviceId: targetId,
              contextUri: `spotify:playlist:${targetStation.playlistId}`,
            })
          );
          contextPlayedUrisRef.current = [];
          setCurrentMusicBlock([]);
        } else {
          throw err;
        }
      }

      setCurrentTrackIndex(0);
      setCutPoint(null);
      lastPausedModeRef.current = 'PLAYING_MUSIC';
      setMode('PLAYING_MUSIC');
      syncProgressAnchor(0, blockTracks[0]?.duration_ms ?? 0, true);
    },
    [ensureDevice, loadStationMedia, runPlayWithActivation, syncProgressAnchor]
  );

  const startPodcastBlock = useCallback(
    async (
      targetStation: RadioStation,
      explicitDeviceId?: string,
      specificEpisode?: EpisodeCandidate
    ) => {
      const deviceId = explicitDeviceId ?? (await ensureDevice());
      const { showsData, progress } = await loadStationMedia(targetStation, false);

      const candidate = specificEpisode ?? pickNextEpisode(showsData, progress);
      if (!candidate) {
        setNoNewEpisodesNotice(true);
        await startMusicBlock(targetStation, deviceId);
        return;
      }

      setNoNewEpisodesNotice(false);
      if (modeRef.current === 'PLAYING_MUSIC' && musicBlockRef.current.length > 0) {
        appendHistory(
          musicBlockRef.current.map((t, i) => ({
            kind: 'music',
            key: `hist-m-${t.id}-${Date.now()}-${i}`,
            blockReason: 'between_segments',
            isCurrent: false,
            isPlayed: true,
            track: t,
            label: t.name,
            subtitle: (t.artists ?? []).map((a) => a.name).join(', '),
            image: t.album?.images?.[0]?.url ?? targetStation.playlistImage,
            durationMs: t.duration_ms,
          }))
        );
      }
      const activeEp = candidateToActiveEpisode(candidate);
      const nextCut = getNextCutPoint(
        activeEp.positionMs,
        activeEp.durationMs,
        activeEp.chapters,
        targetStation.podcastBlockMinutes,
        targetStation.preferChapters
      );

      const nextProgress: StationProgress = {
        ...progress,
        activeEpisode: activeEp,
      };
      saveStationProgress(targetStation.id, nextProgress);

      await runPlayWithActivation(deviceId, 'podcast', (targetId) =>
        playUris({
          deviceId: targetId,
          uris: [activeEp.uri],
          positionMs: activeEp.positionMs,
        })
      );

      setCurrentEpisode(activeEp);
      setCutPoint(nextCut);
      setCurrentMusicBlock([]);
      setCurrentTrackIndex(0);
      lastPausedModeRef.current = 'PLAYING_PODCAST';
      setMode('PLAYING_PODCAST');
      setUpcomingEpisodes(buildEpisodeQueue(showsData, nextProgress));
      syncProgressAnchor(activeEp.positionMs, activeEp.durationMs, true);
    },
    [ensureDevice, loadStationMedia, runPlayWithActivation, startMusicBlock, syncProgressAnchor]
  );

  const startStation = useCallback(async () => {
    if (!station) return;
    setIsLoading(true);
    setError(null);
    try {
      const deviceId = await ensureDevice();
      await startMusicBlock(station, deviceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la radio.');
      setMode('ERROR');
    } finally {
      setIsLoading(false);
    }
  }, [station, ensureDevice, startMusicBlock]);

  const togglePlayPause = useCallback(async () => {
    if (!station) return;
    setError(null);
    const prevMode = modeRef.current;
    try {
      if (prevMode === 'IDLE' || prevMode === 'ERROR') {
        await startStation();
        return;
      }

      const deviceId = deviceIdRef.current;
      if (prevMode === 'PAUSED') {
        setMode(lastPausedModeRef.current);
        const handledLocally = isUsingWebPlayer() ? await resumeWebPlayer() : false;
        if (!handledLocally) {
          await resumePlayback(deviceId);
        }
      } else {
        lastPausedModeRef.current =
          prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
        setMode('PAUSED');
        const handledLocally = isUsingWebPlayer() ? await pauseWebPlayer() : false;
        if (!handledLocally) {
          await pausePlayback(deviceId);
        }
      }
    } catch (err) {
      setMode(prevMode);
      setError(err instanceof Error ? err.message : 'Error al pausar o reanudar.');
    }
  }, [station, startStation, isUsingWebPlayer, resumeWebPlayer, pauseWebPlayer]);

  const playPlayback = useCallback(async () => {
    if (!station) return;
    setError(null);
    const prevMode = modeRef.current;
    try {
      if (prevMode === 'IDLE' || prevMode === 'ERROR') {
        await startStation();
        return;
      }
      const deviceId = deviceIdRef.current;
      if (prevMode === 'PAUSED') {
        setMode(lastPausedModeRef.current);
        const handledLocally = isUsingWebPlayer() ? await resumeWebPlayer() : false;
        if (!handledLocally) {
          await resumePlayback(deviceId);
        }
        return;
      }
      // Already playing: do not restart current track or podcast chapter
      return;
    } catch (err) {
      setMode(prevMode);
      setError(err instanceof Error ? err.message : 'Error al reproducir.');
    }
  }, [station, startStation, isUsingWebPlayer, resumeWebPlayer]);

  const pausePlaybackOnly = useCallback(async () => {
    if (!station) return;
    setError(null);
    const prevMode = modeRef.current;
    try {
      const deviceId = deviceIdRef.current;
      if (prevMode === 'PLAYING_MUSIC' || prevMode === 'PLAYING_PODCAST') {
        lastPausedModeRef.current =
          prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
        setMode('PAUSED');
        const handledLocally = isUsingWebPlayer() ? await pauseWebPlayer() : false;
        if (!handledLocally) {
          await pausePlayback(deviceId);
        }
      } else if (prevMode === 'PAUSED') {
        setMode(lastPausedModeRef.current);
        const handledLocally = isUsingWebPlayer() ? await resumeWebPlayer() : false;
        if (!handledLocally) {
          await resumePlayback(deviceId);
        }
      }
    } catch (err) {
      setMode(prevMode);
      setError(err instanceof Error ? err.message : 'Error al pausar.');
    }
  }, [station, isUsingWebPlayer, pauseWebPlayer, resumeWebPlayer]);

  const stopPlayback = useCallback(async () => {
    setError(null);
    const wasPlaying =
      modeRef.current === 'PLAYING_MUSIC' || modeRef.current === 'PLAYING_PODCAST';
    setMode('IDLE');
    setCutPoint(null);
    if (wasPlaying) {
      const handledLocally = isUsingWebPlayer() ? await pauseWebPlayer() : false;
      if (!handledLocally) {
        await pausePlayback(deviceIdRef.current).catch(() => undefined);
      }
    }
  }, [isUsingWebPlayer, pauseWebPlayer]);

  const previousTrack = useCallback(async () => {
    if (!station) return;
    setError(null);
    try {
      await skipToPrevious(deviceIdRef.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo volver a la pista anterior.');
    }
  }, [station]);

  const seekTo = useCallback(async (positionMs: number) => {
    if (!station) return;
    setError(null);
    const clamped = Math.max(0, Math.floor(positionMs));
    const dur =
      playback?.item?.duration_ms ??
      (modeRef.current === 'PLAYING_PODCAST' ? episodeRef.current?.durationMs ?? 0 : 0);

    // Optimistic UI update before network/SDK round-trip
    setPlayback((prev) => (prev ? { ...prev, progress_ms: clamped } : prev));
    syncProgressAnchor(
      clamped,
      dur,
      modeRef.current === 'PLAYING_MUSIC' || modeRef.current === 'PLAYING_PODCAST'
    );
    if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current) {
      setCurrentEpisode((prev) => (prev ? { ...prev, positionMs: clamped } : prev));
    }

    try {
      const handledLocally = isUsingWebPlayer() ? await seekWebPlayer(clamped) : false;
      if (!handledLocally) {
        await seekToPosition(clamped, deviceIdRef.current);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo adelantar/retroceder.');
    }
  }, [station, playback?.item?.duration_ms, syncProgressAnchor, isUsingWebPlayer, seekWebPlayer]);

  const setVolume = useCallback(
    async (volumePercent: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      try {
        if (webDeviceId && (deviceIdRef.current === webDeviceId || !deviceIdRef.current)) {
          await setWebPlayerVolume(clamped);
          void setPlaybackVolume(clamped, webDeviceId).catch(() => undefined);
        } else {
          await setPlaybackVolume(clamped, deviceIdRef.current);
        }
        setPlayback((prev) =>
          prev && prev.device
            ? { ...prev, device: { ...prev.device, volume_percent: clamped } }
            : prev
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cambiar el volumen.');
      }
    },
    [setWebPlayerVolume, webDeviceId]
  );

  const toggleShuffle = useCallback(async () => {
    const nextState = !(playback?.shuffle_state ?? station?.shufflePlaylist ?? false);
    try {
      await setShuffle(nextState, deviceIdRef.current);
      setPlayback((prev) => (prev ? { ...prev, shuffle_state: nextState } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar Shuffle.');
    }
  }, [playback?.shuffle_state, station?.shufflePlaylist]);

  const toggleRepeat = useCallback(async () => {
    const current = playback?.repeat_state ?? 'off';
    const next: 'off' | 'context' | 'track' =
      current === 'off' ? 'context' : current === 'context' ? 'track' : 'off';
    try {
      await setRepeatMode(next, deviceIdRef.current);
      setPlayback((prev) => (prev ? { ...prev, repeat_state: next } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar Repeat.');
    }
  }, [playback?.repeat_state]);

  const switchToPodcastNow = useCallback(async () => {
    if (!station) return;
    setIsLoading(true);
    setError(null);
    transitionLockRef.current = true;
    try {
      await startPodcastBlock(station);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo pasar al podcast.');
    } finally {
      transitionLockRef.current = false;
      setIsLoading(false);
    }
  }, [station, startPodcastBlock]);

  const switchToMusicNow = useCallback(async () => {
    if (!station) return;
    setIsLoading(true);
    setError(null);
    transitionLockRef.current = true;
    try {
      let songCount = station.songsBetweenPodcasts;
      // Si estábamos escuchando podcast, guardamos el progreso actual y usamos la tanda entre segmentos
      if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current) {
        const latestPlayback = await getPlaybackState().catch(() => null);
        const posMs = latestPlayback?.progress_ms ?? episodeRef.current.positionMs;
        const progress = getStationProgress(station.id);

        if (isEpisodeNearEnd(posMs, episodeRef.current.durationMs)) {
          songCount = station.songsBetweenPodcasts;
          const nextProgress: StationProgress = {
            ...progress,
            activeEpisode: null,
            completedEpisodeIds: Array.from(
              new Set([...progress.completedEpisodeIds, episodeRef.current.episodeId])
            ),
          };
          saveStationProgress(station.id, nextProgress);
          setCurrentEpisode(null);
          setCutPoint(null);
          if (cachedShowsRef.current?.stationId === station.id) {
            setUpcomingEpisodes(buildEpisodeQueue(cachedShowsRef.current.data, nextProgress));
          }
        } else {
          songCount = station.songsBetweenSegments;
          const updatedEp: ActiveEpisodeState = {
            ...episodeRef.current,
            positionMs: posMs,
          };
          saveStationProgress(station.id, {
            ...progress,
            activeEpisode: updatedEp,
          });
          setCurrentEpisode(updatedEp);
        }
      }
      await startMusicBlock(station, undefined, songCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo pasar a música.');
    } finally {
      transitionLockRef.current = false;
      setIsLoading(false);
    }
  }, [station, startMusicBlock]);

  const skipCurrentTrack = useCallback(async () => {
    if (!station) return;
    setError(null);
    try {
      if (modeRef.current === 'PLAYING_MUSIC') {
        const blockLen =
          currentMusicBlock.length > 0
            ? currentMusicBlock.length
            : activeMusicBlockTargetCountRef.current;
        const nextIdx = currentTrackIndex + 1;
        if (nextIdx >= blockLen) {
          await switchToPodcastNow();
        } else {
          await skipToNext(deviceIdRef.current);
          setCurrentTrackIndex(nextIdx);
        }
      } else if (modeRef.current === 'PLAYING_PODCAST') {
        setIsLoading(true);
        transitionLockRef.current = true;
        try {
          const ep = episodeRef.current;
          const activeCut = cutPointRef.current;
          let songCount = station.songsBetweenPodcasts;

          if (ep) {
            const progress = getStationProgress(station.id);
            const isLastSegment =
              !activeCut ||
              activeCut.reason === 'episode_end' ||
              activeCut.cutAtMs >= ep.durationMs - 5_000;

            if (isLastSegment) {
              const nextProgress: StationProgress = {
                ...progress,
                activeEpisode: null,
                completedEpisodeIds: Array.from(
                  new Set([...progress.completedEpisodeIds, ep.episodeId])
                ),
              };
              saveStationProgress(station.id, nextProgress);
              setCurrentEpisode(null);
              setCutPoint(null);
              if (cachedShowsRef.current?.stationId === station.id) {
                setUpcomingEpisodes(buildEpisodeQueue(cachedShowsRef.current.data, nextProgress));
              }
              songCount = station.songsBetweenPodcasts;
            } else {
              const nextPosMs = Math.max(ep.positionMs, activeCut.cutAtMs);
              const updatedEp: ActiveEpisodeState = { ...ep, positionMs: nextPosMs };
              const nextProgress: StationProgress = {
                ...progress,
                activeEpisode: updatedEp,
              };
              saveStationProgress(station.id, nextProgress);
              setCurrentEpisode(updatedEp);
              setCutPoint(null);
              if (cachedShowsRef.current?.stationId === station.id) {
                setUpcomingEpisodes(buildEpisodeQueue(cachedShowsRef.current.data, nextProgress));
              }
              songCount = station.songsBetweenSegments;
            }
          }

          await startMusicBlock(station, undefined, songCount);
        } finally {
          transitionLockRef.current = false;
          setIsLoading(false);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo saltar.');
    }
  }, [station, currentTrackIndex, currentMusicBlock.length, switchToPodcastNow, switchToMusicNow]);

  const markEpisodeCompletedAndNext = useCallback(
    async (episodeId: string) => {
      if (!station) return;
      const progress = getStationProgress(station.id);
      const completed = Array.from(new Set([...progress.completedEpisodeIds, episodeId]));
      const nextProgress: StationProgress = {
        ...progress,
        completedEpisodeIds: completed,
        activeEpisode:
          progress.activeEpisode?.episodeId === episodeId ? null : progress.activeEpisode,
      };
      saveStationProgress(station.id, nextProgress);

      if (episodeRef.current?.episodeId === episodeId) {
        setCurrentEpisode(null);
        setCutPoint(null);
      }

      if (cachedShowsRef.current?.stationId === station.id) {
        setUpcomingEpisodes(buildEpisodeQueue(cachedShowsRef.current.data, nextProgress));
      }

      if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current?.episodeId === episodeId) {
        await switchToPodcastNow();
      }
    },
    [station, switchToPodcastNow]
  );

  const playSpecificEpisode = useCallback(
    async (candidate: EpisodeCandidate, startMsOverride?: number) => {
      if (!station) return;
      setIsLoading(true);
      setError(null);
      transitionLockRef.current = true;
      try {
        const targetCandidate: EpisodeCandidate =
          typeof startMsOverride === 'number'
            ? { ...candidate, initialPositionMs: startMsOverride }
            : candidate;
        await startPodcastBlock(station, undefined, targetCandidate);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo reproducir el episodio.');
      } finally {
        transitionLockRef.current = false;
        setIsLoading(false);
      }
    },
    [station, startPodcastBlock]
  );

  // Polling en segundo plano con Web Worker cada 2 segundos
  useEffect(() => {
    if (!isAuthenticated || !station) return;
    if (mode !== 'PLAYING_MUSIC' && mode !== 'PLAYING_PODCAST' && mode !== 'PAUSED') return;

    const stopInterval = createBackgroundInterval(() => {
      if (transitionLockRef.current) return;
      const activeStation = stationRef.current;
      if (!activeStation) return;

      void (async () => {
        try {
          const state = await getPlaybackState();
          if (!state) return;
          setPlayback(state);

          const currentMode = modeRef.current;
          if (currentMode === 'PAUSED') {
            if (state.is_playing) {
              setMode(lastPausedModeRef.current);
            }
            const dur = state.item?.duration_ms ?? episodeRef.current?.durationMs ?? 0;
            syncProgressAnchor(state.progress_ms ?? progressAnchorRef.current.baseMs, dur, state.is_playing);
            return;
          }

          if (currentMode === 'PLAYING_MUSIC') {
            const block = musicBlockRef.current;
            const currentUri = state.item?.uri;
            const durationMs = state.item?.duration_ms ?? 0;
            const progressMs = state.progress_ms ?? 0;
            const remainingMs = durationMs - progressMs;
            syncProgressAnchor(progressMs, durationMs, state.is_playing);

            if (block.length === 0) {
              // Modo fallback por context_uri
              if (currentUri && state.item?.type === 'track') {
                const seen = contextPlayedUrisRef.current;
                if (seen[seen.length - 1] !== currentUri) {
                  seen.push(currentUri);
                }
                setCurrentTrackIndex(Math.max(0, seen.length - 1));
                const reachedCount = seen.length >= activeMusicBlockTargetCountRef.current;
                const finishedLast =
                  reachedCount && state.is_playing && durationMs > 0 && remainingMs <= 2800;
                if (finishedLast) {
                  transitionLockRef.current = true;
                  try {
                    await startPodcastBlock(activeStation);
                  } finally {
                    transitionLockRef.current = false;
                  }
                }
              }
              return;
            }

            const idxInBlock = currentUri ? block.findIndex((t) => t.uri === currentUri) : -1;
            if (idxInBlock >= 0) {
              setCurrentTrackIndex(idxInBlock);
            }

            const lastTrack = block[block.length - 1];
            const isLastTrack = currentUri === lastTrack.uri;

            const finishedLastTrack =
              (isLastTrack && state.is_playing && durationMs > 0 && remainingMs <= 2800) ||
              (!state.is_playing && idxInBlock === block.length - 1 && progressMs === 0);

            if (finishedLastTrack) {
              transitionLockRef.current = true;
              try {
                await startPodcastBlock(activeStation);
              } finally {
                transitionLockRef.current = false;
              }
            }
            return;
          }

          if (currentMode === 'PLAYING_PODCAST') {
            const ep = episodeRef.current;
            const activeCut = cutPointRef.current;
            if (!ep || !activeCut) return;

            const playingThisEpisode =
              state.item?.uri === ep.uri ||
              (state.currently_playing_type === 'episode' &&
                state.item === null &&
                typeof state.progress_ms === 'number');
            const progressMs = playingThisEpisode ? (state.progress_ms ?? ep.positionMs) : ep.positionMs;
            syncProgressAnchor(progressMs, state.item?.duration_ms ?? ep.durationMs, state.is_playing);

            // Guardar progreso continuo
            const updatedEp: ActiveEpisodeState = { ...ep, positionMs: progressMs };
            setCurrentEpisode(updatedEp);
            const stored = getStationProgress(activeStation.id);
            saveStationProgress(activeStation.id, {
              ...stored,
              activeEpisode: updatedEp,
            });

            const reachedEpisodeEnd =
              (playingThisEpisode && progressMs >= ep.durationMs - 3000) ||
              (!state.is_playing && playingThisEpisode && progressMs === 0 && ep.positionMs > 10_000);

            const reachedCutPoint =
              playingThisEpisode && state.is_playing && progressMs >= activeCut.cutAtMs - 1500;

            if (reachedEpisodeEnd || activeCut.reason === 'episode_end' && reachedCutPoint) {
              transitionLockRef.current = true;
              try {
                const latest = getStationProgress(activeStation.id);
                saveStationProgress(activeStation.id, {
                  ...latest,
                  activeEpisode: null,
                  completedEpisodeIds: Array.from(
                    new Set([...latest.completedEpisodeIds, ep.episodeId])
                  ),
                });
                setCurrentEpisode(null);
                await startMusicBlock(
                  activeStation,
                  undefined,
                  activeStation.songsBetweenPodcasts
                );
              } finally {
                transitionLockRef.current = false;
              }
            } else if (reachedCutPoint) {
              transitionLockRef.current = true;
              try {
                const nextPosMs = Math.max(progressMs, activeCut.cutAtMs);
                const advancedEp: ActiveEpisodeState = { ...ep, positionMs: nextPosMs };
                const latest = getStationProgress(activeStation.id);
                saveStationProgress(activeStation.id, {
                  ...latest,
                  activeEpisode: advancedEp,
                });
                setCurrentEpisode(advancedEp);
                await startMusicBlock(
                  activeStation,
                  undefined,
                  activeStation.songsBetweenSegments
                );
              } finally {
                transitionLockRef.current = false;
              }
            }
          }
        } catch (err) {
          console.warn('Error en polling de reproducción:', err);
        }
      })();
    }, 2000);

    return stopInterval;
  }, [isAuthenticated, station?.id, mode, startMusicBlock, startPodcastBlock, syncProgressAnchor]);

  // Interpolación local cada 500ms para que la barra de progreso avance fluido entre polls
  useEffect(() => {
    if (mode !== 'PLAYING_MUSIC' && mode !== 'PLAYING_PODCAST') {
      return;
    }
    const id = window.setInterval(() => {
      const anchor = progressAnchorRef.current;
      if (!anchor.isPlaying) return;
      const elapsed = Date.now() - anchor.syncedAt;
      const next =
        anchor.durationMs > 0
          ? Math.min(anchor.durationMs, anchor.baseMs + elapsed)
          : anchor.baseMs + elapsed;
      setDisplayProgressMs(next);
    }, 500);
    return () => window.clearInterval(id);
  }, [mode]);

  const rundown = useMemo(() => {
    if (!station) return [];
    const progress = getStationProgress(station.id);
    return buildRadioRundown({
      station,
      mode,
      playlistTracks,
      currentMusicBlock,
      currentTrackIndex,
      currentEpisode,
      upcomingEpisodes,
      recentTrackUris: progress.recentTrackUris,
      rundownMode,
      playedHistory: sessionHistory,
    });
  }, [
    station,
    mode,
    playlistTracks,
    currentMusicBlock,
    currentTrackIndex,
    currentEpisode,
    upcomingEpisodes,
    rundownMode,
    sessionHistory,
  ]);

  return {
    mode,
    playback,
    devices,
    selectedDeviceId,
    webPlayerReady,
    needsStreamingReauth,
    reconnectForChromePlayback: () => void redirectToSpotifyLogin(),
    currentMusicBlock,
    currentTrackIndex,
    currentEpisode,
    cutPoint,
    displayProgressMs,
    upcomingEpisodes,
    rundown,
    noNewEpisodesNotice,
    isLoading,
    error,
    startStation,
    togglePlayPause,
    playPlayback,
    pausePlaybackOnly,
    stopPlayback,
    previousTrack,
    seekTo,
    setVolume,
    toggleShuffle,
    toggleRepeat,
    switchToMusicNow,
    switchToPodcastNow,
    skipCurrentTrack,
    markEpisodeCompletedAndNext,
    playSpecificEpisode,
    refreshEpisodes,
    refreshDevices,
    selectDevice,
    clearError: () => setError(null),
  };
}
