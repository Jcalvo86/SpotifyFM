import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getNextCutPoint } from '../engine/chapterParser';
import {
  buildCompletedEpisodes,
  buildEpisodeQueue,
  buildRadioRundown,
  candidateToActiveEpisode,
  findTrackIndexInBlock,
  isEpisodeNearEnd,
  pickMusicBlock,
  pickNextEpisode,
  restoreEpisodeInProgress,
  skipEpisodeInProgress,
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
import type {
  SpotifyDevice,
  SpotifyEpisode,
  SpotifyPlayableItem,
  SpotifyPlaybackState,
  SpotifyTrack,
} from '../spotify/types';
import { useSpotifyWebPlayer } from '../spotify/webPlayback';
import {
  addUnembeddableUri,
  getStationProgress,
  loadSelectedDeviceId,
  loadUnembeddableUris,
  saveSelectedDeviceId,
  saveStationProgress,
} from '../storage/stationsStore';
import type {
  ActiveEpisodeState,
  CutPoint,
  EpisodeCandidate,
  LastSkippedEpisode,
  MediaProvider,
  RadioMode,
  RadioStation,
  RundownDisplayMode,
  RundownItem,
  StationProgress,
} from '../types/radio';
import { getYouTubePlaylistTracks, getYouTubeSourceEpisodes } from '../youtube/api';
import { useYouTubeAudioPlayer, type YouTubePlayerSnapshot } from '../youtube/player';
import { extractYouTubeVideoIdFromUri } from '../youtube/types';

function buildShowsCacheKey(shows: RadioStation['shows']): string {
  return shows
    .map((s) => `${s.provider ?? 'spotify'}:${s.sourceKind ?? 'show'}:${s.id}`)
    .join('|');
}

export interface EngineProvidersConfig {
  spotifyEnabled: boolean;
  spotifyAuthenticated: boolean;
  youtubeEnabled: boolean;
  youtubeReady: boolean;
}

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

function buildYouTubePlaybackState(
  item: SpotifyPlayableItem | null,
  snapshot: YouTubePlayerSnapshot,
  shuffleState = false
): SpotifyPlaybackState {
  return {
    device: {
      id: 'youtube-audio',
      is_active: true,
      is_private_session: false,
      is_restricted: false,
      name: 'YouTube Audio',
      type: 'Computer',
      volume_percent: snapshot.volumePercent,
    },
    shuffle_state: shuffleState,
    repeat_state: 'off',
    timestamp: Date.now(),
    progress_ms: snapshot.positionMs,
    is_playing: snapshot.isPlaying,
    currently_playing_type: item?.type === 'episode' ? 'episode' : 'track',
    item,
  };
}

function episodeToPlayableItem(ep: ActiveEpisodeState): SpotifyEpisode {
  return {
    type: 'episode',
    provider: ep.provider ?? 'youtube',
    id: ep.episodeId,
    uri: ep.uri,
    name: ep.title,
    description: '',
    duration_ms: ep.durationMs,
    release_date: ep.releaseDate,
    images: ep.image ? [{ url: ep.image }] : [],
    show: {
      id: ep.showId,
      name: ep.showName,
    },
  };
}

export function useRadioEngine(
  station: RadioStation | null,
  providers: EngineProvidersConfig,
  rundownMode: RundownDisplayMode = 'shift_played'
) {
  const isSpotifyActive = providers.spotifyEnabled && providers.spotifyAuthenticated;
  const isYouTubeActive = providers.youtubeEnabled && providers.youtubeReady;
  const hasAnyProvider = isSpotifyActive || isYouTubeActive;

  const [mode, setMode] = useState<RadioMode>('IDLE');
  const [activeProvider, setActiveProvider] = useState<MediaProvider | null>(null);
  const [playback, setPlayback] = useState<SpotifyPlaybackState | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(() => loadSelectedDeviceId());
  const [currentMusicBlock, setCurrentMusicBlock] = useState<SpotifyTrack[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<SpotifyTrack[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(0);
  const [currentEpisode, setCurrentEpisode] = useState<ActiveEpisodeState | null>(null);
  const [cutPoint, setCutPoint] = useState<CutPoint | null>(null);
  const [upcomingEpisodes, setUpcomingEpisodes] = useState<EpisodeCandidate[]>([]);
  const [completedEpisodes, setCompletedEpisodes] = useState<EpisodeCandidate[]>([]);
  const [lastSkippedEpisode, setLastSkippedEpisode] = useState<LastSkippedEpisode | null>(null);
  const [sessionHistory, setSessionHistory] = useState<RundownItem[]>([]);
  const [noNewEpisodesNotice, setNoNewEpisodesNotice] = useState<boolean>(false);
  const [unembeddableUris, setUnembeddableUris] = useState<string[]>(() => loadUnembeddableUris());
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
    reconnectWebPlayer,
    resumeWebPlayer,
    pauseWebPlayer,
    seekWebPlayer,
    setWebPlayerVolume,
  } = useSpotifyWebPlayer(isSpotifyActive);

  const youtubeEndedHandlerRef = useRef<() => void>(() => {});
  const youtubeEmbedErrorHandlerRef = useRef<(failedUri?: string) => void>(() => {});
  const consecutiveYtSkipsRef = useRef<number>(0);
  const ytPlayer = useYouTubeAudioPlayer(
    providers.youtubeEnabled,
    useCallback(() => {
      youtubeEndedHandlerRef.current();
    }, []),
    useCallback((msg: string, code: number) => {
      if ((code === 101 || code === 150 || code === 100) && activeProviderRef.current === 'youtube') {
        const failedUri = activeYouTubeItemRef.current?.uri;
        if (failedUri) {
          setUnembeddableUris(addUnembeddableUri(failedUri));
        }
        consecutiveYtSkipsRef.current += 1;
        if (consecutiveYtSkipsRef.current <= 12) {
          youtubeEmbedErrorHandlerRef.current(failedUri);
          return;
        }
        setError(
          'Demasiados videos seguidos de YouTube tienen la reproducción embebida deshabilitada. Probá otra playlist o usá Spotify para música.'
        );
        return;
      }
      setError(msg);
    }, []),
    useCallback(() => {
      consecutiveYtSkipsRef.current = 0;
    }, [])
  );

  const webDeviceIdRef = useRef<string | null>(webDeviceId);
  const webPlayerReadyRef = useRef<boolean>(webPlayerReady);
  webDeviceIdRef.current = webDeviceId;
  webPlayerReadyRef.current = webPlayerReady;

  const isUsingWebPlayer = useCallback(
    () =>
      Boolean(
        webDeviceIdRef.current &&
          webPlayerReadyRef.current &&
          (deviceIdRef.current === webDeviceIdRef.current || !deviceIdRef.current)
      ),
    []
  );

  const cachedTracksRef = useRef<{ playlistId: string; provider: MediaProvider; tracks: SpotifyTrack[] } | null>(null);
  const cachedShowsRef = useRef<{ stationId: string; showsKey: string; data: ShowWithEpisodes[] } | null>(null);
  const playlistContextFallbackRef = useRef<boolean>(false);
  const contextPlayedUrisRef = useRef<string[]>([]);
  const activeMusicBlockTargetCountRef = useRef<number>(2);
  const transitionLockRef = useRef<boolean>(false);
  const modeRef = useRef<RadioMode>(mode);
  const activeProviderRef = useRef<MediaProvider | null>(activeProvider);
  const activeYouTubeItemRef = useRef<SpotifyPlayableItem | null>(null);
  const stationRef = useRef<RadioStation | null>(station);
  const musicBlockRef = useRef<SpotifyTrack[]>(currentMusicBlock);
  const trackIndexRef = useRef<number>(currentTrackIndex);
  const episodeRef = useRef<ActiveEpisodeState | null>(currentEpisode);
  const upcomingEpisodesRef = useRef<EpisodeCandidate[]>(upcomingEpisodes);
  const cutPointRef = useRef<CutPoint | null>(cutPoint);
  const deviceIdRef = useRef<string | null>(selectedDeviceId);
  const activeDeviceMetaRef = useRef<SpotifyDevice | null>(null);
  const lastPausedModeRef = useRef<'PLAYING_MUSIC' | 'PLAYING_PODCAST'>('PLAYING_MUSIC');
  const [lastActiveMode, setLastActiveMode] = useState<'PLAYING_MUSIC' | 'PLAYING_PODCAST'>(
    'PLAYING_MUSIC'
  );
  const pendingTrackUriRef = useRef<{ uri: string; until: number } | null>(null);

  modeRef.current = mode;
  activeProviderRef.current = activeProvider;
  stationRef.current = station;
  musicBlockRef.current = currentMusicBlock;
  trackIndexRef.current = currentTrackIndex;
  episodeRef.current = currentEpisode;
  upcomingEpisodesRef.current = upcomingEpisodes;
  cutPointRef.current = cutPoint;
  deviceIdRef.current = selectedDeviceId;

  const appendHistory = useCallback((items: RundownItem[]) => {
    if (items.length === 0) return;
    setSessionHistory((prev) => [...prev, ...items].slice(-12));
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!isSpotifyActive) {
      setDevices([]);
      return [];
    }
    try {
      const apiList = await getDevices();
      const list = [...apiList];
      const currentWebId = webDeviceIdRef.current;
      if (currentWebId && webPlayerReadyRef.current && !list.some((d) => d.id === currentWebId)) {
        list.unshift({
          id: currentWebId,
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
  }, [isSpotifyActive]);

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

  const ensureDevice = useCallback(
    async (options?: { forceRefresh?: boolean; reconnectWeb?: boolean }): Promise<string> => {
      await activateWebPlayer();

      const forceRefresh = options?.forceRefresh ?? false;
      const reconnectWeb = options?.reconnectWeb ?? false;

      if (
        !forceRefresh &&
        deviceIdRef.current &&
        ((activeDeviceMetaRef.current?.id === deviceIdRef.current &&
          activeDeviceMetaRef.current.is_active) ||
          (deviceIdRef.current === webDeviceIdRef.current && webPlayerReadyRef.current))
      ) {
        return deviceIdRef.current;
      }

      const waitForDeviceRegistration = async (
        targetId: string,
        maxAttempts = 8,
        delayMs = 350
      ): Promise<SpotifyDevice | null> => {
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          const list = await refreshDevices();
          const found = list.find((d) => d.id === targetId && !d.is_restricted);
          if (found) return found;
          if (attempt < maxAttempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
        return null;
      };

      const activateReconnectedWebDevice = async (freshWebId: string): Promise<string> => {
        webDeviceIdRef.current = freshWebId;
        webPlayerReadyRef.current = true;
        deviceIdRef.current = freshWebId;
        setSelectedDeviceId(freshWebId);
        saveSelectedDeviceId(freshWebId);
        const registered = await waitForDeviceRegistration(freshWebId);
        activeDeviceMetaRef.current = registered ?? {
          id: freshWebId,
          name: 'SpotifyFM (Chrome)',
          type: 'Computer',
          is_active: false,
          is_private_session: false,
          is_restricted: false,
          volume_percent: 80,
        };
        await activateWebPlayer();
        if (registered && !registered.is_active) {
          await transferPlayback(freshWebId, false).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        return freshWebId;
      };

      if (forceRefresh) {
        activeDeviceMetaRef.current = null;
        if (reconnectWeb && isSpotifyActive && !needsStreamingReauth) {
          const freshWebId = await reconnectWebPlayer();
          if (freshWebId) {
            return await activateReconnectedWebDevice(freshWebId);
          }
        }
      }

      const list = await refreshDevices();
      const available = list.filter((d) => d.id && !d.is_restricted);
      const saved =
        !forceRefresh && deviceIdRef.current
          ? available.find((d) => d.id === deviceIdRef.current)
          : undefined;
      const active = available.find((d) => d.is_active);
      const currentWebId = webDeviceIdRef.current;
      const webDev =
        currentWebId && webPlayerReadyRef.current
          ? available.find((d) => d.id === currentWebId)
          : undefined;
      const chosen = (saved?.is_active ? saved : undefined) ?? active ?? saved ?? webDev ?? available[0];

      if (!chosen?.id) {
        if (!reconnectWeb && isSpotifyActive && !needsStreamingReauth) {
          const freshWebId = await reconnectWebPlayer();
          if (freshWebId) {
            return await activateReconnectedWebDevice(freshWebId);
          }
        }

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
        deviceIdRef.current = chosen.id;
        setSelectedDeviceId(chosen.id);
        saveSelectedDeviceId(chosen.id);
      }
      if (!chosen.is_active) {
        await transferPlayback(chosen.id, false).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      return chosen.id;
    },
    [activateWebPlayer, isSpotifyActive, needsStreamingReauth, reconnectWebPlayer, refreshDevices]
  );

  const runPlayWithActivation = useCallback(
    async (
      deviceId: string,
      commandLabel: string,
      playFn: (targetDeviceId?: string) => Promise<void>
    ) => {
      const executeWithRestrictionFallback = async (targetDeviceId: string) => {
        try {
          await playFn(targetDeviceId);
        } catch (err) {
          if (
            err instanceof SpotifyApiError &&
            err.message.toLowerCase().includes('restriction violated')
          ) {
            await transferPlayback(targetDeviceId, true).catch(() => undefined);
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
                const devLabel = dev ? `${dev.name} (${dev.type})` : targetDeviceId;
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
      };

      try {
        await executeWithRestrictionFallback(deviceId);
      } catch (err) {
        if (err instanceof SpotifyApiError && err.status === 404) {
          const wasWebDevice =
            deviceId === webDeviceIdRef.current || !webPlayerReadyRef.current;
          const recoveredDeviceId = await ensureDevice({
            forceRefresh: true,
            reconnectWeb: wasWebDevice,
          });
          await executeWithRestrictionFallback(recoveredDeviceId);
          return;
        }
        throw err;
      }
    },
    [ensureDevice]
  );

  const pauseOtherProvider = useCallback(
    async (nextProvider: MediaProvider) => {
      if (nextProvider === 'youtube' && activeProviderRef.current === 'spotify') {
        const handled = isUsingWebPlayer() ? await pauseWebPlayer().catch(() => false) : false;
        if (!handled) {
          await pausePlayback(deviceIdRef.current).catch(() => undefined);
        }
      } else if (nextProvider === 'spotify' && activeProviderRef.current === 'youtube') {
        ytPlayer.pause();
      }
    },
    [isUsingWebPlayer, pauseWebPlayer, ytPlayer]
  );

  const loadStationMedia = useCallback(
    async (targetStation: RadioStation, forceRefresh = false) => {
      const musicProvider: MediaProvider = targetStation.musicProvider ?? 'spotify';
      let tracks: SpotifyTrack[] = [];

      if (
        !forceRefresh &&
        cachedTracksRef.current?.playlistId === targetStation.playlistId &&
        cachedTracksRef.current.provider === musicProvider
      ) {
        tracks = cachedTracksRef.current.tracks;
      } else if (musicProvider === 'youtube') {
        if (!isYouTubeActive) {
          throw new Error(
            'Esta estación usa música de YouTube, pero YouTube está desactivado o sin configurar en Ajustes.'
          );
        }
        tracks = await getYouTubePlaylistTracks(targetStation.playlistId, targetStation.playlistName);
        playlistContextFallbackRef.current = false;
        cachedTracksRef.current = { playlistId: targetStation.playlistId, provider: 'youtube', tracks };
      } else {
        if (!isSpotifyActive) {
          throw new Error(
            'Esta estación usa música de Spotify, pero Spotify está desactivado o sin conectar en Ajustes.'
          );
        }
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
        cachedTracksRef.current = { playlistId: targetStation.playlistId, provider: 'spotify', tracks };
      }

      const showsKey = buildShowsCacheKey(targetStation.shows);
      let showsData: ShowWithEpisodes[];
      if (
        !forceRefresh &&
        cachedShowsRef.current?.stationId === targetStation.id &&
        cachedShowsRef.current.showsKey === showsKey
      ) {
        showsData = cachedShowsRef.current.data;
      } else {
        showsData = await Promise.all(
          targetStation.shows.map(async (show) => {
            const p: MediaProvider = show.provider ?? 'spotify';
            if (p === 'youtube') {
              if (!isYouTubeActive) {
                return {
                  showId: show.id,
                  showName: show.name,
                  showImage: show.image,
                  provider: 'youtube' as const,
                  episodes: [],
                };
              }
              const kind = show.sourceKind === 'playlist' ? 'playlist' : 'channel';
              return {
                showId: show.id,
                showName: show.name,
                showImage: show.image,
                provider: 'youtube' as const,
                episodes: await getYouTubeSourceEpisodes(show.id, kind, show.name, 20),
              };
            }

            if (!isSpotifyActive) {
              return {
                showId: show.id,
                showName: show.name,
                showImage: show.image,
                provider: 'spotify' as const,
                episodes: [],
              };
            }
            return {
              showId: show.id,
              showName: show.name,
              showImage: show.image,
              provider: 'spotify' as const,
              episodes: await getShowEpisodes(show.id, 15),
            };
          })
        );
        cachedShowsRef.current = { stationId: targetStation.id, showsKey, data: showsData };
      }

      let progress = getStationProgress(targetStation.id);
      const validShowIds = new Set(targetStation.shows.map((s) => s.id));
      if (progress.activeEpisode && !validShowIds.has(progress.activeEpisode.showId)) {
        progress = { ...progress, activeEpisode: null };
        saveStationProgress(targetStation.id, progress);
      }
      const queue = buildEpisodeQueue(showsData, progress, {
        shufflePodcasts: Boolean(targetStation.shufflePodcasts),
      });
      const completed = buildCompletedEpisodes(showsData, progress);
      setPlaylistTracks(tracks);
      setUpcomingEpisodes(queue);
      setCompletedEpisodes(completed);
      setCurrentEpisode(progress.activeEpisode);

      return { tracks, showsData, progress, queue };
    },
    [isSpotifyActive, isYouTubeActive]
  );

  const refreshEpisodes = useCallback(async () => {
    if (!station || !hasAnyProvider) return;
    setIsLoading(true);
    setError(null);
    try {
      await loadStationMedia(station, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar episodios.');
    } finally {
      setIsLoading(false);
    }
  }, [station, hasAnyProvider, loadStationMedia]);

  // Cargar episodios, dispositivos y estado inicial de reproducción
  useEffect(() => {
    if (!isSpotifyActive) {
      setDevices([]);
      return;
    }
    void refreshDevices();
    void getPlaybackState()
      .then((state) => {
        if (state) setPlayback(state);
      })
      .catch(() => undefined);
  }, [isSpotifyActive, refreshDevices]);

  useEffect(() => {
    if (webDeviceId && isSpotifyActive) {
      void refreshDevices();
    }
  }, [webDeviceId, isSpotifyActive, refreshDevices]);

  const stationPlaylistKey = station
    ? `${station.musicProvider ?? 'spotify'}:${station.playlistId}`
    : '';
  const stationShowsKey = station ? buildShowsCacheKey(station.shows) : '';
  const loadedMediaSignatureRef = useRef<string>('');

  useEffect(() => {
    setError(null);
    setNoNewEpisodesNotice(false);
    setCurrentMusicBlock([]);
    setCurrentTrackIndex(0);
    setCutPoint(null);
    setSessionHistory([]);
    setLastSkippedEpisode(null);

    if (!station || !hasAnyProvider) {
      loadedMediaSignatureRef.current = '';
      setUpcomingEpisodes([]);
      setCompletedEpisodes([]);
      setCurrentEpisode(null);
      setMode('IDLE');
      return;
    }

    const progress = getStationProgress(station.id);
    setCurrentEpisode(progress.activeEpisode);
    setMode('IDLE');
    loadedMediaSignatureRef.current = `${station.id}|${stationPlaylistKey}|${stationShowsKey}`;

    void (async () => {
      try {
        await loadStationMedia(station, false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar la estación.');
      }
    })();
  }, [station?.id, hasAnyProvider, isSpotifyActive, isYouTubeActive, loadStationMedia]);

  useEffect(() => {
    if (!station || !hasAnyProvider) return;
    const nextSig = `${station.id}|${stationPlaylistKey}|${stationShowsKey}`;
    if (loadedMediaSignatureRef.current === nextSig) return;

    const prevPlaylistKey = loadedMediaSignatureRef.current.split('|')[1] ?? '';
    if (prevPlaylistKey && prevPlaylistKey !== stationPlaylistKey) {
      setCurrentMusicBlock([]);
      setCurrentTrackIndex(0);
    }
    loadedMediaSignatureRef.current = nextSig;

    void (async () => {
      try {
        await loadStationMedia(station, false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al actualizar la estación.');
      }
    })();
  }, [station?.id, stationPlaylistKey, stationShowsKey, hasAnyProvider, isSpotifyActive, isYouTubeActive, loadStationMedia]);

  useEffect(() => {
    if (!station) return;
    if (cachedShowsRef.current?.stationId !== station.id) return;
    const progress = getStationProgress(station.id);
    setUpcomingEpisodes(
      buildEpisodeQueue(cachedShowsRef.current.data, progress, {
        shufflePodcasts: Boolean(station.shufflePodcasts),
      })
    );
    setCompletedEpisodes(buildCompletedEpisodes(cachedShowsRef.current.data, progress));
  }, [station?.id, station?.shufflePodcasts]);

  const startMusicBlock = useCallback(
    async (
      targetStation: RadioStation,
      explicitDeviceId?: string,
      songCountOverride?: number
    ) => {
      const musicProvider: MediaProvider = targetStation.musicProvider ?? 'spotify';
      const { tracks, progress } = await loadStationMedia(targetStation, false);
      const songCount = Math.max(
        1,
        songCountOverride ?? targetStation.songsBetweenPodcasts ?? targetStation.songsPerBlock ?? 2
      );
      activeMusicBlockTargetCountRef.current = songCount;

      if (musicProvider === 'youtube') {
        if (tracks.length === 0) {
          throw new Error('La playlist de YouTube seleccionada no tiene videos reproducibles.');
        }

        const blockedSet = new Set(unembeddableUris);
        const embeddableTracks = tracks.filter((t) => !blockedSet.has(t.uri));
        const poolTracks = embeddableTracks.length > 0 ? embeddableTracks : tracks;

        const { tracks: blockTracks, updatedRecentUris } = pickMusicBlock(
          poolTracks,
          songCount,
          progress.recentTrackUris,
          targetStation.shufflePlaylist
        );

        saveStationProgress(targetStation.id, {
          ...progress,
          recentTrackUris: updatedRecentUris,
        });

        await pauseOtherProvider('youtube');

        const firstTrack = blockTracks[0];
        const videoId = extractYouTubeVideoIdFromUri(firstTrack.uri);
        if (!videoId) {
          throw new Error('Video de YouTube inválido en la playlist.');
        }

        await ytPlayer.loadAndPlay(videoId, 0);
        activeProviderRef.current = 'youtube';
        setActiveProvider('youtube');
        activeYouTubeItemRef.current = firstTrack;
        contextPlayedUrisRef.current = [];
        setCurrentMusicBlock(blockTracks);
        setCurrentTrackIndex(0);
        setCutPoint(null);
        lastPausedModeRef.current = 'PLAYING_MUSIC';
        setLastActiveMode('PLAYING_MUSIC');
        setMode('PLAYING_MUSIC');
        setPlayback(
          buildYouTubePlaybackState(firstTrack, ytPlayer.getSnapshot(), targetStation.shufflePlaylist)
        );
        syncProgressAnchor(0, firstTrack.duration_ms, true);
        return;
      }

      const deviceId = explicitDeviceId ?? (await ensureDevice());
      await pauseOtherProvider('spotify');
      activeProviderRef.current = 'spotify';
      setActiveProvider('spotify');
      activeYouTubeItemRef.current = null;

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
        setLastActiveMode('PLAYING_MUSIC');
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
      setLastActiveMode('PLAYING_MUSIC');
      setMode('PLAYING_MUSIC');
      syncProgressAnchor(0, blockTracks[0]?.duration_ms ?? 0, true);
    },
    [ensureDevice, loadStationMedia, pauseOtherProvider, runPlayWithActivation, syncProgressAnchor, ytPlayer]
  );

  const startPodcastBlock = useCallback(
    async (
      targetStation: RadioStation,
      explicitDeviceId?: string,
      specificEpisode?: EpisodeCandidate
    ) => {
      const { showsData, progress } = await loadStationMedia(targetStation, false);

      const candidate =
        specificEpisode ??
        pickNextEpisode(showsData, progress, {
          shufflePodcasts: Boolean(targetStation.shufflePodcasts),
          preferredNextEpisode: upcomingEpisodesRef.current[0] ?? null,
        });
      if (!candidate) {
        setNoNewEpisodesNotice(true);
        await startMusicBlock(targetStation, explicitDeviceId);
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

      const epProvider: MediaProvider =
        activeEp.provider ?? (extractYouTubeVideoIdFromUri(activeEp.uri) ? 'youtube' : 'spotify');

      if (epProvider === 'youtube') {
        const videoId = extractYouTubeVideoIdFromUri(activeEp.uri) ?? activeEp.episodeId;
        await pauseOtherProvider('youtube');
        await ytPlayer.loadAndPlay(videoId, activeEp.positionMs);
        activeProviderRef.current = 'youtube';
        setActiveProvider('youtube');
        const ytEpItem = episodeToPlayableItem(activeEp);
        activeYouTubeItemRef.current = ytEpItem;
        setPlayback(buildYouTubePlaybackState(ytEpItem, ytPlayer.getSnapshot(), false));
      } else {
        const deviceId = explicitDeviceId ?? (await ensureDevice());
        await pauseOtherProvider('spotify');
        activeProviderRef.current = 'spotify';
        setActiveProvider('spotify');
        activeYouTubeItemRef.current = null;
        await runPlayWithActivation(deviceId, 'podcast', (targetId) =>
          playUris({
            deviceId: targetId,
            uris: [activeEp.uri],
            positionMs: activeEp.positionMs,
          })
        );
      }

      setCurrentEpisode(activeEp);
      setCutPoint(nextCut);
      setCurrentMusicBlock([]);
      setCurrentTrackIndex(0);
      lastPausedModeRef.current = 'PLAYING_PODCAST';
      setLastActiveMode('PLAYING_PODCAST');
      setMode('PLAYING_PODCAST');
      setUpcomingEpisodes((prev) => {
        if (targetStation.shufflePodcasts && prev.length > 0) {
          const rest = prev.filter((item) => item.episodeId !== candidate.episodeId);
          return [{ ...candidate, initialPositionMs: activeEp.positionMs, isInProgress: true }, ...rest];
        }
        return buildEpisodeQueue(showsData, nextProgress, {
          shufflePodcasts: Boolean(targetStation.shufflePodcasts),
        });
      });
      setCompletedEpisodes(buildCompletedEpisodes(showsData, nextProgress));
      syncProgressAnchor(activeEp.positionMs, activeEp.durationMs, true);
    },
    [ensureDevice, loadStationMedia, pauseOtherProvider, runPlayWithActivation, startMusicBlock, syncProgressAnchor, ytPlayer]
  );

  const startStation = useCallback(async () => {
    if (!station) return;
    setIsLoading(true);
    setError(null);
    try {
      const musicProvider: MediaProvider = station.musicProvider ?? 'spotify';
      if (musicProvider === 'youtube') {
        await startMusicBlock(station);
      } else {
        const deviceId = await ensureDevice();
        await startMusicBlock(station, deviceId);
      }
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

      if (activeProviderRef.current === 'youtube') {
        if (prevMode === 'PAUSED') {
          setMode(lastPausedModeRef.current);
          ytPlayer.play();
          syncProgressAnchor(
            progressAnchorRef.current.baseMs,
            progressAnchorRef.current.durationMs,
            true
          );
        } else {
          const nextPausedMode =
            prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
          lastPausedModeRef.current = nextPausedMode;
          setLastActiveMode(nextPausedMode);
          setMode('PAUSED');
          ytPlayer.pause();
          const snap = ytPlayer.getSnapshot();
          syncProgressAnchor(snap.positionMs, snap.durationMs, false);
        }
        return;
      }

      const deviceId = deviceIdRef.current;
      if (prevMode === 'PAUSED') {
        setMode(lastPausedModeRef.current);
        if (isUsingWebPlayer()) {
          await activateWebPlayer();
        }
        const handledLocally = isUsingWebPlayer() ? await resumeWebPlayer() : false;
        if (!handledLocally) {
          try {
            await resumePlayback(deviceId);
          } catch (resumeErr) {
            const ep = lastPausedModeRef.current === 'PLAYING_PODCAST' ? episodeRef.current : null;
            if (ep?.uri) {
              const freshDeviceId = await ensureDevice({
                forceRefresh: true,
                reconnectWeb: isUsingWebPlayer(),
              });
              await playUris({
                deviceId: freshDeviceId,
                uris: [ep.uri],
                positionMs: Math.max(0, Math.floor(ep.positionMs || 0)),
              });
            } else {
              throw resumeErr;
            }
          }
        }
      } else {
        const nextPausedMode =
          prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
        lastPausedModeRef.current = nextPausedMode;
        setLastActiveMode(nextPausedMode);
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
  }, [station, startStation, isUsingWebPlayer, resumeWebPlayer, pauseWebPlayer, syncProgressAnchor, ytPlayer]);

  const playPlayback = useCallback(async () => {
    if (!station) return;
    setError(null);
    const prevMode = modeRef.current;
    try {
      if (prevMode === 'IDLE' || prevMode === 'ERROR') {
        await startStation();
        return;
      }
      if (prevMode === 'PAUSED') {
        if (activeProviderRef.current === 'youtube') {
          setMode(lastPausedModeRef.current);
          ytPlayer.play();
          syncProgressAnchor(
            progressAnchorRef.current.baseMs,
            progressAnchorRef.current.durationMs,
            true
          );
          return;
        }
        const deviceId = deviceIdRef.current;
        setMode(lastPausedModeRef.current);
        if (isUsingWebPlayer()) {
          await activateWebPlayer();
        }
        const handledLocally = isUsingWebPlayer() ? await resumeWebPlayer() : false;
        if (!handledLocally) {
          try {
            await resumePlayback(deviceId);
          } catch (resumeErr) {
            const ep = lastPausedModeRef.current === 'PLAYING_PODCAST' ? episodeRef.current : null;
            if (ep?.uri) {
              const freshDeviceId = await ensureDevice({
                forceRefresh: true,
                reconnectWeb: isUsingWebPlayer(),
              });
              await playUris({
                deviceId: freshDeviceId,
                uris: [ep.uri],
                positionMs: Math.max(0, Math.floor(ep.positionMs || 0)),
              });
            } else {
              throw resumeErr;
            }
          }
        }
        return;
      }
      // Already playing: do not restart current track or podcast chapter
      return;
    } catch (err) {
      setMode(prevMode);
      setError(err instanceof Error ? err.message : 'Error al reproducir.');
    }
  }, [station, startStation, isUsingWebPlayer, resumeWebPlayer, syncProgressAnchor, ytPlayer]);

  const pausePlaybackOnly = useCallback(async () => {
    if (!station) return;
    setError(null);
    const prevMode = modeRef.current;
    try {
      if (activeProviderRef.current === 'youtube') {
        if (prevMode === 'PLAYING_MUSIC' || prevMode === 'PLAYING_PODCAST') {
          const nextPausedMode =
            prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
          lastPausedModeRef.current = nextPausedMode;
          setLastActiveMode(nextPausedMode);
          setMode('PAUSED');
          ytPlayer.pause();
          const snap = ytPlayer.getSnapshot();
          syncProgressAnchor(snap.positionMs, snap.durationMs, false);
        } else if (prevMode === 'PAUSED') {
          setMode(lastPausedModeRef.current);
          ytPlayer.play();
          syncProgressAnchor(
            progressAnchorRef.current.baseMs,
            progressAnchorRef.current.durationMs,
            true
          );
        }
        return;
      }

      const deviceId = deviceIdRef.current;
      if (prevMode === 'PLAYING_MUSIC' || prevMode === 'PLAYING_PODCAST') {
        const nextPausedMode =
          prevMode === 'PLAYING_PODCAST' ? 'PLAYING_PODCAST' : 'PLAYING_MUSIC';
        lastPausedModeRef.current = nextPausedMode;
        setLastActiveMode(nextPausedMode);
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
  }, [station, isUsingWebPlayer, pauseWebPlayer, resumeWebPlayer, syncProgressAnchor, ytPlayer]);

  const stopPlayback = useCallback(async () => {
    setError(null);
    const wasPlaying =
      modeRef.current === 'PLAYING_MUSIC' || modeRef.current === 'PLAYING_PODCAST';
    setMode('IDLE');
    setCutPoint(null);
    if (wasPlaying) {
      if (activeProviderRef.current === 'youtube') {
        ytPlayer.stop();
      } else {
        const handledLocally = isUsingWebPlayer() ? await pauseWebPlayer() : false;
        if (!handledLocally) {
          await pausePlayback(deviceIdRef.current).catch(() => undefined);
        }
      }
    }
  }, [isUsingWebPlayer, pauseWebPlayer, ytPlayer]);

  const previousTrack = useCallback(async () => {
    if (!station) return;
    setError(null);
    try {
      if (activeProviderRef.current === 'youtube') {
        const snap = ytPlayer.getSnapshot();
        if (snap.positionMs > 3000 || modeRef.current !== 'PLAYING_MUSIC' || trackIndexRef.current <= 0) {
          ytPlayer.seekTo(0);
          syncProgressAnchor(0, snap.durationMs, true);
          return;
        }
        const prevIdx = Math.max(0, trackIndexRef.current - 1);
        const prevTrack = musicBlockRef.current[prevIdx];
        const videoId = prevTrack ? extractYouTubeVideoIdFromUri(prevTrack.uri) : null;
        if (prevTrack && videoId) {
          await ytPlayer.loadAndPlay(videoId, 0);
          activeYouTubeItemRef.current = prevTrack;
          setCurrentTrackIndex(prevIdx);
          setPlayback(buildYouTubePlaybackState(prevTrack, ytPlayer.getSnapshot(), station.shufflePlaylist));
          syncProgressAnchor(0, prevTrack.duration_ms, true);
        }
        return;
      }
      const currentDeviceId = deviceIdRef.current ?? (await ensureDevice());
      try {
        await skipToPrevious(currentDeviceId);
      } catch (err) {
        if (err instanceof SpotifyApiError && err.status === 404) {
          const wasWebDevice =
            currentDeviceId === webDeviceIdRef.current || !webPlayerReadyRef.current;
          const recoveredDeviceId = await ensureDevice({
            forceRefresh: true,
            reconnectWeb: wasWebDevice,
          });
          await skipToPrevious(recoveredDeviceId);
        } else {
          throw err;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo volver a la pista anterior.');
    }
  }, [station, ensureDevice, syncProgressAnchor, ytPlayer]);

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
      const updatedEp: ActiveEpisodeState = { ...episodeRef.current, positionMs: clamped };
      setCurrentEpisode(updatedEp);
      const nextCut = getNextCutPoint(
        clamped,
        updatedEp.durationMs,
        updatedEp.chapters,
        station.podcastBlockMinutes,
        station.preferChapters
      );
      setCutPoint(nextCut);
      const stored = getStationProgress(station.id);
      saveStationProgress(station.id, {
        ...stored,
        activeEpisode: updatedEp,
      });
    }

    try {
      if (activeProviderRef.current === 'youtube') {
        ytPlayer.seekTo(clamped);
        return;
      }
      const handledLocally = isUsingWebPlayer() ? await seekWebPlayer(clamped) : false;
      if (!handledLocally) {
        await seekToPosition(clamped, deviceIdRef.current);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo adelantar/retroceder.');
    }
  }, [station, playback?.item?.duration_ms, syncProgressAnchor, isUsingWebPlayer, seekWebPlayer, ytPlayer]);

  const setVolume = useCallback(
    async (volumePercent: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      try {
        if (activeProviderRef.current === 'youtube') {
          ytPlayer.setVolume(clamped);
        } else if (webDeviceId && (deviceIdRef.current === webDeviceId || !deviceIdRef.current)) {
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
    [setWebPlayerVolume, webDeviceId, ytPlayer]
  );

  const toggleShuffle = useCallback(async () => {
    const nextState = !(playback?.shuffle_state ?? station?.shufflePlaylist ?? false);
    if (activeProviderRef.current === 'youtube') {
      setPlayback((prev) => (prev ? { ...prev, shuffle_state: nextState } : prev));
      return;
    }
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
    if (activeProviderRef.current === 'youtube') {
      setPlayback((prev) => (prev ? { ...prev, repeat_state: next } : prev));
      return;
    }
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
        let posMs = episodeRef.current.positionMs;
        if (activeProviderRef.current === 'youtube') {
          posMs = ytPlayer.getSnapshot().positionMs || posMs;
        } else {
          const latestPlayback = await getPlaybackState().catch(() => null);
          posMs = latestPlayback?.progress_ms ?? posMs;
        }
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
  }, [station, startMusicBlock, ytPlayer]);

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
        } else if (activeProviderRef.current === 'youtube') {
          const nextTrack = currentMusicBlock[nextIdx];
          const videoId = nextTrack ? extractYouTubeVideoIdFromUri(nextTrack.uri) : null;
          if (!nextTrack || !videoId) {
            await switchToPodcastNow();
            return;
          }
          await ytPlayer.loadAndPlay(videoId, 0);
          activeYouTubeItemRef.current = nextTrack;
          setCurrentTrackIndex(nextIdx);
          setPlayback(
            buildYouTubePlaybackState(nextTrack, ytPlayer.getSnapshot(), station.shufflePlaylist)
          );
          syncProgressAnchor(0, nextTrack.duration_ms, true);
        } else {
          const targetTrack = currentMusicBlock[nextIdx];
          if (targetTrack) {
            pendingTrackUriRef.current = { uri: targetTrack.uri, until: Date.now() + 5000 };
            syncProgressAnchor(0, targetTrack.duration_ms, true);
          }
          const deviceId = deviceIdRef.current ?? (await ensureDevice());
          try {
            await skipToNext(deviceId);
          } catch (err) {
            if (err instanceof SpotifyApiError && err.status === 404) {
              const wasWebDevice =
                deviceId === webDeviceIdRef.current || !webPlayerReadyRef.current;
              const recoveredDeviceId = await ensureDevice({
                forceRefresh: true,
                reconnectWeb: wasWebDevice,
              });
              if (currentMusicBlock.length > 0 && nextIdx < currentMusicBlock.length) {
                await runPlayWithActivation(recoveredDeviceId, 'música (URIs)', (targetId) =>
                  playUris({
                    deviceId: targetId,
                    uris: currentMusicBlock.slice(nextIdx).map((t) => t.uri),
                  })
                );
              } else {
                await skipToNext(recoveredDeviceId);
              }
            } else {
              throw err;
            }
          }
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
                setUpcomingEpisodes(
                  buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
                    shufflePodcasts: Boolean(station.shufflePodcasts),
                  })
                );
                setCompletedEpisodes(
                  buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress)
                );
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
                setUpcomingEpisodes(
                  buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
                    shufflePodcasts: Boolean(station.shufflePodcasts),
                  })
                );
                setCompletedEpisodes(
                  buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress)
                );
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
  }, [
    station,
    currentTrackIndex,
    currentMusicBlock,
    ensureDevice,
    runPlayWithActivation,
    startMusicBlock,
    switchToPodcastNow,
    syncProgressAnchor,
    ytPlayer,
  ]);

  const markEpisodeCompletedAndNext = useCallback(
    async (episodeId: string) => {
      if (!station) return;
      const progress = getStationProgress(station.id);
      const matchedActive =
        episodeRef.current?.episodeId === episodeId
          ? episodeRef.current
          : progress.activeEpisode?.episodeId === episodeId
            ? progress.activeEpisode
            : null;
      const matchedUpcoming = upcomingEpisodesRef.current.find((e) => e.episodeId === episodeId);
      if (matchedActive || matchedUpcoming) {
        setLastSkippedEpisode({
          episodeId,
          title: matchedActive?.title ?? matchedUpcoming!.title,
          showName: matchedActive?.showName ?? matchedUpcoming!.showName,
          previousActiveEpisode: matchedActive,
        });
      }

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
        setUpcomingEpisodes(
          buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
            shufflePodcasts: Boolean(station.shufflePodcasts),
          })
        );
        setCompletedEpisodes(buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress));
      }

      if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current?.episodeId === episodeId) {
        await switchToPodcastNow();
      }
    },
    [station, switchToPodcastNow]
  );

  const skipCurrentPodcast = useCallback(async () => {
    if (!station || transitionLockRef.current) return;
    setIsLoading(true);
    setError(null);
    transitionLockRef.current = true;
    try {
      const progress = getStationProgress(station.id);
      const activeSnapshot = episodeRef.current ?? progress.activeEpisode ?? null;
      const targetEpisodeId = activeSnapshot?.episodeId ?? null;

      if (targetEpisodeId) {
        setLastSkippedEpisode({
          episodeId: targetEpisodeId,
          title: activeSnapshot?.title ?? 'Episodio',
          showName: activeSnapshot?.showName ?? '',
          previousActiveEpisode: activeSnapshot,
        });
        const nextProgress = skipEpisodeInProgress(progress, targetEpisodeId);
        saveStationProgress(station.id, nextProgress);
        episodeRef.current = null;
        setCurrentEpisode(null);
        cutPointRef.current = null;
        setCutPoint(null);
        if (cachedShowsRef.current?.stationId === station.id) {
          setUpcomingEpisodes(
            buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
              shufflePodcasts: Boolean(station.shufflePodcasts),
            })
          );
          setCompletedEpisodes(buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress));
        }
      }

      await startMusicBlock(station, undefined, station.songsBetweenPodcasts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo saltar el podcast.');
    } finally {
      transitionLockRef.current = false;
      setIsLoading(false);
    }
  }, [station, startMusicBlock]);

  const undoLastEpisodeSkip = useCallback(async () => {
    if (!station || !lastSkippedEpisode || transitionLockRef.current) return;
    setIsLoading(true);
    setError(null);
    transitionLockRef.current = true;
    try {
      const progress = getStationProgress(station.id);
      const nextProgress = restoreEpisodeInProgress(
        progress,
        lastSkippedEpisode.episodeId,
        lastSkippedEpisode.previousActiveEpisode
      );
      saveStationProgress(station.id, nextProgress);

      if (cachedShowsRef.current?.stationId === station.id) {
        setUpcomingEpisodes(
          buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
            shufflePodcasts: Boolean(station.shufflePodcasts),
          })
        );
        setCompletedEpisodes(buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress));
      }

      const showsData = cachedShowsRef.current?.data ?? [];
      let candidate: EpisodeCandidate | undefined;
      for (const show of showsData) {
        const ep = show.episodes.find((e) => e.id === lastSkippedEpisode.episodeId);
        if (ep) {
          candidate = {
            episodeId: ep.id,
            showId: show.showId,
            showName: show.showName,
            title: ep.name,
            uri: ep.uri,
            image: ep.images?.[0]?.url ?? show.showImage,
            durationMs: ep.duration_ms,
            initialPositionMs: lastSkippedEpisode.previousActiveEpisode?.positionMs ?? 0,
            releaseDate: ep.release_date,
            description: ep.description || ep.html_description || '',
            isInProgress: (lastSkippedEpisode.previousActiveEpisode?.positionMs ?? 0) > 10_000,
            chapters: lastSkippedEpisode.previousActiveEpisode?.chapters,
            provider: ep.provider ?? show.provider ?? 'spotify',
          };
          break;
        }
      }

      if (!candidate && lastSkippedEpisode.previousActiveEpisode) {
        const prev = lastSkippedEpisode.previousActiveEpisode;
        candidate = {
          episodeId: prev.episodeId,
          showId: prev.showId,
          showName: prev.showName,
          title: prev.title,
          uri: prev.uri,
          image: prev.image,
          durationMs: prev.durationMs,
          initialPositionMs: prev.positionMs,
          releaseDate: prev.releaseDate,
          description: '',
          isInProgress: prev.positionMs > 10_000,
          chapters: prev.chapters,
          provider: prev.provider ?? 'spotify',
        };
      }

      setLastSkippedEpisode(null);
      await startPodcastBlock(station, undefined, candidate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo volver al episodio anterior.');
    } finally {
      transitionLockRef.current = false;
      setIsLoading(false);
    }
  }, [station, lastSkippedEpisode, startPodcastBlock]);

  const restoreEpisodeToQueue = useCallback(
    async (episodeId: string, playNow = false) => {
      if (!station) return;
      const progress = getStationProgress(station.id);
      const nextProgress = restoreEpisodeInProgress(progress, episodeId);
      saveStationProgress(station.id, nextProgress);

      if (lastSkippedEpisode?.episodeId === episodeId) {
        setLastSkippedEpisode(null);
      }

      const showsData = cachedShowsRef.current?.stationId === station.id
        ? cachedShowsRef.current.data
        : [];
      if (showsData.length > 0) {
        setUpcomingEpisodes(
          buildEpisodeQueue(showsData, nextProgress, {
            shufflePodcasts: Boolean(station.shufflePodcasts),
          })
        );
        setCompletedEpisodes(buildCompletedEpisodes(showsData, nextProgress));
      }

      if (!playNow) return;

      let candidate: EpisodeCandidate | undefined;
      for (const show of showsData) {
        const ep = show.episodes.find((e) => e.id === episodeId);
        if (ep) {
          candidate = {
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
          };
          break;
        }
      }
      if (!candidate) return;

      setIsLoading(true);
      setError(null);
      transitionLockRef.current = true;
      try {
        await startPodcastBlock(station, undefined, candidate);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo reproducir el episodio.');
      } finally {
        transitionLockRef.current = false;
        setIsLoading(false);
      }
    },
    [station, lastSkippedEpisode, startPodcastBlock]
  );

  const clearCompletedEpisodes = useCallback(() => {
    if (!station) return;
    const progress = getStationProgress(station.id);
    const nextProgress: StationProgress = {
      ...progress,
      completedEpisodeIds: [],
    };
    saveStationProgress(station.id, nextProgress);
    setLastSkippedEpisode(null);
    if (cachedShowsRef.current?.stationId === station.id) {
      setUpcomingEpisodes(
        buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
          shufflePodcasts: Boolean(station.shufflePodcasts),
        })
      );
      setCompletedEpisodes(buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress));
    } else {
      setCompletedEpisodes([]);
    }
  }, [station]);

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

  const playSpecificTrack = useCallback(
    async (
      track: SpotifyTrack | null,
      blockReason?: 'intro' | 'between_segments' | 'between_podcasts'
    ) => {
      if (!station) return;
      if (!track) {
        if (modeRef.current === 'PLAYING_PODCAST') {
          await switchToMusicNow();
        } else {
          await startMusicBlock(station);
        }
        return;
      }

      setIsLoading(true);
      setError(null);
      transitionLockRef.current = true;
      try {
        const trackProvider: MediaProvider =
          track.provider ?? (extractYouTubeVideoIdFromUri(track.uri) ? 'youtube' : 'spotify');

        if (trackProvider === 'youtube') {
          const isMusicContext =
            modeRef.current === 'PLAYING_MUSIC' ||
            (modeRef.current === 'PAUSED' && lastPausedModeRef.current === 'PLAYING_MUSIC');
          const existingIdx = isMusicContext
            ? musicBlockRef.current.findIndex(
                (t) => t.uri === track.uri || (track.id && t.id === track.id)
              )
            : -1;

          const videoId = extractYouTubeVideoIdFromUri(track.uri) ?? track.id;
          await pauseOtherProvider('youtube');

          if (existingIdx >= 0) {
            await ytPlayer.loadAndPlay(videoId, 0);
            activeProviderRef.current = 'youtube';
            setActiveProvider('youtube');
            activeYouTubeItemRef.current = track;
            setCurrentTrackIndex(existingIdx);
            lastPausedModeRef.current = 'PLAYING_MUSIC';
            setLastActiveMode('PLAYING_MUSIC');
            setMode('PLAYING_MUSIC');
            syncProgressAnchor(0, track.duration_ms, true);
            setPlayback(
              buildYouTubePlaybackState(track, ytPlayer.getSnapshot(), station.shufflePlaylist)
            );
            return;
          }

          if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current) {
            const posMs =
              activeProviderRef.current === 'youtube'
                ? ytPlayer.getSnapshot().positionMs || episodeRef.current.positionMs
                : (await getPlaybackState().catch(() => null))?.progress_ms ??
                  episodeRef.current.positionMs;
            const progress = getStationProgress(station.id);
            if (isEpisodeNearEnd(posMs, episodeRef.current.durationMs)) {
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
            } else {
              const updatedEp: ActiveEpisodeState = { ...episodeRef.current, positionMs: posMs };
              saveStationProgress(station.id, { ...progress, activeEpisode: updatedEp });
              setCurrentEpisode(updatedEp);
            }
          }

          const { tracks, progress } = await loadStationMedia(station, false);
          const songCount = Math.max(
            1,
            blockReason === 'between_segments'
              ? station.songsBetweenSegments
              : station.songsBetweenPodcasts
          );
          activeMusicBlockTargetCountRef.current = songCount;

          let blockTracks: SpotifyTrack[] = [track];
          let updatedRecentUris = Array.from(new Set([...progress.recentTrackUris, track.uri]));
          if (songCount > 1) {
            const remainingPool = tracks.filter((t) => t.uri !== track.uri);
            if (remainingPool.length > 0) {
              const extra = pickMusicBlock(
                remainingPool,
                songCount - 1,
                updatedRecentUris,
                station.shufflePlaylist
              );
              blockTracks = [track, ...extra.tracks];
              updatedRecentUris = Array.from(new Set([...extra.updatedRecentUris, track.uri]));
            }
          }

          saveStationProgress(station.id, { ...progress, recentTrackUris: updatedRecentUris });

          await ytPlayer.loadAndPlay(videoId, 0);
          activeProviderRef.current = 'youtube';
          setActiveProvider('youtube');
          activeYouTubeItemRef.current = track;
          contextPlayedUrisRef.current = [];
          setCurrentMusicBlock(blockTracks);
          setCurrentTrackIndex(0);
          setCutPoint(null);
          lastPausedModeRef.current = 'PLAYING_MUSIC';
          setLastActiveMode('PLAYING_MUSIC');
          setMode('PLAYING_MUSIC');
          syncProgressAnchor(0, track.duration_ms, true);
          setPlayback(
            buildYouTubePlaybackState(track, ytPlayer.getSnapshot(), station.shufflePlaylist)
          );
          return;
        }

        const deviceId = await ensureDevice();
        await pauseOtherProvider('spotify');
        activeProviderRef.current = 'spotify';
        setActiveProvider('spotify');
        activeYouTubeItemRef.current = null;
        const isMusicContext =
          modeRef.current === 'PLAYING_MUSIC' ||
          (modeRef.current === 'PAUSED' && lastPausedModeRef.current === 'PLAYING_MUSIC');
        const existingIdx = isMusicContext
          ? musicBlockRef.current.findIndex((t) => t.uri === track.uri || (track.id && t.id === track.id))
          : -1;

        if (existingIdx >= 0) {
          await runPlayWithActivation(deviceId, 'música (URIs)', (targetId) =>
            playUris({
              deviceId: targetId,
              uris: musicBlockRef.current.slice(existingIdx).map((t) => t.uri),
            })
          );
          pendingTrackUriRef.current = { uri: track.uri, until: Date.now() + 4000 };
          setCurrentTrackIndex(existingIdx);
          lastPausedModeRef.current = 'PLAYING_MUSIC';
          setLastActiveMode('PLAYING_MUSIC');
          setMode('PLAYING_MUSIC');
          syncProgressAnchor(0, track.duration_ms, true);
          setPlayback((prev) =>
            prev ? { ...prev, is_playing: true, progress_ms: 0, item: track } : prev
          );
          return;
        }

        // Saltar desde IDLE, PLAYING_PODCAST, un bloque futuro o historial
        if (modeRef.current === 'PLAYING_PODCAST' && episodeRef.current) {
          const latestPlayback = await getPlaybackState().catch(() => null);
          const posMs = latestPlayback?.progress_ms ?? episodeRef.current.positionMs;
          const progress = getStationProgress(station.id);
          if (isEpisodeNearEnd(posMs, episodeRef.current.durationMs)) {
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

        const { tracks, progress } = await loadStationMedia(station, false);
        const songCount = Math.max(
          1,
          blockReason === 'between_segments'
            ? station.songsBetweenSegments
            : station.songsBetweenPodcasts
        );
        activeMusicBlockTargetCountRef.current = songCount;

        let blockTracks: SpotifyTrack[] = [track];
        let updatedRecentUris = Array.from(new Set([...progress.recentTrackUris, track.uri]));
        if (songCount > 1) {
          const remainingPool = tracks.filter((t) => t.uri !== track.uri);
          if (remainingPool.length > 0) {
            const extra = pickMusicBlock(
              remainingPool,
              songCount - 1,
              updatedRecentUris,
              station.shufflePlaylist
            );
            blockTracks = [track, ...extra.tracks];
            updatedRecentUris = Array.from(new Set([...extra.updatedRecentUris, track.uri]));
          }
        }

        saveStationProgress(station.id, {
          ...progress,
          recentTrackUris: updatedRecentUris,
        });

        await runPlayWithActivation(deviceId, 'música (URIs)', (targetId) =>
          playUris({
            deviceId: targetId,
            uris: blockTracks.map((t) => t.uri),
          })
        );

        pendingTrackUriRef.current = { uri: track.uri, until: Date.now() + 4000 };
        contextPlayedUrisRef.current = [];
        setCurrentMusicBlock(blockTracks);
        setCurrentTrackIndex(0);
        setCutPoint(null);
        lastPausedModeRef.current = 'PLAYING_MUSIC';
        setLastActiveMode('PLAYING_MUSIC');
        setMode('PLAYING_MUSIC');
        syncProgressAnchor(0, track.duration_ms, true);
        setPlayback((prev) =>
          prev ? { ...prev, is_playing: true, progress_ms: 0, item: track } : prev
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo reproducir la canción.');
      } finally {
        transitionLockRef.current = false;
        setIsLoading(false);
      }
    },
    [
      station,
      ensureDevice,
      loadStationMedia,
      runPlayWithActivation,
      startMusicBlock,
      switchToMusicNow,
      syncProgressAnchor,
    ]
  );

  // Callback cuando termina un video en YouTube Audio Player
  youtubeEndedHandlerRef.current = () => {
    const activeStation = stationRef.current;
    if (!activeStation || transitionLockRef.current) return;
    if (activeProviderRef.current !== 'youtube') return;

    void (async () => {
      transitionLockRef.current = true;
      try {
        if (modeRef.current === 'PLAYING_MUSIC') {
          const block = musicBlockRef.current;
          const nextIdx = trackIndexRef.current + 1;
          if (nextIdx < block.length) {
            const nextTrack = block[nextIdx];
            const videoId = extractYouTubeVideoIdFromUri(nextTrack.uri);
            if (videoId) {
              await ytPlayer.loadAndPlay(videoId, 0);
              activeYouTubeItemRef.current = nextTrack;
              setCurrentTrackIndex(nextIdx);
              setPlayback(
                buildYouTubePlaybackState(
                  nextTrack,
                  ytPlayer.getSnapshot(),
                  activeStation.shufflePlaylist
                )
              );
              syncProgressAnchor(0, nextTrack.duration_ms, true);
              return;
            }
          }
          await startPodcastBlock(activeStation);
        } else if (modeRef.current === 'PLAYING_PODCAST') {
          const ep = episodeRef.current;
          if (ep) {
            const latest = getStationProgress(activeStation.id);
            saveStationProgress(activeStation.id, {
              ...latest,
              activeEpisode: null,
              completedEpisodeIds: Array.from(
                new Set([...latest.completedEpisodeIds, ep.episodeId])
              ),
            });
            setCurrentEpisode(null);
          }
          await startMusicBlock(activeStation, undefined, activeStation.songsBetweenPodcasts);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al avanzar en YouTube.');
      } finally {
        transitionLockRef.current = false;
      }
    })();
  };

  // Reemplaza en el lugar un video no embebible sin romper la estructura de tanda musical / podcast
  youtubeEmbedErrorHandlerRef.current = (failedUri?: string) => {
    const activeStation = stationRef.current;
    if (!activeStation || transitionLockRef.current) return;
    if (activeProviderRef.current !== 'youtube') return;

    void (async () => {
      transitionLockRef.current = true;
      try {
        if (modeRef.current === 'PLAYING_MUSIC') {
          const blockedSet = new Set(loadUnembeddableUris());
          if (failedUri) blockedSet.add(failedUri);

          const allTracks = cachedTracksRef.current?.tracks ?? [];
          const block = [...musicBlockRef.current];
          const currentIdx = Math.min(Math.max(0, trackIndexRef.current), Math.max(0, block.length - 1));
          const inBlockUris = new Set(block.map((t) => t.uri));
          const progress = getStationProgress(activeStation.id);
          const recentSet = new Set(progress.recentTrackUris);

          let candidates = allTracks.filter(
            (t) => !blockedSet.has(t.uri) && !inBlockUris.has(t.uri) && !recentSet.has(t.uri)
          );
          if (candidates.length === 0) {
            candidates = allTracks.filter((t) => !blockedSet.has(t.uri) && !inBlockUris.has(t.uri));
          }
          if (candidates.length === 0) {
            candidates = allTracks.filter((t) => !blockedSet.has(t.uri));
          }

          if (candidates.length === 0) {
            setError('No quedan canciones embebibles en esta playlist de YouTube.');
            return;
          }

          const replacement = activeStation.shufflePlaylist
            ? candidates[Math.floor(Math.random() * candidates.length)]
            : candidates[0];
          const videoId = extractYouTubeVideoIdFromUri(replacement.uri);
          if (!videoId) {
            setError('Video de reemplazo inválido en la playlist de YouTube.');
            return;
          }

          if (block.length > 0) {
            block[currentIdx] = replacement;
          } else {
            block.push(replacement);
          }

          saveStationProgress(activeStation.id, {
            ...progress,
            recentTrackUris: [...progress.recentTrackUris, replacement.uri],
          });

          await ytPlayer.loadAndPlay(videoId, 0);
          activeYouTubeItemRef.current = replacement;
          setCurrentMusicBlock(block);
          setPlayback(
            buildYouTubePlaybackState(
              replacement,
              ytPlayer.getSnapshot(),
              activeStation.shufflePlaylist
            )
          );
          syncProgressAnchor(0, replacement.duration_ms, true);
        } else if (modeRef.current === 'PLAYING_PODCAST') {
          const ep = episodeRef.current;
          if (ep) {
            const latest = getStationProgress(activeStation.id);
            saveStationProgress(activeStation.id, {
              ...latest,
              activeEpisode: null,
              completedEpisodeIds: Array.from(
                new Set([...latest.completedEpisodeIds, ep.episodeId])
              ),
            });
            setCurrentEpisode(null);
          }
          await startPodcastBlock(activeStation);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al reemplazar video de YouTube.');
      } finally {
        transitionLockRef.current = false;
      }
    })();
  };

  // Polling en segundo plano con Web Worker cada 2 segundos
  useEffect(() => {
    if (!hasAnyProvider || !station) return;
    if (mode !== 'PLAYING_MUSIC' && mode !== 'PLAYING_PODCAST' && mode !== 'PAUSED') return;

    const stopInterval = createBackgroundInterval(() => {
      if (transitionLockRef.current) return;
      const activeStation = stationRef.current;
      if (!activeStation) return;

      void (async () => {
        try {
          if (activeProviderRef.current === 'youtube') {
            const snap = ytPlayer.getSnapshot();
            const ytState = buildYouTubePlaybackState(
              activeYouTubeItemRef.current,
              snap,
              activeStation.shufflePlaylist
            );
            setPlayback(ytState);

            const currentMode = modeRef.current;
            if (currentMode === 'PAUSED') {
              const dur =
                activeYouTubeItemRef.current?.duration_ms ??
                episodeRef.current?.durationMs ??
                snap.durationMs;
              syncProgressAnchor(snap.positionMs, dur, snap.isPlaying);
              return;
            }

            if (currentMode === 'PLAYING_MUSIC') {
              const dur = activeYouTubeItemRef.current?.duration_ms ?? snap.durationMs;
              syncProgressAnchor(snap.positionMs, dur, snap.isPlaying);
              return;
            }

            if (currentMode === 'PLAYING_PODCAST') {
              const ep = episodeRef.current;
              const activeCut = cutPointRef.current;
              if (!ep || !activeCut) return;

              const progressMs = snap.positionMs;
              const dur = ep.durationMs > 0 ? ep.durationMs : snap.durationMs;
              syncProgressAnchor(progressMs, dur, snap.isPlaying);

              const updatedEp: ActiveEpisodeState = { ...ep, positionMs: progressMs };
              setCurrentEpisode(updatedEp);
              const stored = getStationProgress(activeStation.id);
              saveStationProgress(activeStation.id, {
                ...stored,
                activeEpisode: updatedEp,
              });

              const reachedEpisodeEnd =
                (dur > 0 && progressMs >= dur - 3000) || snap.isEnded;
              const reachedCutPoint =
                snap.isPlaying && progressMs >= activeCut.cutAtMs - 1500;

                if (reachedEpisodeEnd || (activeCut.reason === 'episode_end' && reachedCutPoint)) {
                transitionLockRef.current = true;
                try {
                  const latest = getStationProgress(activeStation.id);
                  const nextProgress: StationProgress = {
                    ...latest,
                    activeEpisode: null,
                    completedEpisodeIds: Array.from(
                      new Set([...latest.completedEpisodeIds, ep.episodeId])
                    ),
                  };
                  saveStationProgress(activeStation.id, nextProgress);
                  setCurrentEpisode(null);
                  if (cachedShowsRef.current?.stationId === activeStation.id) {
                    setUpcomingEpisodes(
                      buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
                        shufflePodcasts: Boolean(activeStation.shufflePodcasts),
                      })
                    );
                    setCompletedEpisodes(
                      buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress)
                    );
                  }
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
            return;
          }

          if (!isSpotifyActive) return;
          const state = await getPlaybackState();
          if (!state) return;
          const currentMode = modeRef.current;
          if (currentMode === 'PLAYING_MUSIC' && state.item && state.item.type !== 'track') {
            // Ignore stale episode state while transitioning to or playing a music block
            return;
          }
          setPlayback(state);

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

            const idxInBlock = findTrackIndexInBlock(block, state.item);

            if (pendingTrackUriRef.current) {
              if (Date.now() < pendingTrackUriRef.current.until) {
                const targetUri = pendingTrackUriRef.current.uri;
                const matchedPending =
                  currentUri === targetUri ||
                  (idxInBlock >= 0 && block[idxInBlock]?.uri === targetUri);
                if (!matchedPending) {
                  return;
                }
              }
              pendingTrackUriRef.current = null;
            }

            if (idxInBlock >= 0) {
              setCurrentTrackIndex(idxInBlock);
            }

            const lastTrack = block[block.length - 1];
            const isLastTrack = idxInBlock === block.length - 1 || currentUri === lastTrack.uri;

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
                const nextProgress: StationProgress = {
                  ...latest,
                  activeEpisode: null,
                  completedEpisodeIds: Array.from(
                    new Set([...latest.completedEpisodeIds, ep.episodeId])
                  ),
                };
                saveStationProgress(activeStation.id, nextProgress);
                setCurrentEpisode(null);
                if (cachedShowsRef.current?.stationId === activeStation.id) {
                  setUpcomingEpisodes(
                    buildEpisodeQueue(cachedShowsRef.current.data, nextProgress, {
                      shufflePodcasts: Boolean(activeStation.shufflePodcasts),
                    })
                  );
                  setCompletedEpisodes(
                    buildCompletedEpisodes(cachedShowsRef.current.data, nextProgress)
                  );
                }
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
  }, [hasAnyProvider, isSpotifyActive, station?.id, mode, startMusicBlock, startPodcastBlock, syncProgressAnchor, ytPlayer]);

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
    const blockedSet = new Set(unembeddableUris);
    const raw = buildRadioRundown({
      station,
      mode,
      lastActiveMode,
      currentPlaybackItem: playback?.item ?? null,
      playlistTracks,
      currentMusicBlock,
      currentTrackIndex,
      currentEpisode,
      upcomingEpisodes,
      recentTrackUris: progress.recentTrackUris,
      rundownMode,
      playedHistory: sessionHistory,
    });
    if (blockedSet.size === 0) return raw;
    return raw.map((item) => {
      if (item.kind === 'music') {
        const blocked =
          (item.track?.uri ? blockedSet.has(item.track.uri) : false) ||
          item.track?.is_playable === false;
        return blocked ? { ...item, isUnembeddable: true } : item;
      }
      const blocked = blockedSet.has(item.episode.uri);
      return blocked ? { ...item, isUnembeddable: true } : item;
    });
  }, [
    station,
    mode,
    lastActiveMode,
    playback?.item,
    playlistTracks,
    currentMusicBlock,
    currentTrackIndex,
    currentEpisode,
    upcomingEpisodes,
    rundownMode,
    sessionHistory,
    unembeddableUris,
  ]);

  return {
    mode,
    lastActiveMode,
    activeProvider,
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
    completedEpisodes,
    lastSkippedEpisode,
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
    skipCurrentPodcast,
    undoLastEpisodeSkip,
    clearLastSkippedEpisode: () => setLastSkippedEpisode(null),
    restoreEpisodeToQueue,
    clearCompletedEpisodes,
    markEpisodeCompletedAndNext,
    playSpecificEpisode,
    playSpecificTrack,
    refreshEpisodes,
    refreshDevices,
    selectDevice,
    setYouTubeVideoSlot: ytPlayer.setVideoSlot,
    clearError: () => setError(null),
  };
}
