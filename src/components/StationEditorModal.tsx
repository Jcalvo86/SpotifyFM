import React, { useEffect, useState } from 'react';
import { Check, Loader2, Mic, Music2, Search, X } from 'lucide-react';
import { getSavedShows, getUserPlaylists, searchShows } from '../spotify/api';
import type { SpotifyPlaylist, SpotifyShow } from '../spotify/types';
import type { RadioStation, StationShowRef } from '../types/radio';

interface StationEditorModalProps {
  isOpen: boolean;
  editingStation: RadioStation | null;
  onClose: () => void;
  onSave: (station: RadioStation) => void;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `st_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const StationEditorModal: React.FC<StationEditorModalProps> = ({
  isOpen,
  editingStation,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState('98.5 FM');
  const [selectedPlaylist, setSelectedPlaylist] = useState<SpotifyPlaylist | null>(null);
  const [selectedShows, setSelectedShows] = useState<StationShowRef[]>([]);
  const [songsBetweenSegments, setSongsBetweenSegments] = useState(1);
  const [songsBetweenPodcasts, setSongsBetweenPodcasts] = useState(2);
  const [podcastBlockMinutes, setPodcastBlockMinutes] = useState(12);
  const [preferChapters, setPreferChapters] = useState(true);
  const [shufflePlaylist, setShufflePlaylist] = useState(true);

  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [savedShows, setSavedShows] = useState<SpotifyShow[]>([]);
  const [searchResults, setSearchResults] = useState<SpotifyShow[]>([]);
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [showQuery, setShowQuery] = useState('');
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [searchingShows, setSearchingShows] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPlaylistFilter('');
    setShowQuery('');
    setSearchResults([]);

    if (editingStation) {
      setName(editingStation.name);
      setFrequency(editingStation.frequency);
      setSelectedShows(editingStation.shows);
      setSongsBetweenSegments(editingStation.songsBetweenSegments ?? 1);
      setSongsBetweenPodcasts(editingStation.songsBetweenPodcasts ?? editingStation.songsPerBlock ?? 2);
      setPodcastBlockMinutes(editingStation.podcastBlockMinutes);
      setPreferChapters(editingStation.preferChapters);
      setShufflePlaylist(editingStation.shufflePlaylist);
    } else {
      setName('');
      setFrequency('98.5 FM');
      setSelectedPlaylist(null);
      setSelectedShows([]);
      setSongsBetweenSegments(1);
      setSongsBetweenPodcasts(2);
      setPodcastBlockMinutes(12);
      setPreferChapters(true);
      setShufflePlaylist(true);
    }

    void (async () => {
      setLoadingLibrary(true);
      try {
        const [pl, sh] = await Promise.all([getUserPlaylists(), getSavedShows()]);
        setPlaylists(pl);
        setSavedShows(sh);
        if (editingStation) {
          const match = pl.find((p) => p.id === editingStation.playlistId) ?? null;
          setSelectedPlaylist(
            match ?? {
              id: editingStation.playlistId,
              name: editingStation.playlistName,
              description: null,
              images: editingStation.playlistImage ? [{ url: editingStation.playlistImage }] : [],
              owner: { display_name: '' },
              tracks: { total: 0 },
            }
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar tu biblioteca.');
      } finally {
        setLoadingLibrary(false);
      }
    })();
  }, [isOpen, editingStation]);

  const handleSearchShows = async () => {
    if (!showQuery.trim()) {
      setSearchResults([]);
      return;
    }
    setSearchingShows(true);
    try {
      const results = await searchShows(showQuery);
      setSearchResults(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error buscando podcasts.');
    } finally {
      setSearchingShows(false);
    }
  };

  const toggleShow = (show: SpotifyShow) => {
    setSelectedShows((prev) => {
      const exists = prev.some((s) => s.id === show.id);
      if (exists) return prev.filter((s) => s.id !== show.id);
      return [...prev, { id: show.id, name: show.name, image: show.images?.[0]?.url }];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Poné un nombre para tu estación.');
      return;
    }
    if (!selectedPlaylist) {
      setError('Seleccioná una playlist musical.');
      return;
    }
    if (selectedShows.length === 0) {
      setError('Seleccioná al menos un podcast.');
      return;
    }

    const station: RadioStation = {
      id: editingStation?.id ?? generateId(),
      name: name.trim(),
      frequency: frequency.trim() || '98.5 FM',
      playlistId: selectedPlaylist.id,
      playlistName: selectedPlaylist.name,
      playlistImage: selectedPlaylist.images?.[0]?.url,
      shows: selectedShows,
      songsBetweenSegments,
      songsBetweenPodcasts,
      songsPerBlock: songsBetweenPodcasts,
      podcastBlockMinutes,
      preferChapters,
      shufflePlaylist,
      createdAt: editingStation?.createdAt ?? Date.now(),
    };

    onSave(station);
    onClose();
  };

  if (!isOpen) return null;

  const filteredPlaylists = playlists.filter((p) =>
    (p?.name ?? '').toLowerCase().includes(playlistFilter.toLowerCase())
  );
  const displayedShows = searchResults.length > 0 ? searchResults : savedShows;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-[#181818] border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            {editingStation ? 'Editar estación' : 'Nueva estación FM'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-lg bg-red-500/15 border border-red-500/40 px-4 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          {/* Nombre y Dial */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-[#B3B3B3] mb-1.5">
                Nombre de la estación
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: Mañana Tech & Rock"
                className="w-full rounded-lg bg-[#242424] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#1DB954]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-[#B3B3B3] mb-1.5">
                Dial FM
              </label>
              <input
                type="text"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                placeholder="98.5 FM"
                className="w-full rounded-lg bg-[#242424] border border-white/10 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-[#1DB954]"
              />
            </div>
          </div>

          {/* Playlist */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold uppercase text-[#B3B3B3] flex items-center gap-1.5">
                <Music2 className="w-3.5 h-3.5 text-[#1DB954]" />
                Playlist musical
              </label>
              {selectedPlaylist && (
                <span className="text-xs text-[#1DB954] font-semibold">
                  Elegida: {selectedPlaylist.name}
                </span>
              )}
            </div>

            <input
              type="text"
              value={playlistFilter}
              onChange={(e) => setPlaylistFilter(e.target.value)}
              placeholder="Filtrar tus playlists..."
              className="w-full rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white mb-2 focus:outline-none focus:border-[#1DB954]"
            />

            {loadingLibrary ? (
              <div className="py-6 flex items-center justify-center text-xs text-[#B3B3B3] gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Cargando tus playlists...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                {filteredPlaylists.map((pl) => {
                  const isSelected = selectedPlaylist?.id === pl.id;
                  const imageUrl = pl.images?.[0]?.url;
                  const trackCount = pl.tracks?.total ?? pl.items?.total ?? 0;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setSelectedPlaylist(pl)}
                      className={`flex items-center gap-2.5 p-2 rounded-lg text-left transition cursor-pointer ${
                        isSelected
                          ? 'bg-[#1DB954]/20 border border-[#1DB954]'
                          : 'bg-[#242424] border border-transparent hover:bg-[#2e2e2e]'
                      }`}
                    >
                      {imageUrl ? (
                        <img
                          src={imageUrl}
                          alt={pl.name}
                          className="w-9 h-9 rounded object-cover bg-[#121212] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded bg-[#121212] shrink-0 flex items-center justify-center text-[#1DB954]">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{pl.name}</p>
                        <p className="text-[11px] text-[#B3B3B3]">{trackCount} canciones</p>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-[#1DB954] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Podcasts */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold uppercase text-[#B3B3B3] flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-[#F59E0B]" />
                Podcasts ({selectedShows.length} seleccionado{selectedShows.length === 1 ? '' : 's'})
              </label>
            </div>

            {selectedShows.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {selectedShows.map((s) => (
                  <span
                    key={s.id}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#F59E0B]/20 border border-[#F59E0B]/40 px-2.5 py-1 text-xs text-[#FDE68A]"
                  >
                    {s.name}
                    <button
                      type="button"
                      onClick={() => setSelectedShows((prev) => prev.filter((x) => x.id !== s.id))}
                      className="hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={showQuery}
                onChange={(e) => setShowQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchShows();
                  }
                }}
                placeholder="Buscar cualquier podcast en Spotify..."
                className="flex-1 rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#F59E0B]"
              />
              <button
                type="button"
                onClick={() => void handleSearchShows()}
                className="rounded-lg bg-[#282828] hover:bg-[#333333] px-3 py-2 text-xs text-white flex items-center gap-1.5 cursor-pointer"
              >
                {searchingShows ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Buscar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {displayedShows.map((show) => {
                const isSelected = selectedShows.some((s) => s.id === show.id);
                const showImg = show.images?.[0]?.url;
                return (
                  <button
                    key={show.id}
                    type="button"
                    onClick={() => toggleShow(show)}
                    className={`flex items-center gap-2.5 p-2 rounded-lg text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#F59E0B]/20 border border-[#F59E0B]'
                        : 'bg-[#242424] border border-transparent hover:bg-[#2e2e2e]'
                    }`}
                  >
                    {showImg ? (
                      <img
                        src={showImg}
                        alt={show.name}
                        className="w-9 h-9 rounded object-cover bg-[#121212] shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded bg-[#121212] shrink-0 flex items-center justify-center text-[#F59E0B]">
                        <Mic className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{show.name}</p>
                      <p className="text-[11px] text-[#B3B3B3] truncate">{show.publisher ?? ''}</p>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#F59E0B] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sintonía de bloques */}
          <div className="rounded-xl bg-[#202020] p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="flex justify-between text-xs font-semibold text-white mb-1.5">
                  <span>Canciones entre segmentos</span>
                  <span className="font-mono text-[#1DB954]">{songsBetweenSegments}</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={songsBetweenSegments}
                  onChange={(e) => setSongsBetweenSegments(Number(e.target.value))}
                  className="w-full accent-[#1DB954]"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs font-semibold text-white mb-1.5">
                  <span>Canciones entre podcasts</span>
                  <span className="font-mono text-[#1DB954]">{songsBetweenPodcasts}</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={8}
                  value={songsBetweenPodcasts}
                  onChange={(e) => setSongsBetweenPodcasts(Number(e.target.value))}
                  className="w-full accent-[#1DB954]"
                />
              </div>

              <div>
                <label className="flex justify-between text-xs font-semibold text-white mb-1.5">
                  <span>Bloque de podcast</span>
                  <span className="font-mono text-[#F59E0B]">{podcastBlockMinutes} min</span>
                </label>
                <input
                  type="range"
                  min={3}
                  max={45}
                  value={podcastBlockMinutes}
                  onChange={(e) => setPodcastBlockMinutes(Number(e.target.value))}
                  className="w-full accent-[#F59E0B]"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferChapters}
                  onChange={(e) => setPreferChapters(e.target.checked)}
                  className="accent-[#F59E0B] w-4 h-4"
                />
                Cortar al terminar cada tema/capítulo (si el episodio tiene timestamps)
              </label>

              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={shufflePlaylist}
                  onChange={(e) => setShufflePlaylist(e.target.checked)}
                  className="accent-[#1DB954] w-4 h-4"
                />
                Mezclar canciones de la playlist
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-5 py-2.5 text-sm font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold px-6 py-2.5 text-sm transition cursor-pointer"
            >
              Guardar estación
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
