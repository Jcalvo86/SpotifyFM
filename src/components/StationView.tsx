import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FastForward,
  History,
  Mic,
  MoreVertical,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Scissors,
  Shuffle,
  Sparkles,
  Undo2,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { formatMs } from '../engine/chapterParser';
import type { SpotifyTrack } from '../spotify/types';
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
} from '../types/radio';

const SHOW_YT_PODCAST_VIDEO_KEY = 'spotifyfm_show_yt_podcast_video';

interface StationViewProps {
  station: RadioStation | null;
  mode: RadioMode;
  activeProvider: MediaProvider | null;
  lastActiveMode: 'PLAYING_MUSIC' | 'PLAYING_PODCAST';
  isLoading: boolean;
  spotifyReady: boolean;
  youtubeReady: boolean;
  currentMusicBlock: SpotifyTrack[];
  currentTrackIndex: number;
  currentEpisode: ActiveEpisodeState | null;
  cutPoint: CutPoint | null;
  upcomingEpisodes: EpisodeCandidate[];
  completedEpisodes: EpisodeCandidate[];
  lastSkippedEpisode: LastSkippedEpisode | null;
  rundown: RundownItem[];
  rundownMode: RundownDisplayMode;
  noNewEpisodesNotice: boolean;
  suspendVideoSlot?: boolean;
  onSetYouTubeVideoSlot: (el: HTMLElement | null) => void;
  onTogglePlayPause: () => void;
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  onSkipPodcast: () => void;
  onUndoSkipEpisode: () => void;
  onDismissLastSkipped: () => void;
  onRestoreEpisode: (episodeId: string, playNow?: boolean) => void;
  onClearCompletedEpisodes: () => void;
  onToggleShufflePodcasts: () => void;
  onRefreshEpisodes: () => void;
  onPlayEpisode: (ep: EpisodeCandidate, startMsOverride?: number) => void;
  onPlayTrack: (
    track: SpotifyTrack | null,
    blockReason?: 'intro' | 'between_segments' | 'between_podcasts'
  ) => void;
  onMarkEpisodeDone: (episodeId: string) => void;
  onChangeRundownMode: (mode: RundownDisplayMode) => void;
  onCreateStation: () => void;
  onEditStation: (station: RadioStation) => void;
  onOpenSettings: () => void;
}

export const StationView: React.FC<StationViewProps> = ({
  station,
  mode,
  activeProvider,
  lastActiveMode,
  isLoading,
  spotifyReady,
  youtubeReady,
  currentEpisode,
  cutPoint,
  upcomingEpisodes,
  completedEpisodes,
  lastSkippedEpisode,
  rundown,
  rundownMode,
  noNewEpisodesNotice,
  suspendVideoSlot = false,
  onSetYouTubeVideoSlot,
  onTogglePlayPause,
  onSwitchToMusic,
  onSwitchToPodcast,
  onSkipPodcast,
  onUndoSkipEpisode,
  onDismissLastSkipped,
  onRestoreEpisode,
  onClearCompletedEpisodes,
  onToggleShufflePodcasts,
  onRefreshEpisodes,
  onPlayEpisode,
  onPlayTrack,
  onMarkEpisodeDone,
  onChangeRundownMode,
  onCreateStation,
  onEditStation,
  onOpenSettings,
}) => {
  const [showRundownMenu, setShowRundownMenu] = useState(false);
  const [showCompletedList, setShowCompletedList] = useState(false);
  const [showPodcastVideo, setShowPodcastVideo] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHOW_YT_PODCAST_VIDEO_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const videoSlotRef = useRef<HTMLDivElement | null>(null);

  const isYouTubePodcastActive = Boolean(
    station &&
      currentEpisode &&
      activeProvider === 'youtube' &&
      (mode === 'PLAYING_PODCAST' || (mode === 'PAUSED' && lastActiveMode === 'PLAYING_PODCAST'))
  );

  useEffect(() => {
    if (!suspendVideoSlot && isYouTubePodcastActive && showPodcastVideo && videoSlotRef.current) {
      onSetYouTubeVideoSlot(videoSlotRef.current);
    } else {
      onSetYouTubeVideoSlot(null);
    }
    return () => {
      onSetYouTubeVideoSlot(null);
    };
  }, [suspendVideoSlot, isYouTubePodcastActive, showPodcastVideo, onSetYouTubeVideoSlot]);

  const handleTogglePodcastVideo = () => {
    setShowPodcastVideo((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_YT_PODCAST_VIDEO_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  if (!station) {
    return (
      <div className="h-full rounded-xl bg-gradient-to-b from-[#1f2923] via-[#121212] to-[#121212] border border-white/5 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-20 h-20 rounded-full bg-[#1DB954]/15 border border-[#1DB954]/30 flex items-center justify-center text-[#1DB954] mb-5">
          <Radio className="w-10 h-10" />
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold text-white mb-2">Bienvenido a SpotifyFM</h2>
        <p className="text-sm sm:text-base text-[#B3B3B3] max-w-md mb-6">
          Creá tu primera estación combinando una playlist musical con tus podcasts favoritos.
          La radio busca episodios nuevos y los intercala automáticamente entre tandas de canciones.
        </p>
        <button
          type="button"
          onClick={onCreateStation}
          className="rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold px-7 py-3.5 transition hover:scale-105 cursor-pointer"
        >
          Crear mi primera estación
        </button>
      </div>
    );
  }

  const isPlaying = mode === 'PLAYING_MUSIC' || mode === 'PLAYING_PODCAST';
  const usesSpotify =
    (station.musicProvider ?? 'spotify') === 'spotify' ||
    station.shows.some((s) => (s.provider ?? 'spotify') === 'spotify');
  const usesYouTube =
    station.musicProvider === 'youtube' ||
    station.shows.some((s) => s.provider === 'youtube');
  const missingSpotify = usesSpotify && !spotifyReady;
  const missingYouTube = usesYouTube && !youtubeReady;

  return (
    <div className="h-full rounded-xl bg-[#121212] border border-white/5 overflow-y-auto flex flex-col">
      {/* Banner estilo Spotify */}
      <div className="bg-gradient-to-b from-[#1b4332] via-[#152820] to-[#121212] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6">
          <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-lg shadow-2xl overflow-hidden bg-[#282828] shrink-0">
            {station.playlistImage ? (
              <img
                src={station.playlistImage}
                alt={station.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#1DB954]">
                <Radio className="w-14 h-14" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/40 border border-white/10 px-3 py-0.5 text-xs font-mono font-semibold text-[#1ED760]">
                {station.frequency}
              </span>
              {isPlaying && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 border border-red-500/40 px-2.5 py-0.5 text-[11px] font-bold text-red-300">
                  <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                  ON AIR
                </span>
              )}
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white truncate">
              {station.name}
            </h1>

            <p className="mt-2 text-xs sm:text-sm text-[#D1D5DB]">
              Playlist: <strong className="text-white">{station.playlistName}</strong> ·{' '}
              {station.songsBetweenSegments}{' '}
              {station.songsBetweenSegments === 1 ? 'canción' : 'canciones'} entre segmentos ·{' '}
              {station.songsBetweenPodcasts}{' '}
              {station.songsBetweenPodcasts === 1 ? 'canción' : 'canciones'} entre podcasts ·
              Bloques de {station.podcastBlockMinutes} min
              {station.preferChapters ? ' (o por capítulos)' : ''}
              {station.shufflePodcasts ? ' · Episodios aleatorios' : ''}
            </p>
          </div>
        </div>

        {/* Barra de acciones estilo Spotify */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onTogglePlayPause}
            disabled={isLoading}
            className="w-14 h-14 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-xl transition cursor-pointer disabled:opacity-60"
            title={isPlaying ? 'Pausar radio' : 'Iniciar radio'}
          >
            {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-0.5" />}
          </button>

          {mode === 'PLAYING_PODCAST' ? (
            <>
              <button
                type="button"
                onClick={onSwitchToMusic}
                disabled={isLoading}
                className="rounded-full bg-[#242424] hover:bg-[#333333] border border-white/10 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 flex items-center gap-2 transition cursor-pointer"
              >
                <Music2 className="w-4 h-4 text-[#1DB954]" />
                Ir a música ahora
              </button>
              <button
                type="button"
                onClick={onSkipPodcast}
                disabled={isLoading}
                className="rounded-full bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/40 text-[#FBBF24] hover:text-white text-xs sm:text-sm font-semibold px-4 py-2.5 flex items-center gap-2 transition cursor-pointer disabled:opacity-40"
                title="Saltar todos los segmentos de este podcast e ir a música"
              >
                <FastForward className="w-4 h-4" />
                Saltar podcast
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSwitchToPodcast}
              disabled={isLoading || station.shows.length === 0}
              className="rounded-full bg-[#242424] hover:bg-[#333333] border border-white/10 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 flex items-center gap-2 transition cursor-pointer disabled:opacity-40"
            >
              <Mic className="w-4 h-4 text-[#F59E0B]" />
              Ir a podcast ahora
            </button>
          )}

          <button
            type="button"
            onClick={onRefreshEpisodes}
            disabled={isLoading}
            className="rounded-full bg-transparent hover:bg-white/10 border border-white/15 text-[#B3B3B3] hover:text-white text-xs sm:text-sm font-medium px-4 py-2.5 flex items-center gap-2 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            Buscar episodios nuevos
          </button>

          <button
            type="button"
            onClick={onToggleShufflePodcasts}
            className={`rounded-full border text-xs sm:text-sm font-medium px-3.5 py-2.5 flex items-center gap-1.5 transition cursor-pointer ${
              station.shufflePodcasts
                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FBBF24] hover:bg-[#F59E0B]/25'
                : 'bg-transparent border-white/15 text-[#B3B3B3] hover:text-white hover:bg-white/10'
            }`}
            title="Mezclar el orden de los episodios de podcast (mantiene los segmentos de cada episodio en orden)"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Episodios aleatorios
          </button>

          <button
            type="button"
            onClick={() => onEditStation(station)}
            className="rounded-full bg-transparent hover:bg-white/10 text-[#B3B3B3] hover:text-white text-xs sm:text-sm font-medium px-3 py-2.5 transition cursor-pointer"
          >
            Configurar dial
          </button>
        </div>
      </div>

      {/* Contenido principal */}
      <div className="p-6 space-y-6 flex-1">
        {(missingSpotify || missingYouTube) && (
          <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 px-4 py-3 text-xs sm:text-sm text-[#FDE68A] flex items-center justify-between gap-3">
            <span>
              Esta estación usa{' '}
              <strong>
                {missingSpotify && missingYouTube
                  ? 'Spotify y YouTube'
                  : missingSpotify
                    ? 'Spotify'
                    : 'YouTube'}
              </strong>
              , que está desactivado o sin configurar en tu cuenta.
            </span>
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-full bg-[#F59E0B] text-black text-xs font-bold px-3.5 py-1.5 shrink-0 cursor-pointer"
            >
              Configurar
            </button>
          </div>
        )}

        {noNewEpisodesNotice && (
          <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 px-4 py-3 text-sm text-[#FDE68A] flex items-center justify-between gap-3">
            <span>
              No quedan episodios nuevos sin escuchar en tus podcasts. La radio sigue pasando música.
            </span>
            <button
              type="button"
              onClick={onRefreshEpisodes}
              className="text-xs font-bold underline shrink-0 cursor-pointer"
            >
              Reescanear
            </button>
          </div>
        )}

        {lastSkippedEpisode && (
          <div className="rounded-xl bg-[#202020] border border-[#F59E0B]/30 px-4 py-3 text-xs sm:text-sm text-white flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="text-[#B3B3B3]">Saltaste: </span>
              <strong className="text-white">{lastSkippedEpisode.title}</strong>
              {lastSkippedEpisode.showName && (
                <span className="text-[#B3B3B3]"> ({lastSkippedEpisode.showName})</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onUndoSkipEpisode}
                disabled={isLoading}
                className="rounded-full bg-[#F59E0B] hover:bg-[#FBBF24] text-black font-bold text-xs px-3 py-1.5 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Volver a este episodio
              </button>
              <button
                type="button"
                onClick={onDismissLastSkipped}
                className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 transition cursor-pointer"
                title="Cerrar aviso"
                aria-label="Cerrar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Bloque de podcast en curso o en pausa */}
        {currentEpisode && mode !== 'PLAYING_MUSIC' && (
          <section className="rounded-xl bg-[#181818] border border-white/5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#B3B3B3] flex items-center gap-2">
                {mode === 'PLAYING_PODCAST' ? (
                  <>
                    <Mic className="w-4 h-4 text-[#F59E0B]" />
                    Bloque de Podcast en curso
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 text-[#F59E0B]" />
                    Episodio en pausa para retomar
                  </>
                )}
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                {isYouTubePodcastActive && (
                  <button
                    type="button"
                    onClick={handleTogglePodcastVideo}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white bg-white/10 hover:bg-white/15 border border-white/10 px-2.5 py-1 rounded-full transition cursor-pointer"
                    title={showPodcastVideo ? 'Ocultar video de YouTube' : 'Mostrar video de YouTube'}
                  >
                    {showPodcastVideo ? (
                      <>
                        <VideoOff className="w-3.5 h-3.5" />
                        Ocultar video
                      </>
                    ) : (
                      <>
                        <Video className="w-3.5 h-3.5" />
                        Mostrar video
                      </>
                    )}
                  </button>
                )}

                {cutPoint && mode === 'PLAYING_PODCAST' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F59E0B] bg-[#F59E0B]/10 px-2.5 py-1 rounded-full">
                    <Scissors className="w-3.5 h-3.5" />
                    Corte a las {formatMs(cutPoint.cutAtMs)} (
                    {cutPoint.reason === 'chapter'
                      ? 'fin de tema'
                      : cutPoint.reason === 'episode_end'
                        ? 'fin del episodio'
                        : 'temporizador'}
                    )
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-3 mb-3">
                {currentEpisode.image && (
                  <img
                    src={currentEpisode.image}
                    alt={currentEpisode.title}
                    className="w-12 h-12 rounded-md object-cover bg-[#282828]"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate">{currentEpisode.title}</p>
                  <p className="text-xs text-[#B3B3B3] truncate">
                    {currentEpisode.showName} · Progreso {formatMs(currentEpisode.positionMs)} /{' '}
                    {formatMs(currentEpisode.durationMs)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSkipPodcast}
                  disabled={isLoading}
                  className="shrink-0 rounded-full bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/30 text-[#FBBF24] hover:text-white text-xs font-semibold px-3 py-1.5 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                  title="Saltar este episodio completo e ir a música"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  Saltar episodio
                </button>
              </div>

              {isYouTubePodcastActive && showPodcastVideo && (
                <div
                  ref={videoSlotRef}
                  className="w-full max-w-2xl aspect-video rounded-xl bg-black/70 border border-white/10 overflow-hidden mb-4"
                />
              )}

              {currentEpisode.chapters.length > 0 && (
                <div className="mt-3 pt-3 border-t border-white/5">
                  <p className="text-xs font-semibold text-[#B3B3B3] mb-2">
                    Capítulos detectados en la descripción:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {currentEpisode.chapters.map((ch, idx) => {
                      const isActiveChapter =
                        (idx === 0 && currentEpisode.positionMs < ch.endMs) ||
                        (idx === currentEpisode.chapters.length - 1 &&
                          currentEpisode.positionMs >= ch.startMs) ||
                        (currentEpisode.positionMs >= ch.startMs &&
                          currentEpisode.positionMs < ch.endMs);
                      const isCutBoundary = cutPoint && Math.abs(ch.endMs - cutPoint.cutAtMs) < 2000;

                      return (
                        <div
                          key={`${ch.startMs}-${idx}`}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs ${
                            isActiveChapter
                              ? 'bg-[#F59E0B]/15 text-[#FDE68A] border border-[#F59E0B]/30'
                              : 'bg-black/30 text-[#B3B3B3]'
                          }`}
                        >
                          <span className="truncate">{ch.title}</span>
                          <span className="font-mono shrink-0 flex items-center gap-1">
                            {isCutBoundary && <Scissors className="w-3 h-3 text-[#F59E0B]" />}
                            {formatMs(ch.startMs)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Programación FM: playlist intercalada en vivo */}
        <section>
          <div className="flex items-center justify-between mb-3 gap-2">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1DB954]" />
              Programación FM (Lo que viene)
            </h2>
            <div className="flex items-center gap-2 relative">
              <span className="text-xs text-[#B3B3B3]">
                {upcomingEpisodes.length} episodio{upcomingEpisodes.length === 1 ? '' : 's'} pendiente
                {upcomingEpisodes.length === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                onClick={() => setShowRundownMenu((v) => !v)}
                className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 transition cursor-pointer"
                title="Opciones de lista de reproducción"
                aria-label="Opciones de lista de reproducción"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showRundownMenu && (
                <div className="absolute right-0 top-8 w-64 rounded-xl bg-[#282828] border border-white/10 shadow-2xl p-1.5 z-40">
                  <p className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B3B3B3]">
                    Comportamiento de la lista
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRundownMode('keep_played');
                      setShowRundownMenu(false);
                    }}
                    className={`w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition cursor-pointer ${
                      rundownMode === 'keep_played'
                        ? 'bg-[#1DB954]/15 text-[#1ED760]'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <Check
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        rundownMode === 'keep_played' ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                    <div>
                      <span className="font-semibold block">Avanzar marcador hacia abajo</span>
                      <span className="text-[11px] text-[#B3B3B3]">
                        Mantiene arriba lo ya escuchado y baja el ▶
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRundownMode('shift_played');
                      setShowRundownMenu(false);
                    }}
                    className={`w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition cursor-pointer ${
                      rundownMode === 'shift_played'
                        ? 'bg-[#1DB954]/15 text-[#1ED760]'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <Check
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        rundownMode === 'shift_played' ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                    <div>
                      <span className="font-semibold block">Quitar reproducidos de arriba</span>
                      <span className="text-[11px] text-[#B3B3B3]">
                        Elimina lo reproducido para dejar lo actual primero
                      </span>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>

          {rundown.length === 0 ? (
            <div className="rounded-xl bg-[#181818] p-6 text-center text-sm text-[#B3B3B3]">
              No hay canciones ni episodios cargados todavía. Tocá{' '}
              <strong>Buscar episodios nuevos</strong> para volver a consultar Spotify.
            </div>
          ) : (
            <div className="space-y-1">
              {rundown.map((item, idx) => {
                if (item.kind === 'music') {
                  const reasonLabel =
                    item.blockReason === 'between_segments'
                      ? 'Entre segmentos'
                      : item.blockReason === 'between_podcasts'
                        ? 'Entre podcasts'
                        : 'Tanda inicial';

                  return (
                    <div
                      key={item.key}
                      onClick={() => onPlayTrack(item.track, item.blockReason)}
                      title={
                        item.isUnembeddable
                          ? 'No permite reproducción embebida en YouTube (se salta automáticamente)'
                          : 'Reproducir canción'
                      }
                      className={`group flex items-center gap-3 p-2.5 rounded-lg transition cursor-pointer ${
                        item.isCurrent
                          ? 'bg-[#1DB954]/15 border border-[#1DB954]/40'
                          : item.isUnembeddable
                            ? 'opacity-55 hover:opacity-80 hover:bg-[#1e1e1e]'
                            : item.isPlayed
                              ? 'opacity-50 hover:opacity-80 hover:bg-[#1e1e1e]'
                              : 'hover:bg-[#1e1e1e]'
                      }`}
                    >
                      <span className="w-6 text-xs font-mono text-center text-[#B3B3B3]">
                        {item.isCurrent ? (
                          '▶'
                        ) : item.isUnembeddable ? (
                          <Ban className="w-3.5 h-3.5 text-red-400 mx-auto" />
                        ) : item.isPlayed ? (
                          '✓'
                        ) : (
                          idx + 1
                        )}
                      </span>

                      <div className="relative w-10 h-10 rounded-md overflow-hidden bg-[#282828] shrink-0 flex items-center justify-center">
                        {item.image ? (
                          <img src={item.image} alt={item.label} className="w-full h-full object-cover" />
                        ) : (
                          <Music2 className="w-4 h-4 text-[#1DB954]" />
                        )}
                        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                          <Play className="w-4 h-4 text-white fill-current" />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p
                            className={`text-sm font-semibold truncate ${
                              item.isCurrent ? 'text-[#1DB954]' : 'text-white'
                            }`}
                          >
                            {item.label}
                          </p>
                          {item.isUnembeddable && (
                            <span
                              title="No permite reproducción embebida en YouTube"
                              className="shrink-0 text-red-400 flex items-center"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className="shrink-0 rounded bg-[#1DB954]/15 text-[#1ED760] text-[10px] font-bold px-1.5 py-0.5">
                            MÚSICA · {reasonLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#B3B3B3] truncate">{item.subtitle}</p>
                      </div>

                      {typeof item.durationMs === 'number' && (
                        <span className="hidden sm:block text-xs font-mono text-[#B3B3B3]">
                          {formatMs(item.durationMs)}
                        </span>
                      )}
                    </div>
                  );
                }

                const { episode, segment } = item;
                return (
                  <div
                    key={item.key}
                    onClick={() => onPlayEpisode(episode, segment.startMs)}
                    title={`Reproducir desde ${formatMs(segment.startMs)}`}
                    className={`group flex items-center gap-3 p-2.5 rounded-lg transition cursor-pointer ${
                      item.isCurrent
                        ? 'bg-[#F59E0B]/15 border border-[#F59E0B]/40'
                        : item.isPlayed
                          ? 'opacity-50 hover:opacity-80 bg-[#181818]/40'
                          : 'bg-[#181818]/70 hover:bg-[#222222]'
                    }`}
                  >
                    <span className="w-6 text-xs font-mono text-center text-[#FBBF24]">
                      {item.isCurrent ? (
                        '▶'
                      ) : item.isUnembeddable ? (
                        <Ban className="w-3.5 h-3.5 text-red-400 mx-auto" />
                      ) : item.isPlayed ? (
                        '✓'
                      ) : (
                        idx + 1
                      )}
                    </span>

                    <div className="relative w-10 h-10 rounded-md overflow-hidden bg-[#282828] shrink-0">
                      {episode.image ? (
                        <img
                          src={episode.image}
                          alt={episode.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#F59E0B]">
                          <Mic className="w-4 h-4" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                        <Play className="w-4 h-4 text-white fill-current" />
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p
                          className={`text-sm font-semibold truncate ${
                            item.isCurrent ? 'text-[#FBBF24]' : 'text-white'
                          }`}
                        >
                          {episode.title}
                        </p>
                        {item.isUnembeddable && (
                          <span
                            title="No permite reproducción embebida en YouTube"
                            className="shrink-0 text-red-400 flex items-center"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span className="shrink-0 rounded bg-[#F59E0B]/20 text-[#FBBF24] text-[10px] font-bold px-1.5 py-0.5">
                          PODCAST · Seg {segment.index}/{segment.total}
                        </span>
                      </div>
                      <p className="text-xs text-[#B3B3B3] truncate">
                        {episode.showName} · {segment.title} ({formatMs(segment.startMs)} →{' '}
                        {formatMs(segment.endMs)})
                      </p>
                    </div>

                    <span className="hidden sm:block text-xs font-mono text-[#B3B3B3]">
                      {formatMs(segment.endMs - segment.startMs)}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMarkEpisodeDone(episode.episodeId);
                      }}
                      title="Marcar episodio completo como escuchado"
                      className="p-2 rounded-full text-[#727272] hover:text-[#1DB954] hover:bg-white/5 transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {completedEpisodes.length > 0 && (
          <section className="rounded-xl bg-[#181818] border border-white/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowCompletedList((v) => !v)}
                className="flex items-center gap-2 text-sm font-bold text-[#D1D5DB] hover:text-white transition cursor-pointer"
              >
                <History className="w-4 h-4 text-[#F59E0B]" />
                <span>
                  Episodios escuchados / saltados ({completedEpisodes.length})
                </span>
                {showCompletedList ? (
                  <ChevronUp className="w-4 h-4 text-[#B3B3B3]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#B3B3B3]" />
                )}
              </button>

              <button
                type="button"
                onClick={onClearCompletedEpisodes}
                className="text-xs font-semibold text-[#B3B3B3] hover:text-white flex items-center gap-1.5 px-2.5 py-1 rounded-full hover:bg-white/10 transition cursor-pointer"
                title="Restaurar todos los episodios marcados como escuchados en esta estación"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar todos
              </button>
            </div>

            {showCompletedList && (
              <div className="mt-3 space-y-2">
                <p className="text-[11px] text-[#B3B3B3]">
                  Se guardan automáticamente en este navegador para no repetir lo que ya escuchaste o
                  saltaste. Podés devolver cualquiera a la cola o reproducirlo de nuevo.
                </p>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {completedEpisodes.map((ep) => (
                    <div
                      key={ep.episodeId}
                      className="flex items-center justify-between gap-3 p-2 rounded-lg bg-black/30 hover:bg-black/45 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{ep.title}</p>
                        <p className="text-[11px] text-[#B3B3B3] truncate">
                          {ep.showName}
                          {ep.durationMs > 0 ? ` · ${formatMs(ep.durationMs)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRestoreEpisode(ep.episodeId, true)}
                          disabled={isLoading}
                          className="rounded-full bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/30 text-[#FBBF24] hover:text-white text-[11px] font-semibold px-2.5 py-1 flex items-center gap-1 transition cursor-pointer disabled:opacity-40"
                          title="Reproducir este episodio desde el principio"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Reproducir
                        </button>
                        <button
                          type="button"
                          onClick={() => onRestoreEpisode(ep.episodeId, false)}
                          className="rounded-full bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold px-2.5 py-1 flex items-center gap-1 transition cursor-pointer"
                          title="Devolver a la cola pendiente"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Devolver
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
