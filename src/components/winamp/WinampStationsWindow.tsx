import React, { useRef } from 'react';
import { formatMs } from '../../engine/chapterParser';
import type { SpotifyDevice, SpotifyUser } from '../../spotify/types';
import type { CutPoint, RadioMode, RadioStation } from '../../types/radio';

interface WinampStationsWindowProps {
  stations: RadioStation[];
  selectedStation: RadioStation | null;
  mode: RadioMode;
  isLoading: boolean;
  cutPoint: CutPoint | null;
  progressMs: number;
  devices: SpotifyDevice[];
  selectedDeviceId: string | null;
  user: SpotifyUser | null;
  isPipSupported: boolean;
  isPipOpen: boolean;
  onClose: () => void;
  onSelectStation: (id: string) => void;
  onCreateStation: () => void;
  onEditStation: (station: RadioStation) => void;
  onDeleteStation: (id: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  onRefreshEpisodes: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices: () => void;
  onTogglePip: () => void;
  onSwitchToFullMode?: () => void;
  onLogout: () => void;
}

export const WinampStationsWindow: React.FC<WinampStationsWindowProps> = ({
  stations,
  selectedStation,
  mode,
  isLoading,
  cutPoint,
  progressMs,
  devices,
  selectedDeviceId,
  user,
  isPipSupported,
  isPipOpen,
  onClose,
  onSelectStation,
  onCreateStation,
  onEditStation,
  onDeleteStation,
  onExport,
  onImport,
  onSwitchToMusic,
  onSwitchToPodcast,
  onRefreshEpisodes,
  onSelectDevice,
  onRefreshDevices,
  onTogglePip,
  onSwitchToFullMode,
  onLogout,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImport(file);
      e.target.value = '';
    }
  };

  const remainingCutMs =
    mode === 'PLAYING_PODCAST' && cutPoint ? Math.max(0, cutPoint.cutAtMs - progressMs) : null;

  return (
    <div className="winamp-window" style={{ width: 275 }}>
      {/* Titlebar */}
      <div className="winamp-titlebar">
        <div className="winamp-titlebar-bars" />
        <span className="winamp-titlebar-text">WINAMP STATIONS</span>
        <div className="winamp-titlebar-bars" />
        <button
          type="button"
          onClick={onClose}
          title="Cerrar Estaciones"
          className="winamp-titlebar-btn"
        >
          ×
        </button>
      </div>

      <div className="p-[8px] space-y-[6px]">
        {/* Station List */}
        <div className="winamp-lcd winamp-scrollbar overflow-y-auto p-[3px]" style={{ height: 112 }}>
          {stations.length === 0 ? (
            <div className="text-[9px] font-mono text-[#00e600] p-2">
              Sin estaciones. Tocá NEW para crear tu primera radio FM.
            </div>
          ) : (
            stations.map((st) => {
              const isSelected = st.id === selectedStation?.id;
              const isOnAir =
                isSelected && (mode === 'PLAYING_MUSIC' || mode === 'PLAYING_PODCAST');

              return (
                <div
                  key={st.id}
                  onClick={() => onSelectStation(st.id)}
                  className="flex items-center justify-between gap-1 px-[4px] py-[2px] cursor-pointer font-mono"
                  style={{
                    fontSize: 9,
                    backgroundColor: isSelected ? '#0000c6' : 'transparent',
                    color: isSelected ? '#ffffff' : '#00e600',
                  }}
                >
                  <div className="flex items-center gap-[4px] min-w-0">
                    <span className={`winamp-led ${isOnAir ? 'on' : ''}`} />
                    <span className="text-[#a8ff60] shrink-0">{st.frequency}</span>
                    <span className="truncate">{st.name}</span>
                  </div>
                  <div className="flex items-center gap-[3px] shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditStation(st);
                      }}
                      title="Editar"
                      className="text-[8px] text-[#c7ccd4] hover:text-white bg-transparent border-0 cursor-pointer px-[2px]"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`¿Eliminar "${st.name}"?`)) {
                          onDeleteStation(st.id);
                        }
                      }}
                      title="Eliminar"
                      className="text-[8px] text-[#ff6666] hover:text-white bg-transparent border-0 cursor-pointer px-[2px]"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Radio Mode & Cut-point LCD */}
        <div className="winamp-lcd px-[5px] py-[3px] flex items-center justify-between font-mono text-[8px]">
          <span className="text-[#00ff00] truncate">
            {mode === 'PLAYING_PODCAST'
              ? 'MODO: PODCAST'
              : mode === 'PLAYING_MUSIC'
                ? 'MODO: MÚSICA'
                : mode === 'PAUSED'
                  ? 'MODO: PAUSA'
                  : 'MODO: LISTO'}
          </span>
          {remainingCutMs !== null ? (
            <span className="text-[#ffaa00] shrink-0">CUT IN {formatMs(remainingCutMs)}</span>
          ) : (
            <span className="text-[#789878] shrink-0">
              {selectedStation ? `${selectedStation.shows.length} SHOWS` : '---'}
            </span>
          )}
        </div>

        {/* Quick Radio Controls */}
        <div className="flex items-center gap-[3px]">
          <button
            type="button"
            onClick={onSwitchToMusic}
            disabled={!selectedStation || isLoading}
            className={`winamp-btn flex-1 ${mode === 'PLAYING_MUSIC' ? 'is-pressed' : ''}`}
            style={{ height: 17, fontSize: 7, fontWeight: 700, gap: 2 }}
          >
            <span className={`winamp-led ${mode === 'PLAYING_MUSIC' ? 'on' : ''}`} />
            MUSIC
          </button>
          <button
            type="button"
            onClick={onSwitchToPodcast}
            disabled={!selectedStation || isLoading || (selectedStation?.shows.length ?? 0) === 0}
            className={`winamp-btn flex-1 ${mode === 'PLAYING_PODCAST' ? 'is-pressed' : ''}`}
            style={{ height: 17, fontSize: 7, fontWeight: 700, gap: 2 }}
          >
            <span className={`winamp-led ${mode === 'PLAYING_PODCAST' ? 'on' : ''}`} />
            PODCAST
          </button>
          <button
            type="button"
            onClick={onRefreshEpisodes}
            disabled={!selectedStation || isLoading}
            className="winamp-btn"
            style={{ width: 52, height: 17, fontSize: 7, fontWeight: 700 }}
          >
            {isLoading ? '...' : 'REFRESH'}
          </button>
        </div>

        {/* Spotify Connect Devices */}
        <div className="space-y-[3px]">
          <div className="flex items-center justify-between text-[7px] text-[#c7ccd4] font-bold">
            <span>SPOTIFY CONNECT</span>
            <button
              type="button"
              onClick={onRefreshDevices}
              className="text-[7px] text-[#e7d6a5] hover:underline bg-transparent border-0 cursor-pointer p-0"
            >
              ACTUALIZAR
            </button>
          </div>
          <select
            value={selectedDeviceId ?? ''}
            onChange={(e) => {
              if (e.target.value) onSelectDevice(e.target.value);
            }}
            className="winamp-lcd w-full text-[9px] font-mono text-[#00e600] px-[4px] py-[2px] outline-none"
          >
            {devices.length === 0 ? (
              <option value="">Sin dispositivos activos</option>
            ) : (
              devices.map((dev) => (
                <option key={dev.id ?? dev.name} value={dev.id ?? ''}>
                  {dev.name} {dev.is_active ? '(Activo)' : ''}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Bottom Actions + Account */}
        <div className="flex items-center justify-between pt-[2px] border-t border-[#3b3b58]">
          <div className="flex items-center gap-[3px]">
            <button
              type="button"
              onClick={onCreateStation}
              className="winamp-btn"
              style={{ width: 32, height: 16, fontSize: 7, fontWeight: 700 }}
            >
              NEW
            </button>
            <button
              type="button"
              onClick={() => selectedStation && onEditStation(selectedStation)}
              disabled={!selectedStation}
              className="winamp-btn"
              style={{ width: 32, height: 16, fontSize: 7, fontWeight: 700 }}
            >
              EDIT
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="winamp-btn"
              style={{ width: 28, height: 16, fontSize: 7, fontWeight: 700 }}
            >
              IMP
            </button>
            <button
              type="button"
              onClick={onExport}
              disabled={stations.length === 0}
              className="winamp-btn"
              style={{ width: 28, height: 16, fontSize: 7, fontWeight: 700 }}
            >
              EXP
            </button>
          </div>

          <div className="flex items-center gap-[3px]">
            {onSwitchToFullMode && (
              <button
                type="button"
                onClick={onSwitchToFullMode}
                title="Volver al modo completo para organizar playlists"
                className="winamp-btn"
                style={{ width: 30, height: 16, fontSize: 7, fontWeight: 700 }}
              >
                FULL
              </button>
            )}
            {isPipSupported && (
              <button
                type="button"
                onClick={onTogglePip}
                title="Ventana flotante (PiP)"
                className={`winamp-btn ${isPipOpen ? 'is-pressed' : ''}`}
                style={{ width: 26, height: 16, fontSize: 7, fontWeight: 700 }}
              >
                PIP
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              title={user ? `Cerrar sesión (${user.display_name ?? user.id})` : 'Cerrar sesión'}
              className="winamp-btn"
              style={{ width: 32, height: 16, fontSize: 7, fontWeight: 700 }}
            >
              EXIT
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>
    </div>
  );
};
