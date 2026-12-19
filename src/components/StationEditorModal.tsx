import React, { useEffect, useState } from 'react';
import { Ban, Check, Link2, Loader2, Mic, Music2, Search, X, Youtube } from 'lucide-react';
import { getSavedShows, getUserPlaylists, searchShows } from '../spotify/api';
import type { SpotifyPlaylist, SpotifyShow } from '../spotify/types';
import { loadUnembeddableUris } from '../storage/stationsStore';
import type { MediaProvider, RadioStation, StationShowRef, UserSettings } from '../types/radio';
import {
  checkYouTubePlaylistEmbeddability,
  getMyYouTubePlaylists,
  getMyYouTubeSubscriptions,
  resolveYouTubePlaylist,
  resolveYouTubeSource,
  searchYouTubeChannels,
  searchYouTubePlaylists,
  type YouTubeEmbeddabilityReport,
} from '../youtube/api';
import type { YouTubeChannel, YouTubePlaylist } from '../youtube/types';

interface StationEditorModalProps {
  isOpen: boolean;
  editingStation: RadioStation | null;
  userSettings: UserSettings;
  spotifyAuthenticated: boolean;
  youtubeReady: boolean;
  youtubeOAuthConnected: boolean;
  onClose: () => void;
  onSave: (station: RadioStation) => void;
}

interface SelectedPlaylistMeta {
  provider: MediaProvider;
  id: string;
  name: string;
  image?: string;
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
  userSettings,
  spotifyAuthenticated,
  youtubeReady,
  youtubeOAuthConnected,
  onClose,
  onSave,
}) => {
  const canUseSpotify = userSettings.providers.spotify && spotifyAuthenticated;
  const canUseYouTube = userSettings.providers.youtube && youtubeReady;
  const defaultProvider: MediaProvider = canUseSpotify
    ? 'spotify'
    : canUseYouTube
      ? 'youtube'
      : 'spotify';

  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState('98.5 FM');
  const [musicProvider, setMusicProvider] = useState<MediaProvider>(defaultProvider);
  const [selectedPlaylist, setSelectedPlaylist] = useState<SelectedPlaylistMeta | null>(null);
  const [podcastBrowseProvider, setPodcastBrowseProvider] = useState<MediaProvider>(defaultProvider);
  const [selectedShows, setSelectedShows] = useState<StationShowRef[]>([]);
  const [songsBetweenSegments, setSongsBetweenSegments] = useState(1);
  const [songsBetweenPodcasts, setSongsBetweenPodcasts] = useState(2);
  const [podcastBlockMinutes, setPodcastBlockMinutes] = useState(12);
  const [preferChapters, setPreferChapters] = useState(true);
  const [shufflePlaylist, setShufflePlaylist] = useState(true);
  const [shufflePodcasts, setShufflePodcasts] = useState(false);

  // Spotify library state
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [savedSpotifyShows, setSavedSpotifyShows] = useState<SpotifyShow[]>([]);
  const [spotifyShowSearch, setSpotifyShowSearch] = useState<SpotifyShow[]>([]);
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [showQuery, setShowQuery] = useState('');

  // YouTube library state
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistResults, setYtPlaylistResults] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistQuery, setYtPlaylistQuery] = useState('');
  const [ytSubscriptions, setYtSubscriptions] = useState<YouTubeChannel[]>([]);
  const [ytChannelResults, setYtChannelResults] = useState<YouTubeChannel[]>([]);
  const [ytSourceQuery, setYtSourceQuery] = useState('');

  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [searchingPlaylists, setSearchingPlaylists] = useState(false);
  const [searchingShows, setSearchingShows] = useState(false);
  const [ytEmbedCheck, setYtEmbedCheck] = useState<{
    status: 'idle' | 'checking' | 'done' | 'error';
    report?: YouTubeEmbeddabilityReport;
    error?: string;
  }>({ status: 'idle' });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPlaylistFilter('');
    setShowQuery('');
    setSpotifyShowSearch([]);
    setYtPlaylistQuery('');
    setYtPlaylistResults([]);
    setYtSourceQuery('');
    setYtChannelResults([]);

    if (editingStation) {
      const mp = editingStation.musicProvider ?? 'spotify';
      setName(editingStation.name);
      setFrequency(editingStation.frequency);
      setMusicProvider(mp);
      setSelectedPlaylist({
        provider: mp,
        id: editingStation.playlistId,
        name: editingStation.playlistName,
        image: editingStation.playlistImage,
      });
      setPodcastBrowseProvider(
        canUseSpotify ? 'spotify' : canUseYouTube ? 'youtube' : mp
      );
      setSelectedShows(editingStation.shows);
      setSongsBetweenSegments(editingStation.songsBetweenSegments ?? 1);
      setSongsBetweenPodcasts(editingStation.songsBetweenPodcasts ?? editingStation.songsPerBlock ?? 2);
      setPodcastBlockMinutes(editingStation.podcastBlockMinutes);
      setPreferChapters(editingStation.preferChapters);
      setShufflePlaylist(editingStation.shufflePlaylist);
      setShufflePodcasts(Boolean(editingStation.shufflePodcasts));
    } else {
      setName('');
      setFrequency('98.5 FM');
      setMusicProvider(defaultProvider);
      setPodcastBrowseProvider(defaultProvider);
      setSelectedPlaylist(null);
      setSelectedShows([]);
      setSongsBetweenSegments(1);
      setSongsBetweenPodcasts(2);
      setPodcastBlockMinutes(12);
      setPreferChapters(true);
      setShufflePlaylist(true);
      setShufflePodcasts(false);
    }

    void (async () => {
      setLoadingLibrary(true);
      try {
        const tasks: Array<Promise<void>> = [];

        if (canUseSpotify) {
          tasks.push(
            Promise.all([getUserPlaylists(), getSavedShows()]).then(([pl, sh]) => {
              setSpotifyPlaylists(pl);
              setSavedSpotifyShows(sh);
            })
          );
        } else {
          setSpotifyPlaylists([]);
          setSavedSpotifyShows([]);
        }

        if (canUseYouTube && youtubeOAuthConnected) {
          tasks.push(
            Promise.all([
              getMyYouTubePlaylists().catch(() => [] as YouTubePlaylist[]),
              getMyYouTubeSubscriptions().catch(() => [] as YouTubeChannel[]),
            ]).then(([ytPl, ytSubs]) => {
              setYtPlaylists(ytPl);
              setYtSubscriptions(ytSubs);
            })
          );
        } else {
          setYtPlaylists([]);
          setYtSubscriptions([]);
        }

        await Promise.all(tasks);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar tu biblioteca.');
      } finally {
        setLoadingLibrary(false);
      }
    })();
  }, [isOpen, editingStation, canUseSpotify, canUseYouTube, youtubeOAuthConnected, defaultProvider]);

  useEffect(() => {
    if (!isOpen || !selectedPlaylist || selectedPlaylist.provider !== 'youtube') {
      setYtEmbedCheck({ status: 'idle' });
      return;
    }

    let cancelled = false;
    setYtEmbedCheck({ status: 'checking' });

    void (async () => {
      try {
        const report = await checkYouTubePlaylistEmbeddability(
          selectedPlaylist.id,
          new Set(loadUnembeddableUris()),
          50
        );
        if (!cancelled) {
          setYtEmbedCheck({ status: 'done', report });
        }
      } catch (err) {
        if (!cancelled) {
          setYtEmbedCheck({
            status: 'error',
            error: err instanceof Error ? err.message : 'No se pudo verificar la playlist.',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedPlaylist?.id, selectedPlaylist?.provider]);

  const handleSearchSpotifyShows = async () => {
    if (!showQuery.trim()) {
      setSpotifyShowSearch([]);
      return;
    }
    setSearchingShows(true);
    setError(null);
    try {
      const results = await searchShows(showQuery);
      setSpotifyShowSearch(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error buscando podcasts en Spotify.');
    } finally {
      setSearchingShows(false);
    }
  };

  const handleSearchOrLoadYtPlaylist = async () => {
    const q = ytPlaylistQuery.trim();
    if (!q) {
      setYtPlaylistResults([]);
      return;
    }
    setSearchingPlaylists(true);
    setError(null);
    try {
      if (q.includes('youtube.com') || q.includes('youtu.be') || q.includes('list=') || /^(PL|UU|OLAK5uy_)/.test(q)) {
        const resolved = await resolveYouTubePlaylist(q);
        setYtPlaylistResults([resolved]);
        setSelectedPlaylist({
          provider: 'youtube',
          id: resolved.id,
          name: resolved.title,
          image: resolved.image,
        });
      } else {
        const results = await searchYouTubePlaylists(q);
        setYtPlaylistResults(results);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error buscando playlists en YouTube.');
    } finally {
      setSearchingPlaylists(false);
    }
  };

  const handleSearchOrAddYtSource = async () => {
    const q = ytSourceQuery.trim();
    if (!q) {
      setYtChannelResults([]);
      return;
    }
    setSearchingShows(true);
    setError(null);
    try {
      if (
        q.includes('youtube.com') ||
        q.includes('youtu.be') ||
        q.startsWith('@') ||
        /^UC[A-Za-z0-9_-]{20,}$/.test(q)
      ) {
        const resolved = await resolveYouTubeSource(q);
        setSelectedShows((prev) => {
          if (prev.some((s) => s.id === resolved.id && (s.provider ?? 'spotify') === 'youtube')) {
            return prev;
          }
          return [
            ...prev,
            {
              id: resolved.id,
              name: resolved.name,
              image: resolved.image,
              provider: 'youtube',
              sourceKind: resolved.kind,
            },
          ];
        });
        setYtSourceQuery('');
      } else {
        const results = await searchYouTubeChannels(q);
        setYtChannelResults(results);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error buscando canales en YouTube.');
    } finally {
      setSearchingShows(false);
    }
  };

  const toggleSpotifyShow = (show: SpotifyShow) => {
    setSelectedShows((prev) => {
      const exists = prev.some((s) => s.id === show.id && (s.provider ?? 'spotify') === 'spotify');
      if (exists) {
        return prev.filter((s) => !(s.id === show.id && (s.provider ?? 'spotify') === 'spotify'));
      }
      return [
        ...prev,
        {
          id: show.id,
          name: show.name,
          image: show.images?.[0]?.url,
          provider: 'spotify',
          sourceKind: 'show',
        },
      ];
    });
  };

  const toggleYouTubeChannel = (channel: YouTubeChannel) => {
    setSelectedShows((prev) => {
      const exists = prev.some((s) => s.id === channel.id && s.provider === 'youtube');
      if (exists) {
        return prev.filter((s) => !(s.id === channel.id && s.provider === 'youtube'));
      }
      return [
        ...prev,
        {
          id: channel.id,
          name: channel.title,
          image: channel.image,
          provider: 'youtube',
          sourceKind: 'channel',
        },
      ];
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
      setError('Seleccioná al menos un podcast o canal.');
      return;
    }

    const station: RadioStation = {
      id: editingStation?.id ?? generateId(),
      name: name.trim(),
      frequency: frequency.trim() || '98.5 FM',
      musicProvider: selectedPlaylist.provider,
      playlistId: selectedPlaylist.id,
      playlistName: selectedPlaylist.name,
      playlistImage: selectedPlaylist.image,
      shows: selectedShows,
      songsBetweenSegments,
      songsBetweenPodcasts,
      songsPerBlock: songsBetweenPodcasts,
      podcastBlockMinutes,
      preferChapters,
      shufflePlaylist,
      shufflePodcasts,
      createdAt: editingStation?.createdAt ?? Date.now(),
    };

    onSave(station);
    onClose();
  };

  if (!isOpen) return null;

  const filteredSpotifyPlaylists = spotifyPlaylists.filter((p) =>
    (p?.name ?? '').toLowerCase().includes(playlistFilter.toLowerCase())
  );
  const displayedSpotifyShows = spotifyShowSearch.length > 0 ? spotifyShowSearch : savedSpotifyShows;
  const displayedYtPlaylists = ytPlaylistResults.length > 0 ? ytPlaylistResults : ytPlaylists;
  const displayedYtChannels = ytChannelResults.length > 0 ? ytChannelResults : ytSubscriptions;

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

          {/* Playlist musical */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <label className="text-xs font-semibold uppercase text-[#B3B3B3] flex items-center gap-1.5">
                <Music2 className="w-3.5 h-3.5 text-[#1DB954]" />
                Playlist musical
              </label>

              <div className="flex items-center gap-1.5">
                {canUseSpotify && (
                  <button
                    type="button"
                    onClick={() => setMusicProvider('spotify')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      musicProvider === 'spotify'
                        ? 'bg-[#1DB954] text-black'
                        : 'bg-[#242424] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    Spotify
                  </button>
                )}
                {canUseYouTube && (
                  <button
                    type="button"
                    onClick={() => setMusicProvider('youtube')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                      musicProvider === 'youtube'
                        ? 'bg-red-500 text-white'
                        : 'bg-[#242424] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    <Youtube className="w-3 h-3" />
                    YouTube
                  </button>
                )}
              </div>
            </div>

            {selectedPlaylist && (
              <p className="text-xs text-[#1DB954] font-semibold mb-2">
                Elegida ({selectedPlaylist.provider === 'youtube' ? 'YouTube' : 'Spotify'}):{' '}
                {selectedPlaylist.name}
              </p>
            )}

            {musicProvider === 'spotify' ? (
              <>
                <input
                  type="text"
                  value={playlistFilter}
                  onChange={(e) => setPlaylistFilter(e.target.value)}
                  placeholder="Filtrar tus playlists de Spotify..."
                  className="w-full rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white mb-2 focus:outline-none focus:border-[#1DB954]"
                />
                {loadingLibrary ? (
                  <div className="py-6 flex items-center justify-center text-xs text-[#B3B3B3] gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Cargando tus playlists...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                    {filteredSpotifyPlaylists.map((pl) => {
                      const isSelected =
                        selectedPlaylist?.provider === 'spotify' && selectedPlaylist.id === pl.id;
                      const imageUrl = pl.images?.[0]?.url;
                      const trackCount = pl.tracks?.total ?? pl.items?.total ?? 0;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() =>
                            setSelectedPlaylist({
                              provider: 'spotify',
                              id: pl.id,
                              name: pl.name,
                              image: imageUrl,
                            })
                          }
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
              </>
            ) : (
              <>
                <div className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={ytPlaylistQuery}
                    onChange={(e) => setYtPlaylistQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchOrLoadYtPlaylist();
                      }
                    }}
                    placeholder="Buscar playlist en YouTube o pegar URL (?list=...)..."
                    className="flex-1 rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSearchOrLoadYtPlaylist()}
                    className="rounded-lg bg-[#282828] hover:bg-[#333333] px-3 py-2 text-xs text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    {searchingPlaylists ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    Buscar / Cargar
                  </button>
                </div>

                {displayedYtPlaylists.length === 0 ? (
                  <p className="text-xs text-[#727272] py-3">
                    {youtubeOAuthConnected
                      ? 'Buscá una playlist o pegá su URL arriba.'
                      : 'Buscá una playlist pública o pegá su URL (?list=...) arriba.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                    {displayedYtPlaylists.map((pl) => {
                      const isSelected =
                        selectedPlaylist?.provider === 'youtube' && selectedPlaylist.id === pl.id;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() =>
                            setSelectedPlaylist({
                              provider: 'youtube',
                              id: pl.id,
                              name: pl.title,
                              image: pl.image,
                            })
                          }
                          className={`flex items-center gap-2.5 p-2 rounded-lg text-left transition cursor-pointer ${
                            isSelected
                              ? 'bg-red-500/20 border border-red-400'
                              : 'bg-[#242424] border border-transparent hover:bg-[#2e2e2e]'
                          }`}
                        >
                          {pl.image ? (
                            <img
                              src={pl.image}
                              alt={pl.title}
                              className="w-9 h-9 rounded object-cover bg-[#121212] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded bg-[#121212] shrink-0 flex items-center justify-center text-red-400">
                              <Youtube className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-white truncate">{pl.title}</p>
                            <p className="text-[11px] text-[#B3B3B3] truncate">
                              {pl.channelTitle}
                              {pl.itemCount > 0 ? ` · ${pl.itemCount} videos` : ''}
                            </p>
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-red-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedPlaylist?.provider === 'youtube' && ytEmbedCheck.status !== 'idle' && (
                  <div className="mt-2.5">
                    {ytEmbedCheck.status === 'checking' && (
                      <div className="rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-[#B3B3B3] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-red-400 shrink-0" />
                        Verificando si los videos permiten reproducción embebida...
                      </div>
                    )}
                    {ytEmbedCheck.status === 'done' && ytEmbedCheck.report && (
                      <>
                        {ytEmbedCheck.report.embeddableCount === 0 ? (
                          <div className="rounded-lg bg-red-500/15 border border-red-500/40 px-3 py-2 text-xs text-red-200 flex items-start gap-2">
                            <Ban className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <span>
                              Ninguno de los {ytEmbedCheck.report.checkedCount} videos revisados permite
                              reproducción embebida. Probá otra playlist.
                            </span>
                          </div>
                        ) : ytEmbedCheck.report.blockedCount > 0 ? (
                          <div className="rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 px-3 py-2 text-xs text-[#FDE68A] flex items-start gap-2">
                            <Ban className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                            <span>
                              <strong>{ytEmbedCheck.report.embeddableCount}</strong> de{' '}
                              {ytEmbedCheck.report.checkedCount} videos embebibles (
                              {ytEmbedCheck.report.blockedCount} bloqueado
                              {ytEmbedCheck.report.blockedCount === 1 ? '' : 's'} por el propietario, se
                              saltarán automáticamente).
                            </span>
                          </div>
                        ) : (
                          <div className="rounded-lg bg-[#1DB954]/15 border border-[#1DB954]/40 px-3 py-2 text-xs text-[#A7F3D0] flex items-start gap-2">
                            <Check className="w-4 h-4 text-[#1DB954] shrink-0 mt-0.5" />
                            <span>
                              {ytEmbedCheck.report.checkedCount} de {ytEmbedCheck.report.checkedCount}{' '}
                              videos revisados permiten reproducción embebida (algunos sellos igual pueden
                              restringir por región al reproducir).
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Podcasts y Charlas */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <label className="text-xs font-semibold uppercase text-[#B3B3B3] flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-[#F59E0B]" />
                Podcasts / Charlas ({selectedShows.length} seleccionado
                {selectedShows.length === 1 ? '' : 's'})
              </label>

              <div className="flex items-center gap-1.5">
                {canUseSpotify && (
                  <button
                    type="button"
                    onClick={() => setPodcastBrowseProvider('spotify')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      podcastBrowseProvider === 'spotify'
                        ? 'bg-[#1DB954] text-black'
                        : 'bg-[#242424] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    Spotify
                  </button>
                )}
                {canUseYouTube && (
                  <button
                    type="button"
                    onClick={() => setPodcastBrowseProvider('youtube')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                      podcastBrowseProvider === 'youtube'
                        ? 'bg-red-500 text-white'
                        : 'bg-[#242424] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    <Youtube className="w-3 h-3" />
                    YouTube
                  </button>
                )}
              </div>
            </div>

            {selectedShows.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {selectedShows.map((s) => {
                  const isYt = s.provider === 'youtube';
                  return (
                    <span
                      key={`${s.provider ?? 'spotify'}-${s.id}`}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs border ${
                        isYt
                          ? 'bg-red-500/15 border-red-500/40 text-red-200'
                          : 'bg-[#F59E0B]/20 border-[#F59E0B]/40 text-[#FDE68A]'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase opacity-80">
                        {isYt ? 'YT' : 'SP'}
                      </span>
                      {s.name}
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedShows((prev) =>
                            prev.filter(
                              (x) =>
                                !(
                                  x.id === s.id &&
                                  (x.provider ?? 'spotify') === (s.provider ?? 'spotify')
                                )
                            )
                          )
                        }
                        className="hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {podcastBrowseProvider === 'spotify' ? (
              <>
                <div className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={showQuery}
                    onChange={(e) => setShowQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchSpotifyShows();
                      }
                    }}
                    placeholder="Buscar cualquier podcast en Spotify..."
                    className="flex-1 rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#F59E0B]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSearchSpotifyShows()}
                    className="rounded-lg bg-[#282828] hover:bg-[#333333] px-3 py-2 text-xs text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    {searchingShows ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    Buscar
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                  {displayedSpotifyShows.map((show) => {
                    const isSelected = selectedShows.some(
                      (s) => s.id === show.id && (s.provider ?? 'spotify') === 'spotify'
                    );
                    const showImg = show.images?.[0]?.url;
                    return (
                      <button
                        key={show.id}
                        type="button"
                        onClick={() => toggleSpotifyShow(show)}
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
              </>
            ) : (
              <>
                <div className="flex gap-2 mb-1.5">
                  <input
                    type="text"
                    value={ytSourceQuery}
                    onChange={(e) => setYtSourceQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchOrAddYtSource();
                      }
                    }}
                    placeholder="Buscar canal o pegar URL (/@canal, /channel/UC..., ?list=...)..."
                    className="flex-1 rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSearchOrAddYtSource()}
                    className="rounded-lg bg-[#282828] hover:bg-[#333333] px-3 py-2 text-xs text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    {searchingShows ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : ytSourceQuery.includes('youtube.com') || ytSourceQuery.startsWith('@') ? (
                      <Link2 className="w-3.5 h-3.5" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    {ytSourceQuery.includes('youtube.com') || ytSourceQuery.startsWith('@')
                      ? 'Agregar URL'
                      : 'Buscar'}
                  </button>
                </div>
                <p className="text-[11px] text-[#727272] mb-2">
                  Los videos de menos de 3 minutos (Shorts/clips) se filtran automáticamente.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                  {displayedYtChannels.map((ch) => {
                    const isSelected = selectedShows.some(
                      (s) => s.id === ch.id && s.provider === 'youtube'
                    );
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleYouTubeChannel(ch)}
                        className={`flex items-center gap-2.5 p-2 rounded-lg text-left transition cursor-pointer ${
                          isSelected
                            ? 'bg-red-500/20 border border-red-400'
                            : 'bg-[#242424] border border-transparent hover:bg-[#2e2e2e]'
                        }`}
                      >
                        {ch.image ? (
                          <img
                            src={ch.image}
                            alt={ch.title}
                            className="w-9 h-9 rounded-full object-cover bg-[#121212] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[#121212] shrink-0 flex items-center justify-center text-red-400">
                            <Youtube className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{ch.title}</p>
                          <p className="text-[11px] text-[#B3B3B3] truncate">Canal de YouTube</p>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-red-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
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

              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={shufflePodcasts}
                  onChange={(e) => setShufflePodcasts(e.target.checked)}
                  className="accent-[#F59E0B] w-4 h-4"
                />
                Mezclar episodios de podcast (mantiene los segmentos en orden)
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
