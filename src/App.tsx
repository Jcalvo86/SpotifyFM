import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, PictureInPicture2, Radio, Settings } from 'lucide-react';
import { copyStylesToPipWindow, FloatingMiniPlayer } from './components/FloatingMiniPlayer';
import { LoginScreen } from './components/LoginScreen';
import { NowPlayingBar } from './components/NowPlayingBar';
import { Sidebar } from './components/Sidebar';
import { StationEditorModal } from './components/StationEditorModal';
import { StationView } from './components/StationView';
import { UserSettingsModal } from './components/UserSettingsModal';
import { useRadioEngine } from './hooks/useRadioEngine';
import { getCurrentUser } from './spotify/api';
import { getValidAccessToken, handleAuthCallback, logout } from './spotify/auth';
import type { SpotifyUser } from './spotify/types';
import {
  deleteStationProgress,
  exportStationsJson,
  loadSelectedStationId,
  loadStations,
  parseImportedStationsJson,
  saveSelectedStationId,
  saveStations,
} from './storage/stationsStore';
import { loadUserSettings, saveUserSettings } from './storage/userSettingsStore';
import type { RadioStation, RundownDisplayMode, UserSettings } from './types/radio';
import { getMyYouTubeProfile } from './youtube/api';
import {
  getStoredYouTubeProfile,
  getYouTubeApiKey,
  hasYouTubeOAuthSession,
  isYouTubeConfigured,
} from './youtube/auth';
import type { YouTubeUserProfile } from './youtube/types';

const RUNDOWN_MODE_STORAGE_KEY = 'spotifyfm:rundown_mode';

function loadRundownMode(): RundownDisplayMode {
  try {
    const saved = localStorage.getItem(RUNDOWN_MODE_STORAGE_KEY);
    if (saved === 'keep_played' || saved === 'shift_played') return saved;
  } catch {
    // ignore storage errors
  }
  return 'shift_played';
}

export function App() {
  const [userSettings, setUserSettings] = useState<UserSettings>(() => loadUserSettings());
  const [authReady, setAuthReady] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<SpotifyUser | null>(null);

  const [youtubeProfile, setYoutubeProfile] = useState<YouTubeUserProfile | null>(() =>
    getStoredYouTubeProfile()
  );
  const [youtubeOAuthConnected, setYoutubeOAuthConnected] = useState<boolean>(() =>
    hasYouTubeOAuthSession()
  );
  const [youtubeApiKeySet, setYoutubeApiKeySet] = useState<boolean>(() =>
    Boolean(getYouTubeApiKey())
  );
  const [youtubeReady, setYoutubeReady] = useState<boolean>(() => isYouTubeConfigured());
  const [forceLoginScreen, setForceLoginScreen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [stations, setStations] = useState<RadioStation[]>(() => loadStations());
  const [selectedStationId, setSelectedStationId] = useState<string | null>(() => {
    const saved = loadSelectedStationId();
    const list = loadStations();
    if (saved && list.some((s) => s.id === saved)) return saved;
    return list[0]?.id ?? null;
  });

  const [rundownMode, setRundownMode] = useState<RundownDisplayMode>(loadRundownMode);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingStation, setEditingStation] = useState<RadioStation | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const pipWindowRef = useRef<Window | null>(null);
  const [isPipOpen, setIsPipOpen] = useState(false);
  const [isFullscreenMiniOpen, setIsFullscreenMiniOpen] = useState(false);
  const getPipWindow = useCallback(() => pipWindowRef.current, []);

  const selectedStation = stations.find((s) => s.id === selectedStationId) ?? null;

  const changeRundownMode = useCallback((next: RundownDisplayMode) => {
    setRundownMode(next);
    try {
      localStorage.setItem(RUNDOWN_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleUpdateUserSettings = useCallback((next: UserSettings) => {
    setUserSettings(next);
    saveUserSettings(next);
  }, []);

  const refreshYouTubeAuthState = useCallback(() => {
    setYoutubeOAuthConnected(hasYouTubeOAuthSession());
    setYoutubeApiKeySet(Boolean(getYouTubeApiKey()));
    setYoutubeReady(isYouTubeConfigured());
    setYoutubeProfile(getStoredYouTubeProfile());
  }, []);

  useEffect(() => {
    const onYtChange = () => {
      refreshYouTubeAuthState();
      if (hasYouTubeOAuthSession() && !getStoredYouTubeProfile()) {
        void getMyYouTubeProfile()
          .then((prof) => setYoutubeProfile(prof))
          .catch(() => undefined);
      }
    };
    window.addEventListener('spotifyfm:youtube-auth-change', onYtChange);
    return () => window.removeEventListener('spotifyfm:youtube-auth-change', onYtChange);
  }, [refreshYouTubeAuthState]);

  useEffect(() => {
    const onLogout = () => {
      setIsAuthenticated(false);
      setUser(null);
    };
    window.addEventListener('spotifyfm:logout', onLogout);
    return () => window.removeEventListener('spotifyfm:logout', onLogout);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const isCallback = window.location.pathname === '/callback';
        if (isCallback) {
          await handleAuthCallback(window.location.search);
          window.history.replaceState({}, '', '/');
        }
        if (userSettings.providers.spotify || isCallback) {
          const token = await getValidAccessToken();
          if (token && !cancelled) {
            const profile = await getCurrentUser();
            if (!cancelled) {
              setUser(profile);
              setIsAuthenticated(true);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(err instanceof Error ? err.message : 'Error de autenticación con Spotify.');
          logout();
          setIsAuthenticated(false);
        }
      } finally {
        if (!cancelled) {
          setAuthReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userSettings.providers.spotify]);

  const engine = useRadioEngine(
    selectedStation,
    {
      spotifyEnabled: userSettings.providers.spotify,
      spotifyAuthenticated: isAuthenticated,
      youtubeEnabled: userSettings.providers.youtube,
      youtubeReady,
    },
    rundownMode
  );

  const canSkipPodcast =
    Boolean(engine.currentEpisode) &&
    (engine.mode === 'PLAYING_PODCAST' ||
      (engine.mode === 'PAUSED' && engine.lastActiveMode === 'PLAYING_PODCAST'));

  const handleSelectStation = (id: string) => {
    setSelectedStationId(id);
    saveSelectedStationId(id);
  };

  const handleSaveStation = (station: RadioStation) => {
    setStations((prev) => {
      const exists = prev.some((s) => s.id === station.id);
      const next = exists ? prev.map((s) => (s.id === station.id ? station : s)) : [...prev, station];
      saveStations(next);
      return next;
    });
    setSelectedStationId(station.id);
    saveSelectedStationId(station.id);
  };

  const handleToggleShufflePodcasts = () => {
    if (!selectedStation) return;
    handleSaveStation({
      ...selectedStation,
      shufflePodcasts: !selectedStation.shufflePodcasts,
    });
  };

  const handleDeleteStation = (id: string) => {
    setStations((prev) => {
      const next = prev.filter((s) => s.id !== id);
      saveStations(next);
      if (selectedStationId === id) {
        const nextSelected = next[0]?.id ?? null;
        setSelectedStationId(nextSelected);
        saveSelectedStationId(nextSelected);
      }
      return next;
    });
    deleteStationProgress(id);
  };

  const handleExportStations = () => {
    const json = exportStationsJson(stations);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spotifyfm-estaciones-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportStations = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedStationsJson(text);
      setStations((prev) => {
        const map = new Map(prev.map((s) => [s.id, s]));
        for (const st of imported) {
          map.set(st.id, st);
        }
        const merged = Array.from(map.values());
        saveStations(merged);
        if (!selectedStationId && merged[0]) {
          setSelectedStationId(merged[0].id);
          saveSelectedStationId(merged[0].id);
        }
        return merged;
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
    }
  };

  const isPipSupported = typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  const handleTogglePip = useCallback(async () => {
    if (!isPipSupported) {
      setIsFullscreenMiniOpen((v) => !v);
      return;
    }

    const existing = pipWindowRef.current;
    if (existing) {
      existing.close();
      pipWindowRef.current = null;
      setIsPipOpen(false);
      return;
    }
    if (!window.documentPictureInPicture) return;

    try {
      const hasYtPodcastVideo =
        engine.activeProvider === 'youtube' &&
        (engine.mode === 'PLAYING_PODCAST' ||
          (engine.mode === 'PAUSED' && engine.lastActiveMode === 'PLAYING_PODCAST'));
      const win = await window.documentPictureInPicture.requestWindow({
        width: 375,
        height: hasYtPodcastVideo ? 540 : 375,
      });
      copyStylesToPipWindow(win);
      win.document.title = selectedStation ? `${selectedStation.name} — Winamp` : 'Winamp — SpotifyFM';
      win.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setIsPipOpen(false);
      });
      pipWindowRef.current = win;
      setIsPipOpen(true);
    } catch (err) {
      console.warn('No se pudo abrir la ventana flotante:', err);
    }
  }, [
    engine.activeProvider,
    engine.lastActiveMode,
    engine.mode,
    isPipSupported,
    selectedStation,
  ]);

  const handleLogout = () => {
    if (pipWindowRef.current) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setIsPipOpen(false);
    }
    setIsFullscreenMiniOpen(false);
    logout();
    setIsAuthenticated(false);
    setUser(null);
  };

  const canEnterApp =
    !forceLoginScreen &&
    ((userSettings.providers.spotify && isAuthenticated) ||
      (userSettings.providers.youtube && youtubeReady));

  if (!authReady) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-[#B3B3B3] text-sm gap-3">
        <Radio className="w-6 h-6 text-[#1DB954] animate-pulse" />
        Iniciando SpotifyFM...
      </div>
    );
  }

  if (!canEnterApp) {
    return (
      <LoginScreen
        initialError={authError}
        settings={userSettings}
        onChangeSettings={handleUpdateUserSettings}
        spotifyAuthenticated={isAuthenticated}
        youtubeReady={youtubeReady}
        youtubeProfile={youtubeProfile}
        onYouTubeChanged={refreshYouTubeAuthState}
        onContinue={() => setForceLoginScreen(false)}
      />
    );
  }

  return (
    <div className="h-dvh bg-black text-white flex flex-col overflow-hidden">
      {/* Barra superior (móvil + acceso rápido a Configuración y Mini Flotante) */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2 bg-[#121212] border-b border-white/10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="lg:hidden p-2 -ml-2 rounded-full text-white hover:bg-white/10 cursor-pointer"
            aria-label="Abrir estaciones"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 font-bold text-sm">
            <Radio className="w-4 h-4 text-[#1DB954]" />
            SpotifyFM
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-white transition cursor-pointer"
            title="Configuración de plataformas (Spotify / YouTube)"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Configuración</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePip()}
            className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition cursor-pointer ${
              isPipOpen || isFullscreenMiniOpen
                ? 'bg-[#1DB954]/20 text-[#1ED760]'
                : 'bg-white/10 hover:bg-white/15 text-white'
            }`}
            title={
              isPipSupported
                ? 'Abrir mini reproductor Winamp flotante'
                : 'Abrir reproductor Winamp a pantalla completa'
            }
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
            <span>{isPipSupported ? 'Mini Flotante' : 'Reproductor'}</span>
          </button>
        </div>
      </div>

      {/* Cuerpo principal: Sidebar + Vista de Estación */}
      <div className="flex-1 min-h-0 flex gap-2 p-2">
        <Sidebar
          stations={stations}
          selectedStationId={selectedStationId}
          activeMode={engine.mode}
          onSelectStation={handleSelectStation}
          onCreateStation={() => {
            setEditingStation(null);
            setIsEditorOpen(true);
          }}
          onEditStation={(station) => {
            setEditingStation(station);
            setIsEditorOpen(true);
          }}
          onDeleteStation={handleDeleteStation}
          onExport={handleExportStations}
          onImport={(file) => void handleImportStations(file)}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        <main className="flex-1 min-w-0 h-full flex flex-col gap-2">
          {engine.error && (
            <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-4 py-2.5 text-xs sm:text-sm text-red-200 flex items-center justify-between gap-3">
              <span>{engine.error}</span>
              <button
                type="button"
                onClick={engine.clearError}
                className="text-xs font-bold underline shrink-0 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0">
            <StationView
              station={selectedStation}
              mode={engine.mode}
              activeProvider={engine.activeProvider}
              lastActiveMode={engine.lastActiveMode}
              isLoading={engine.isLoading}
              spotifyReady={userSettings.providers.spotify && isAuthenticated}
              youtubeReady={userSettings.providers.youtube && youtubeReady}
              currentMusicBlock={engine.currentMusicBlock}
              currentTrackIndex={engine.currentTrackIndex}
              currentEpisode={engine.currentEpisode}
              cutPoint={engine.cutPoint}
              upcomingEpisodes={engine.upcomingEpisodes}
              completedEpisodes={engine.completedEpisodes}
              lastSkippedEpisode={engine.lastSkippedEpisode}
              rundown={engine.rundown}
              rundownMode={rundownMode}
              noNewEpisodesNotice={engine.noNewEpisodesNotice}
              suspendVideoSlot={isFullscreenMiniOpen}
              onSetYouTubeVideoSlot={engine.setYouTubeVideoSlot}
              onTogglePlayPause={() => void engine.togglePlayPause()}
              onSwitchToMusic={() => void engine.switchToMusicNow()}
              onSwitchToPodcast={() => void engine.switchToPodcastNow()}
              onSkipPodcast={() => void engine.skipCurrentPodcast()}
              onUndoSkipEpisode={() => void engine.undoLastEpisodeSkip()}
              onDismissLastSkipped={engine.clearLastSkippedEpisode}
              onRestoreEpisode={(id, playNow) => void engine.restoreEpisodeToQueue(id, playNow)}
              onClearCompletedEpisodes={engine.clearCompletedEpisodes}
              onToggleShufflePodcasts={handleToggleShufflePodcasts}
              onRefreshEpisodes={() => void engine.refreshEpisodes()}
              onPlayEpisode={(ep, startMs) => void engine.playSpecificEpisode(ep, startMs)}
              onPlayTrack={(track, blockReason) => void engine.playSpecificTrack(track, blockReason)}
              onMarkEpisodeDone={(id) => void engine.markEpisodeCompletedAndNext(id)}
              onChangeRundownMode={changeRundownMode}
              onCreateStation={() => {
                setEditingStation(null);
                setIsEditorOpen(true);
              }}
              onEditStation={(station) => {
                setEditingStation(station);
                setIsEditorOpen(true);
              }}
              onOpenSettings={() => setIsSettingsOpen(true)}
            />
          </div>
        </main>
      </div>

      {/* Barra fija inferior estilo Spotify */}
      <NowPlayingBar
        mode={engine.mode}
        activeProvider={engine.activeProvider}
        playback={engine.playback}
        displayProgressMs={engine.displayProgressMs}
        currentEpisode={engine.currentEpisode}
        cutPoint={engine.cutPoint}
        devices={engine.devices}
        selectedDeviceId={engine.selectedDeviceId}
        user={user}
        spotifyConnected={userSettings.providers.spotify && isAuthenticated}
        youtubeProfile={youtubeProfile}
        isPipOpen={isPipOpen || isFullscreenMiniOpen}
        isPipSupported={true}
        webPlayerReady={engine.webPlayerReady}
        needsStreamingReauth={engine.needsStreamingReauth}
        onTogglePlayPause={() => void engine.togglePlayPause()}
        onSkip={() => void engine.skipCurrentTrack()}
        canSkipPodcast={canSkipPodcast}
        onSkipPodcast={() => void engine.skipCurrentPodcast()}
        onSwitchToMusic={() => void engine.switchToMusicNow()}
        onSwitchToPodcast={() => void engine.switchToPodcastNow()}
        onSelectDevice={(id) => void engine.selectDevice(id)}
        onRefreshDevices={() => void engine.refreshDevices()}
        onReconnectChrome={engine.reconnectForChromePlayback}
        onTogglePip={() => void handleTogglePip()}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onLogout={handleLogout}
        onSeek={(pos) => void engine.seekTo(pos)}
      />

      {/* Modal crear/editar estación */}
      <StationEditorModal
        isOpen={isEditorOpen}
        editingStation={editingStation}
        userSettings={userSettings}
        spotifyAuthenticated={isAuthenticated}
        youtubeReady={youtubeReady}
        youtubeOAuthConnected={youtubeOAuthConnected}
        onClose={() => setIsEditorOpen(false)}
        onSave={handleSaveStation}
      />

      {/* Modal Configuración de Usuario (Spotify / YouTube) */}
      <UserSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={userSettings}
        onChangeSettings={handleUpdateUserSettings}
        spotifyUser={user}
        spotifyAuthenticated={isAuthenticated}
        onSpotifyLogout={handleLogout}
        youtubeProfile={youtubeProfile}
        youtubeOAuthConnected={youtubeOAuthConnected}
        youtubeApiKeySet={youtubeApiKeySet}
        onYouTubeChanged={refreshYouTubeAuthState}
      />

      {/* Portal del Mini Reproductor Flotante Winamp (Document PiP) o Pantalla Completa móvil */}
      <FloatingMiniPlayer
        isPipOpen={isPipOpen}
        isFullscreenOpen={isFullscreenMiniOpen}
        onCloseFullscreen={() => setIsFullscreenMiniOpen(false)}
        getPipWindow={getPipWindow}
        station={selectedStation}
        stations={stations}
        mode={engine.mode}
        activeProvider={engine.activeProvider}
        lastActiveMode={engine.lastActiveMode}
        playback={engine.playback}
        displayProgressMs={engine.displayProgressMs}
        currentEpisode={engine.currentEpisode}
        cutPoint={engine.cutPoint}
        currentTrackIndex={engine.currentTrackIndex}
        rundown={engine.rundown}
        devices={engine.devices}
        selectedDeviceId={engine.selectedDeviceId}
        user={user}
        onPrevious={() => void engine.previousTrack()}
        onPlay={() => void engine.playPlayback()}
        onPause={() => void engine.pausePlaybackOnly()}
        onStop={() => void engine.stopPlayback()}
        onNext={() => void engine.skipCurrentTrack()}
        onSeekTo={(pos) => void engine.seekTo(pos)}
        onSetVolume={(vol) => void engine.setVolume(vol)}
        onToggleShuffle={() => void engine.toggleShuffle()}
        onToggleRepeat={() => void engine.toggleRepeat()}
        onSelectDevice={(id) => void engine.selectDevice(id)}
        onRefreshDevices={() => void engine.refreshDevices()}
        onSelectStation={handleSelectStation}
        onCreateStation={() => {
          setEditingStation(null);
          setIsEditorOpen(true);
        }}
        onEditStation={(st) => {
          setEditingStation(st);
          setIsEditorOpen(true);
        }}
        onDeleteStation={handleDeleteStation}
        onExportStations={handleExportStations}
        onImportStations={(file) => void handleImportStations(file)}
        onPlayEpisode={(ep, startMs) => void engine.playSpecificEpisode(ep, startMs)}
        onPlayTrack={(track, blockReason) => void engine.playSpecificTrack(track, blockReason)}
        onMarkEpisodeDone={(id) => void engine.markEpisodeCompletedAndNext(id)}
        onSwitchToMusic={() => void engine.switchToMusicNow()}
        onSwitchToPodcast={() => void engine.switchToPodcastNow()}
        onSkipPodcast={() => void engine.skipCurrentPodcast()}
        onRefreshEpisodes={() => void engine.refreshEpisodes()}
        onSetYouTubeVideoSlot={engine.setYouTubeVideoSlot}
        onLogout={handleLogout}
      />
    </div>
  );
}

export default App;
