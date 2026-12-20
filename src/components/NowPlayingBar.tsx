import React, { useRef, useState } from 'react';
import {
  FastForward,
  Laptop,
  LogOut,
  Mic,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Scissors,
  Settings,
  SkipForward,
  Smartphone,
  Speaker,
  Youtube,
} from 'lucide-react';
import { formatMs } from '../engine/chapterParser';
import type { SpotifyDevice, SpotifyPlaybackState, SpotifyUser } from '../spotify/types';
import type { ActiveEpisodeState, CutPoint, MediaProvider, RadioMode } from '../types/radio';
import type { YouTubeUserProfile } from '../youtube/types';

interface NowPlayingBarProps {
  mode: RadioMode;
  activeProvider: MediaProvider | null;
  playback: SpotifyPlaybackState | null;
  displayProgressMs: number;
  currentEpisode: ActiveEpisodeState | null;
  cutPoint: CutPoint | null;
  devices: SpotifyDevice[];
  selectedDeviceId: string | null;
  user: SpotifyUser | null;
  spotifyConnected: boolean;
  youtubeProfile: YouTubeUserProfile | null;
  isPipOpen: boolean;
  isPipSupported: boolean;
  webPlayerReady: boolean;
  needsStreamingReauth: boolean;
  onTogglePlayPause: () => void;
  onSkip: () => void;
  canSkipPodcast: boolean;
  onSkipPodcast: () => void;
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices: () => void;
  onReconnectChrome: () => void;
  onTogglePip: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
  onSeek?: (positionMs: number) => void;
}

function getDeviceIcon(type: string) {
  const lower = type.toLowerCase();
  if (lower.includes('smartphone')) return <Smartphone className="w-4 h-4" />;
  if (lower.includes('speaker')) return <Speaker className="w-4 h-4" />;
  return <Laptop className="w-4 h-4" />;
}

export const NowPlayingBar: React.FC<NowPlayingBarProps> = ({
  mode,
  activeProvider,
  playback,
  displayProgressMs,
  currentEpisode,
  cutPoint,
  devices,
  selectedDeviceId,
  user,
  spotifyConnected,
  youtubeProfile,
  isPipOpen,
  isPipSupported,
  webPlayerReady,
  needsStreamingReauth,
  onTogglePlayPause,
  onSkip,
  canSkipPodcast,
  onSkipPodcast,
  onSwitchToMusic,
  onSwitchToPodcast,
  onSelectDevice,
  onRefreshDevices,
  onReconnectChrome,
  onTogglePip,
  onOpenSettings,
  onLogout,
  onSeek,
}) => {
  const [showDevices, setShowDevices] = useState(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const [dragProgressMs, setDragProgressMs] = useState<number | null>(null);

  const isPlaying = mode === 'PLAYING_MUSIC' || mode === 'PLAYING_PODCAST';
  const item = playback?.item ?? null;
  const isEpisodeItem = item?.type === 'episode';

  const title =
    item?.name ??
    (mode === 'PLAYING_PODCAST' || currentEpisode ? currentEpisode?.title : 'Radio en espera');

  const subtitle = item
    ? isEpisodeItem
      ? item.show?.name ?? currentEpisode?.showName ?? 'Podcast'
      : (item.artists ?? []).map((a) => a.name).join(', ')
    : currentEpisode?.showName ?? 'Elegí una estación y dale Play';

  const coverUrl = item
    ? isEpisodeItem
      ? item.images?.[0]?.url ?? currentEpisode?.image
      : item.album?.images?.[0]?.url
    : currentEpisode?.image;

  const durationMs = item?.duration_ms ?? currentEpisode?.durationMs ?? 0;
  const progressMs =
    displayProgressMs > 0
      ? displayProgressMs
      : playback?.progress_ms ?? currentEpisode?.positionMs ?? 0;
  const effectiveProgressMs = dragProgressMs ?? progressMs;
  const progressPct = durationMs > 0 ? Math.min(100, (effectiveProgressMs / durationMs) * 100) : 0;
  const canSeek = Boolean(onSeek && durationMs > 0 && mode !== 'IDLE');

  const computeSeekMsFromClientX = (clientX: number): number => {
    const bar = progressBarRef.current;
    if (!bar || durationMs <= 0) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * durationMs);
  };

  const cutPct =
    mode === 'PLAYING_PODCAST' && cutPoint && durationMs > 0
      ? Math.min(100, (cutPoint.cutAtMs / durationMs) * 100)
      : null;

  const remainingToCutMs =
    mode === 'PLAYING_PODCAST' && cutPoint ? Math.max(0, cutPoint.cutAtMs - effectiveProgressMs) : null;

  const activeDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices.find((d) => d.is_active);

  return (
    <footer className="shrink-0 bg-black border-t border-white/10 px-3 sm:px-5 pt-2 pb-3 flex flex-col sm:flex-row items-center justify-between gap-2.5">
      {/* Izquierda: Info de pista/episodio */}
      <div className="w-full sm:w-[30%] flex items-center gap-3 min-w-0">
        <div className="w-12 h-12 rounded-md overflow-hidden bg-[#282828] shrink-0 flex items-center justify-center">
          {coverUrl ? (
            <img src={coverUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            <Music2 className="w-5 h-5 text-[#727272]" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-semibold text-white truncate">{title}</p>
            {mode === 'PLAYING_MUSIC' && (
              <span className="shrink-0 rounded bg-[#1DB954]/20 text-[#1ED760] text-[10px] font-bold px-1.5 py-0.5">
                MÚSICA
              </span>
            )}
            {mode === 'PLAYING_PODCAST' && (
              <span className="shrink-0 rounded bg-[#F59E0B]/20 text-[#FBBF24] text-[10px] font-bold px-1.5 py-0.5">
                PODCAST
              </span>
            )}
          </div>
          <p className="text-xs text-[#B3B3B3] truncate">{subtitle}</p>
        </div>
      </div>

      {/* Centro: Controles y barra de progreso con marca de corte */}
      <div className="w-full sm:w-[42%] max-w-xl flex flex-col items-center gap-1">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={mode === 'PLAYING_PODCAST' ? onSwitchToMusic : onSwitchToPodcast}
            className="text-xs font-semibold text-[#B3B3B3] hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-white/10 transition cursor-pointer"
            title={mode === 'PLAYING_PODCAST' ? 'Cambiar a música ahora' : 'Cambiar a podcast ahora'}
          >
            {mode === 'PLAYING_PODCAST' ? (
              <>
                <Music2 className="w-3.5 h-3.5 text-[#1DB954]" />
                <span className="hidden md:inline">Música</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-[#F59E0B]" />
                <span className="hidden md:inline">Podcast</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            className="w-9 h-9 rounded-full bg-white hover:scale-105 active:scale-95 text-black flex items-center justify-center transition cursor-pointer"
            title={isPlaying ? 'Pausar' : 'Reproducir'}
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onSkip}
            className="text-[#B3B3B3] hover:text-white p-1.5 transition cursor-pointer"
            title={mode === 'PLAYING_PODCAST' ? 'Saltar segmento actual' : 'Siguiente'}
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          {canSkipPodcast && (
            <button
              type="button"
              onClick={onSkipPodcast}
              className="text-xs font-semibold text-[#FBBF24] hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/30 transition cursor-pointer"
              title="Saltar podcast completo e ir a música (luego empieza un nuevo episodio)"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Saltar podcast</span>
            </button>
          )}
        </div>

        <div className="w-full flex items-center gap-2 text-[11px] font-mono text-[#B3B3B3]">
          <span className="w-10 text-right">{formatMs(effectiveProgressMs)}</span>
          <div
            role="slider"
            tabIndex={canSeek ? 0 : -1}
            aria-label="Posición de reproducción"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={Math.round(effectiveProgressMs)}
            onPointerDown={(e) => {
              if (!canSeek) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragProgressMs(computeSeekMsFromClientX(e.clientX));
            }}
            onPointerMove={(e) => {
              if (dragProgressMs === null) return;
              setDragProgressMs(computeSeekMsFromClientX(e.clientX));
            }}
            onPointerUp={(e) => {
              if (dragProgressMs === null) return;
              const targetMs = computeSeekMsFromClientX(e.clientX);
              setDragProgressMs(null);
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              onSeek?.(targetMs);
            }}
            onPointerCancel={() => {
              setDragProgressMs(null);
            }}
            onKeyDown={(e) => {
              if (!canSeek || !onSeek) return;
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onSeek(Math.min(durationMs, effectiveProgressMs + 5000));
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onSeek(Math.max(0, effectiveProgressMs - 5000));
              }
            }}
            className={`py-2 -my-2 flex-1 group select-none ${
              canSeek ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <div
              ref={progressBarRef}
              className="relative h-1.5 bg-[#4D4D4D] rounded-full overflow-visible"
            >
              <div
                className={`h-full rounded-full ${
                  dragProgressMs !== null ? 'transition-none' : 'transition-all'
                } ${mode === 'PLAYING_PODCAST' ? 'bg-[#F59E0B]' : 'bg-[#1DB954]'}`}
                style={{ width: `${progressPct}%` }}
              />
              {canSeek && (
                <div
                  className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow transition-opacity ${
                    dragProgressMs !== null ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                  style={{ left: `${progressPct}%` }}
                />
              )}
              {cutPct !== null && (
                <div
                  className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-[#F59E0B]"
                  style={{ left: `calc(${cutPct}% - 5px)` }}
                  title={`Próximo corte: ${formatMs(cutPoint!.cutAtMs)}`}
                />
              )}
            </div>
          </div>
          <span className="w-10">{formatMs(durationMs)}</span>
        </div>

        {remainingToCutMs !== null && (
          <p className="text-[11px] text-[#FBBF24] flex items-center gap-1">
            <Scissors className="w-3 h-3" />
            Próximo corte a música en <span className="font-mono font-bold">{formatMs(remainingToCutMs)}</span>
          </p>
        )}
      </div>

      {/* Derecha: PiP flotante, dispositivos y usuario */}
      <div className="w-full sm:w-[28%] flex items-center justify-end gap-2 relative">
        {isPipSupported && (
          <button
            type="button"
            onClick={onTogglePip}
            className={`p-2 rounded-full transition cursor-pointer ${
              isPipOpen
                ? 'text-[#1DB954] bg-[#1DB954]/15'
                : 'text-[#B3B3B3] hover:text-white hover:bg-white/10'
            }`}
            title="Abrir mini reproductor flotante (siempre visible en PC)"
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>
        )}

        {activeProvider === 'youtube' || !spotifyConnected ? (
          <div
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full text-red-300 bg-red-500/15"
            title="Reproducción de audio desde YouTube en este navegador"
          >
            <Youtube className="w-4 h-4" />
            <span className="hidden sm:inline">YouTube Audio</span>
          </div>
        ) : (
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowDevices((v) => !v);
                onRefreshDevices();
              }}
              className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full transition cursor-pointer ${
                activeDevice
                  ? 'text-[#1DB954] bg-[#1DB954]/10 hover:bg-[#1DB954]/20'
                  : 'text-[#B3B3B3] hover:text-white hover:bg-white/10'
              }`}
              title="Seleccionar dispositivo de Spotify"
            >
              {activeDevice ? getDeviceIcon(activeDevice.type) : <Laptop className="w-4 h-4" />}
              <span className="hidden sm:inline max-w-[140px] truncate">
                {activeDevice?.name ?? 'Dispositivo'}
              </span>
            </button>

            {showDevices && (
              <div className="absolute bottom-12 right-0 w-72 rounded-xl bg-[#282828] border border-white/10 shadow-2xl p-3 z-50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-white">Conectar a un dispositivo</span>
                  <button
                    type="button"
                    onClick={onRefreshDevices}
                    className="p-1 text-[#B3B3B3] hover:text-white cursor-pointer"
                    title="Actualizar"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
                {needsStreamingReauth ? (
                  <div className="mb-2.5 rounded-lg bg-[#1DB954]/10 border border-[#1DB954]/30 p-2.5 space-y-2">
                    <p className="text-[11px] text-[#D1D5DB] leading-snug">
                      Activá el reproductor integrado para escuchar en Chrome sin tener que abrir Spotify aparte.
                    </p>
                    <button
                      type="button"
                      onClick={onReconnectChrome}
                      className="w-full rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold py-1.5 px-3 transition cursor-pointer"
                    >
                      Activar reproductor en Chrome
                    </button>
                  </div>
                ) : webPlayerReady ? (
                  <p className="mb-2 text-[11px] text-[#1ED760] font-medium">
                    ● Reproductor Chrome activo
                  </p>
                ) : null}
                {devices.length === 0 ? (
                  <p className="text-xs text-[#B3B3B3] py-2">
                    No se detectaron dispositivos activos. Abrí Spotify en tu PC o celular.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {devices.map((dev) => {
                      const isSelected = dev.id === selectedDeviceId || dev.is_active;
                      return (
                        <button
                          key={dev.id ?? dev.name}
                          type="button"
                          disabled={!dev.id}
                          onClick={() => {
                            if (dev.id) {
                              onSelectDevice(dev.id);
                              setShowDevices(false);
                            }
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition cursor-pointer ${
                            isSelected
                              ? 'bg-[#1DB954]/20 text-[#1ED760] font-semibold'
                              : 'text-white hover:bg-white/10'
                          }`}
                        >
                          {getDeviceIcon(dev.type)}
                          <span className="flex-1 truncate">{dev.name}</span>
                          {dev.is_active && <span className="text-[10px]">Activo</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 pl-2 border-l border-white/10">
          {(user?.display_name ?? user?.id ?? youtubeProfile?.title) && (
            <span className="hidden md:inline text-xs text-[#B3B3B3] max-w-[100px] truncate">
              {user?.display_name ?? user?.id ?? youtubeProfile?.title}
            </span>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Configuración de plataformas"
          >
            <Settings className="w-4 h-4" />
          </button>
          {spotifyConnected && (
            <button
              type="button"
              onClick={onLogout}
              className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 transition cursor-pointer"
              title="Cerrar sesión de Spotify"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
};
