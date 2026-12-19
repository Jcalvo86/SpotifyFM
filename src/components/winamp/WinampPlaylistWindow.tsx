import React, { useMemo, useRef, useState } from 'react';
import { formatMs } from '../../engine/chapterParser';
import type { SpotifyTrack } from '../../spotify/types';
import type {
  EpisodeCandidate,
  RadioMode,
  RadioStation,
  RundownItem,
} from '../../types/radio';

interface WinampPlaylistWindowProps {
  station: RadioStation | null;
  stations: RadioStation[];
  mode: RadioMode;
  rundown: RundownItem[];
  selectedKey?: string | null;
  onSelectKey?: (key: string | null) => void;
  currentDurationMs: number;
  currentProgressMs: number;
  isPipSupported: boolean;
  onClose: () => void;
  onSelectStation: (id: string) => void;
  onCreateStation: () => void;
  onEditStation: (station: RadioStation) => void;
  onDeleteStation: (id: string) => void;
  onExportStations: () => void;
  onImportStations: (file: File) => void;
  onPlayEpisode: (ep: EpisodeCandidate, startMsOverride?: number) => void;
  onPlayTrack: (
    track: SpotifyTrack | null,
    blockReason?: 'intro' | 'between_segments' | 'between_podcasts'
  ) => void;
  onMarkEpisodeDone: (episodeId: string) => void;
  isTouchMode?: boolean;
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  hasActiveEpisode: boolean;
  onSkipPodcast: () => void;
  onRefreshEpisodes: () => void;
  onToggleStations: () => void;
  onTogglePip: () => void;
  onPrevious: () => void;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onNext: () => void;
  onSwitchToFullMode?: () => void;
  onLogout: () => void;
}

type PopupKind = 'ADD' | 'SEL' | 'MISC' | 'LIST' | null;

export const WinampPlaylistWindow: React.FC<WinampPlaylistWindowProps> = ({
  station,
  stations,
  mode: _mode,
  rundown,
  selectedKey: controlledSelectedKey,
  onSelectKey,
  currentDurationMs,
  currentProgressMs,
  isPipSupported,
  onClose,
  onSelectStation,
  onCreateStation,
  onEditStation,
  onDeleteStation,
  onExportStations,
  onImportStations,
  onPlayEpisode,
  onPlayTrack,
  onMarkEpisodeDone,
  isTouchMode = false,
  onSwitchToMusic,
  onSwitchToPodcast,
  hasActiveEpisode,
  onSkipPodcast,
  onRefreshEpisodes,
  onToggleStations,
  onTogglePip,
  onPrevious,
  onPlay,
  onPause,
  onStop,
  onNext,
  onSwitchToFullMode,
  onLogout,
}) => {
  const [shaded, setShaded] = useState(false);
  const [internalSelectedKey, setInternalSelectedKey] = useState<string | null>(null);
  const selectedKey = controlledSelectedKey !== undefined ? controlledSelectedKey : internalSelectedKey;
  const setSelectedKey = onSelectKey ?? setInternalSelectedKey;
  const [openPopup, setOpenPopup] = useState<PopupKind>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalRundownMs = useMemo(() => {
    return rundown.reduce((acc, item) => {
      if (item.kind === 'music') {
        return acc + (item.durationMs ?? 0);
      }
      return acc + Math.max(0, item.segment.endMs - item.segment.startMs);
    }, 0);
  }, [rundown]);

  const selectedItem = rundown.find((r) => r.key === selectedKey) ?? null;

  const playItem = (item: RundownItem) => {
    if (item.kind === 'podcast_segment') {
      onPlayEpisode(item.episode, item.segment.startMs);
    } else {
      onPlayTrack(item.track, item.blockReason);
    }
  };

  const handleRowDoubleClick = (item: RundownItem) => {
    playItem(item);
  };

  const handleRemClick = () => {
    if (selectedItem?.kind === 'podcast_segment') {
      onMarkEpisodeDone(selectedItem.episode.episodeId);
      setSelectedKey(null);
      return;
    }
    if (station && window.confirm(`¿Eliminar la estación "${station.name}"?`)) {
      onDeleteStation(station.id);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportStations(file);
      e.target.value = '';
    }
    setOpenPopup(null);
  };

  const togglePopup = (kind: PopupKind) => {
    setOpenPopup((prev) => (prev === kind ? null : kind));
  };

  return (
    <div
      className={
        shaded
          ? 'winamp-window shrink-0'
          : 'winamp-window flex flex-col flex-1 min-h-[158px]'
      }
      style={shaded ? { height: 14, overflow: 'hidden' } : { overflow: 'visible' }}
    >
      {/* Titlebar */}
      <div className="winamp-titlebar shrink-0">
        <div className="winamp-titlebar-bars" />
        <span className="winamp-titlebar-text">WINAMP PLAYLIST</span>
        <div className="winamp-titlebar-bars" />
        <button
          type="button"
          onClick={() => setShaded((s) => !s)}
          title={shaded ? 'Expandir Playlist' : 'Colapsar Playlist'}
          className="winamp-titlebar-btn"
        >
          ■
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar Playlist"
          className="winamp-titlebar-btn"
        >
          ×
        </button>
      </div>

      {!shaded && (
        <div
          className="relative flex-1 min-h-0 flex flex-col"
          style={{ width: 273, padding: '4px 8px', gap: 4 }}
        >
          {/* Black Playlist LCD Area */}
          <div
            className="winamp-lcd winamp-scrollbar overflow-y-auto flex-1 min-h-0"
            style={{
              width: 257,
              padding: '2px 3px',
            }}
          >
            {!station ? (
              <div className="text-[9px] font-mono text-[#00e600] p-2">
                1. Sin estación seleccionada — Click en ADD para crear una.
              </div>
            ) : rundown.length === 0 ? (
              <div className="text-[9px] font-mono text-[#00e600] p-2">
                1. Cargando programación de {station.name}...
              </div>
            ) : (
              rundown.map((item, idx) => {
                const isSelected = selectedKey === item.key;
                const isCurrent = item.isCurrent;
                const num = idx + 1;

                const title =
                  item.kind === 'music'
                    ? item.subtitle && item.track
                      ? `${item.subtitle} - ${item.label}`
                      : item.label
                    : `[POD ${item.segment.index}/${item.segment.total}] ${item.episode.showName} - ${item.episode.title}`;

                const durMs =
                  item.kind === 'music'
                    ? item.durationMs ?? 0
                    : Math.max(0, item.segment.endMs - item.segment.startMs);

                return (
                  <div
                    key={item.key}
                    onClick={() => {
                      setSelectedKey(item.key);
                      if (isTouchMode) {
                        playItem(item);
                      }
                    }}
                    onDoubleClick={() => handleRowDoubleClick(item)}
                    title={isTouchMode ? 'Tocar para reproducir' : 'Doble click para reproducir'}
                    className="flex items-center justify-between gap-2 px-[3px] cursor-pointer font-mono"
                    style={{
                      height: 13,
                      fontSize: 9,
                      lineHeight: '13px',
                      fontWeight: isCurrent ? 700 : 400,
                      backgroundColor: isSelected
                        ? '#0000c6'
                        : isCurrent
                          ? 'rgba(255, 255, 255, 0.12)'
                          : 'transparent',
                      color: isCurrent
                        ? '#ffffff'
                        : item.isPlayed
                          ? '#3b6b3b'
                          : item.kind === 'podcast_segment'
                            ? '#a8ff60'
                            : '#00e600',
                    }}
                  >
                    <span className="truncate">
                      {isCurrent ? '▶ ' : ''}
                      {num}. {title}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {durMs > 0 ? formatMs(durMs) : '--:--'}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {/* Bottom Control Bar */}
          <div
            className="shrink-0 flex items-center justify-between"
            style={{ width: 257, height: 28 }}
          >
            {/* Left 4 buttons: ADD, REM, SEL, MISC */}
            <div className="flex items-center gap-[3px]">
              <button
                type="button"
                onClick={() => togglePopup('ADD')}
                title="Agregar / Editar estación / Importar / Exportar"
                className={`winamp-btn ${openPopup === 'ADD' ? 'is-pressed' : ''}`}
                style={{ width: 24, height: 18, fontSize: 7, fontWeight: 700 }}
              >
                ADD
              </button>
              <button
                type="button"
                onClick={handleRemClick}
                title={
                  selectedItem?.kind === 'podcast_segment'
                    ? 'Marcar episodio seleccionado como escuchado'
                    : 'Eliminar estación actual'
                }
                className="winamp-btn"
                style={{ width: 24, height: 18, fontSize: 7, fontWeight: 700 }}
              >
                REM
              </button>
              <button
                type="button"
                onClick={() => togglePopup('SEL')}
                title="Seleccionar estación o modo Música/Podcast"
                className={`winamp-btn ${openPopup === 'SEL' ? 'is-pressed' : ''}`}
                style={{ width: 24, height: 18, fontSize: 7, fontWeight: 700 }}
              >
                SEL
              </button>
              <button
                type="button"
                onClick={() => togglePopup('MISC')}
                title="Opciones: Refrescar, PiP, Estaciones, Salir"
                className={`winamp-btn ${openPopup === 'MISC' ? 'is-pressed' : ''}`}
                style={{ width: 25, height: 18, fontSize: 7, fontWeight: 700 }}
              >
                MISC
              </button>
            </div>

            {/* Center Duration + Mini Transport */}
            <div className="flex flex-col items-center justify-between" style={{ width: 108, height: 26 }}>
              <div
                className="winamp-lcd flex items-center px-[4px] font-mono text-[8px] text-[#00e600] w-full"
                style={{ height: 12 }}
              >
                <span className="truncate">
                  {formatMs(currentDurationMs)}/{formatMs(totalRundownMs)}
                </span>
              </div>
              <div className="flex items-center justify-between w-full px-[1px]" style={{ height: 11 }}>
                <div className="flex items-center gap-[4px] text-[7px] text-[#d5d9de]">
                  <button type="button" onClick={onPrevious} className="cursor-pointer hover:text-white bg-transparent border-0 p-0" title="Anterior">⏮</button>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedItem && !selectedItem.isCurrent) {
                        playItem(selectedItem);
                      } else {
                        onPlay();
                      }
                    }}
                    className="cursor-pointer hover:text-white bg-transparent border-0 p-0"
                    title="Play"
                  >
                    ▶
                  </button>
                  <button type="button" onClick={onPause} className="cursor-pointer hover:text-white bg-transparent border-0 p-0" title="Pausa">⏸</button>
                  <button type="button" onClick={onStop} className="cursor-pointer hover:text-white bg-transparent border-0 p-0" title="Stop">⏹</button>
                  <button type="button" onClick={onNext} className="cursor-pointer hover:text-white bg-transparent border-0 p-0" title="Siguiente">⏭</button>
                  <button type="button" onClick={onToggleStations} className="cursor-pointer hover:text-white bg-transparent border-0 p-0" title="Estaciones">⏏</button>
                </div>
                <span className="winamp-lcd px-[3px] font-mono text-[7px] text-[#00e600]">
                  {formatMs(currentProgressMs)}
                </span>
              </div>
            </div>

            {/* Right button: LIST OPTS */}
            <button
              type="button"
              onClick={() => togglePopup('LIST')}
              title="Opciones de lista y radio"
              className={`winamp-btn flex-col leading-none ${openPopup === 'LIST' ? 'is-pressed' : ''}`}
              style={{ width: 32, height: 18, fontSize: 6, fontWeight: 700 }}
            >
              <span>LIST</span>
              <span>OPTS</span>
            </button>
          </div>

          {/* Popups */}
          {openPopup === 'ADD' && (
            <div className="winamp-popup absolute z-50" style={{ left: 8, bottom: 34, width: 130, padding: 2 }}>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onCreateStation();
                }}
                className="winamp-popup-item"
              >
                <span>+ Nueva estación</span>
              </button>
              {station && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onEditStation(station);
                  }}
                  className="winamp-popup-item"
                >
                  <span>✎ Editar estación</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="winamp-popup-item"
              >
                <span>↑ Importar JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onExportStations();
                }}
                className="winamp-popup-item"
              >
                <span>↓ Exportar JSON</span>
              </button>
            </div>
          )}

          {openPopup === 'SEL' && (
            <div className="winamp-popup absolute z-50" style={{ left: 36, bottom: 34, width: 150, padding: 2 }}>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onSwitchToMusic();
                }}
                className="winamp-popup-item"
              >
                <span>♪ Ir a Música ahora</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onSwitchToPodcast();
                }}
                className="winamp-popup-item"
              >
                <span>🎙 Ir a Podcast ahora</span>
              </button>
              {hasActiveEpisode && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onSkipPodcast();
                  }}
                  className="winamp-popup-item"
                >
                  <span>⏭ Saltar podcast actual</span>
                </button>
              )}
              <div className="border-t border-[#4c4c6e] my-[2px]" />
              <div className="max-h-24 overflow-y-auto winamp-scrollbar">
                {stations.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st.id);
                      setOpenPopup(null);
                    }}
                    className="winamp-popup-item"
                    style={st.id === station?.id ? { color: '#ffffff', fontWeight: 700 } : undefined}
                  >
                    <span className="truncate">{st.frequency} {st.name}</span>
                    <span>{st.id === station?.id ? '▶' : ''}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {openPopup === 'MISC' && (
            <div className="winamp-popup absolute z-50" style={{ left: 68, bottom: 34, width: 145, padding: 2 }}>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onRefreshEpisodes();
                }}
                className="winamp-popup-item"
              >
                <span>↻ Buscar episodios nuevos</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onToggleStations();
                }}
                className="winamp-popup-item"
              >
                <span>📻 Panel de Estaciones</span>
              </button>
              {isPipSupported && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onTogglePip();
                  }}
                  className="winamp-popup-item"
                >
                  <span>❐ Ventana flotante (PiP)</span>
                </button>
              )}
              {onSwitchToFullMode && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onSwitchToFullMode();
                  }}
                  className="winamp-popup-item"
                >
                  <span>⤢ Modo Completo (Organizar)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onLogout();
                }}
                className="winamp-popup-item"
              >
                <span>⏻ Cerrar sesión Spotify</span>
              </button>
            </div>
          )}

          {openPopup === 'LIST' && (
            <div className="winamp-popup absolute z-50" style={{ right: 8, bottom: 34, width: 145, padding: 2 }}>
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onToggleStations();
                }}
                className="winamp-popup-item"
              >
                <span>📻 Abrir Estaciones FM</span>
              </button>
              {station && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onEditStation(station);
                  }}
                  className="winamp-popup-item"
                >
                  <span>⚙ Configurar dial</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpenPopup(null);
                  onRefreshEpisodes();
                }}
                className="winamp-popup-item"
              >
                <span>↻ Actualizar rundown</span>
              </button>
              {onSwitchToFullMode && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopup(null);
                    onSwitchToFullMode();
                  }}
                  className="winamp-popup-item"
                >
                  <span>⤢ Modo Completo (Organizar)</span>
                </button>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      )}
    </div>
  );
};
