import React, { useRef } from 'react';
import { Download, Edit2, Plus, Radio, Trash2, Upload, X } from 'lucide-react';
import type { RadioMode, RadioStation } from '../types/radio';

interface SidebarProps {
  stations: RadioStation[];
  selectedStationId: string | null;
  activeMode: RadioMode;
  onSelectStation: (id: string) => void;
  onCreateStation: () => void;
  onEditStation: (station: RadioStation) => void;
  onDeleteStation: (id: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  stations,
  selectedStationId,
  activeMode,
  onSelectStation,
  onCreateStation,
  onEditStation,
  onDeleteStation,
  onExport,
  onImport,
  isOpenMobile,
  onCloseMobile,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImport(file);
      e.target.value = '';
    }
  };

  const content = (
    <div className="flex flex-col h-full bg-[#121212] rounded-xl overflow-hidden border border-white/5">
      {/* Header Biblioteca */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between border-b border-white/5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-[#1DB954] flex items-center justify-center text-black">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-sm tracking-tight text-white block leading-none">
              SpotifyFM
            </span>
            <span className="text-[11px] text-[#B3B3B3]">Tus Estaciones</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCreateStation}
            title="Nueva estación"
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-[#282828] transition cursor-pointer"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-[#282828] lg:hidden cursor-pointer"
            aria-label="Cerrar menú"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Lista de estaciones */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {stations.length === 0 ? (
          <div className="p-4 text-center rounded-xl bg-[#181818] m-2">
            <p className="text-sm font-semibold text-white mb-1">Armá tu primera radio</p>
            <p className="text-xs text-[#B3B3B3] mb-3">
              Elegí una playlist y tus podcasts favoritos para alternar música y charla.
            </p>
            <button
              type="button"
              onClick={onCreateStation}
              className="rounded-full bg-white text-black text-xs font-bold px-4 py-2 hover:scale-105 transition cursor-pointer"
            >
              Crear estación
            </button>
          </div>
        ) : (
          stations.map((station) => {
            const isSelected = station.id === selectedStationId;
            const isOnAir =
              isSelected && (activeMode === 'PLAYING_MUSIC' || activeMode === 'PLAYING_PODCAST');

            return (
              <div
                key={station.id}
                onClick={() => {
                  onSelectStation(station.id);
                  onCloseMobile();
                }}
                className={`group flex items-center gap-3 p-2.5 rounded-lg cursor-pointer transition ${
                  isSelected
                    ? 'bg-[#282828] text-white'
                    : 'hover:bg-[#1a1a1a] text-[#B3B3B3] hover:text-white'
                }`}
              >
                <div className="relative w-12 h-12 rounded-md overflow-hidden bg-[#282828] shrink-0">
                  {station.playlistImage ? (
                    <img
                      src={station.playlistImage}
                      alt={station.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[#1DB954]">
                      <Radio className="w-5 h-5" />
                    </div>
                  )}
                  {isOnAir && (
                    <span className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full bg-[#1DB954] ring-2 ring-[#121212] animate-pulse" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-sm font-semibold truncate ${
                        isSelected ? 'text-[#1DB954]' : 'text-white'
                      }`}
                    >
                      {station.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#B3B3B3] truncate">
                    <span className="truncate">
                      {station.frequency} · {station.shows.length} podcast
                      {station.shows.length === 1 ? '' : 's'}
                    </span>
                    <span className="shrink-0 flex items-center gap-1">
                      {((station.musicProvider ?? 'spotify') === 'spotify' ||
                        station.shows.some((s) => (s.provider ?? 'spotify') === 'spotify')) && (
                        <span className="rounded bg-[#1DB954]/15 text-[#1ED760] text-[9px] font-bold px-1 py-0.5 leading-none">
                          SP
                        </span>
                      )}
                      {(station.musicProvider === 'youtube' ||
                        station.shows.some((s) => s.provider === 'youtube')) && (
                        <span className="rounded bg-red-500/20 text-red-300 text-[9px] font-bold px-1 py-0.5 leading-none">
                          YT
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 group-hover:opacity-100 transition">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditStation(station);
                    }}
                    title="Editar estación"
                    className="p-1.5 rounded-full hover:bg-white/10 text-[#B3B3B3] hover:text-white cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteStation(station.id);
                    }}
                    title="Eliminar estación"
                    className="p-1.5 rounded-full hover:bg-red-500/20 text-[#B3B3B3] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Exportar / Importar */}
      <div className="p-3 border-t border-white/5 flex items-center justify-between gap-2 text-xs text-[#B3B3B3]">
        <button
          type="button"
          onClick={onExport}
          disabled={stations.length === 0}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-[#181818] hover:bg-[#242424] hover:text-white transition disabled:opacity-40 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-[#181818] hover:bg-[#242424] hover:text-white transition cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Importar
        </button>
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

  return (
    <>
      {/* Desktop */}
      <aside className="hidden lg:block w-72 shrink-0 h-full">{content}</aside>

      {/* Mobile Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" onClick={onCloseMobile} />
          <div className="relative z-50 w-72 max-w-[85vw] h-full p-2">{content}</div>
        </div>
      )}
    </>
  );
};
