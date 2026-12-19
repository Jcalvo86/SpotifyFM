import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ArrowLeft } from 'lucide-react';
import type { SpotifyDevice, SpotifyPlaybackState, SpotifyTrack, SpotifyUser } from '../spotify/types';
import type {
  ActiveEpisodeState,
  CutPoint,
  EpisodeCandidate,
  MediaProvider,
  RadioMode,
  RadioStation,
  RundownItem,
} from '../types/radio';
import { extractYouTubeVideoIdFromUri } from '../youtube/types';
import { ErrorBoundary } from './ErrorBoundary';
import { WinampEqualizerWindow } from './winamp/WinampEqualizerWindow';
import { WinampMainWindow } from './winamp/WinampMainWindow';
import { WinampPlaylistWindow } from './winamp/WinampPlaylistWindow';
import { WinampVideoWindow } from './winamp/WinampVideoWindow';

interface FloatingMiniPlayerProps {
  isPipOpen: boolean;
  isFullscreenOpen: boolean;
  onCloseFullscreen: () => void;
  getPipWindow: () => Window | null;
  station: RadioStation | null;
  stations: RadioStation[];
  mode: RadioMode;
  activeProvider: MediaProvider | null;
  lastActiveMode: 'PLAYING_MUSIC' | 'PLAYING_PODCAST';
  playback: SpotifyPlaybackState | null;
  displayProgressMs: number;
  currentEpisode: ActiveEpisodeState | null;
  cutPoint: CutPoint | null;
  currentTrackIndex: number;
  rundown: RundownItem[];
  devices: SpotifyDevice[];
  selectedDeviceId: string | null;
  user: SpotifyUser | null;
  onPrevious: () => void;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onNext: () => void;
  onSeekTo: (positionMs: number) => void;
  onSetVolume: (volumePercent: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices: () => void;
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
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  onSkipPodcast: () => void;
  onRefreshEpisodes: () => void;
  onSetYouTubeVideoSlot: (el: HTMLElement | null) => void;
  onLogout: () => void;
}

export function copyStylesToPipWindow(targetWindow: Window): void {
  const { document: targetDoc } = targetWindow;
  targetDoc.head.innerHTML = '';

  for (const styleSheet of Array.from(document.styleSheets)) {
    try {
      if (styleSheet.cssRules) {
        const style = targetDoc.createElement('style');
        style.textContent = Array.from(styleSheet.cssRules)
          .map((rule) => rule.cssText)
          .join('\n');
        targetDoc.head.appendChild(style);
      }
    } catch {
      if (styleSheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = styleSheet.href;
        targetDoc.head.appendChild(link);
      }
    }
  }
}

interface FloatingMiniPlayerContentProps
  extends Omit<FloatingMiniPlayerProps, 'isPipOpen' | 'isFullscreenOpen' | 'onCloseFullscreen' | 'getPipWindow'> {
  onClosePip: () => void;
  isFullscreenMobile?: boolean;
}

const FloatingMiniPlayerContent: React.FC<FloatingMiniPlayerContentProps> = ({
  station,
  stations,
  mode,
  activeProvider,
  lastActiveMode,
  playback,
  displayProgressMs,
  currentEpisode,
  cutPoint,
  currentTrackIndex,
  rundown,
  devices,
  selectedDeviceId,
  user,
  onClosePip,
  onPrevious,
  onPlay,
  onPause,
  onStop,
  onNext,
  onSeekTo,
  onSetVolume,
  onToggleShuffle,
  onToggleRepeat,
  onSelectDevice,
  onRefreshDevices,
  onSelectStation,
  onCreateStation,
  onEditStation,
  onDeleteStation,
  onExportStations,
  onImportStations,
  onPlayEpisode,
  onPlayTrack,
  onMarkEpisodeDone,
  onSwitchToMusic,
  onSwitchToPodcast,
  onSkipPodcast,
  onRefreshEpisodes,
  onSetYouTubeVideoSlot,
  onLogout,
  isFullscreenMobile = false,
}) => {
  const isYouTubePodcastActive = Boolean(
    currentEpisode &&
      activeProvider === 'youtube' &&
      (mode === 'PLAYING_PODCAST' || (mode === 'PAUSED' && lastActiveMode === 'PLAYING_PODCAST'))
  );
  const youtubeVideoId =
    isYouTubePodcastActive && currentEpisode
      ? extractYouTubeVideoIdFromUri(currentEpisode.uri) ?? currentEpisode.episodeId
      : null;

  const [showPl, setShowPl] = useState(true);
  const [showEq, setShowEq] = useState(false);
  const [showVideo, setShowVideo] = useState(isYouTubePodcastActive);
  const prevYtPodcastRef = useRef(isYouTubePodcastActive);
  useEffect(() => {
    if (!prevYtPodcastRef.current && isYouTubePodcastActive) {
      setShowVideo(true);
    }
    prevYtPodcastRef.current = isYouTubePodcastActive;
  }, [isYouTubePodcastActive]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileZoom, setMobileZoom] = useState(() =>
    typeof window !== 'undefined' ? Math.min(1.45, Math.max(1, (window.innerWidth - 16) / 275)) : 1.25
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [containerHeight, setContainerHeight] = useState<number>(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const RO = el.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver;
    const observer = new RO((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerHeight(entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isFullscreenMobile) return;
    const updateZoom = () => {
      setMobileZoom(Math.min(1.45, Math.max(1, (window.innerWidth - 16) / 275)));
    };
    updateZoom();
    window.addEventListener('resize', updateZoom);
    return () => window.removeEventListener('resize', updateZoom);
  }, [isFullscreenMobile]);

  const effectiveScale = isFullscreenMobile ? mobileZoom : 1.3;
  const zoomedColumnHeight =
    containerHeight > 0 ? Math.floor(containerHeight / effectiveScale) : undefined;

  const currentDurationMs = playback?.item?.duration_ms ?? currentEpisode?.durationMs ?? 0;
  const currentProgressMs =
    displayProgressMs > 0
      ? displayProgressMs
      : playback?.progress_ms ?? currentEpisode?.positionMs ?? 0;

  const selectedItem = rundown.find((r) => r.key === selectedKey) ?? null;
  const handleMainPlay = useCallback(() => {
    if (selectedItem && !selectedItem.isCurrent) {
      if (selectedItem.kind === 'podcast_segment') {
        onPlayEpisode(selectedItem.episode, selectedItem.segment.startMs);
      } else {
        onPlayTrack(selectedItem.track, selectedItem.blockReason);
      }
      return;
    }
    onPlay();
  }, [selectedItem, onPlayEpisode, onPlayTrack, onPlay]);

  return (
    <div
      ref={rootRef}
      className={`winamp-root bg-[#0c0f16] flex items-start justify-center p-1 overflow-y-auto overflow-x-hidden ${
        isFullscreenMobile ? 'flex-1 min-h-0 w-full py-3' : 'h-full'
      }`}
    >
      <div
        className="flex flex-col items-start"
        style={{ zoom: effectiveScale, height: zoomedColumnHeight }}
      >
        <WinampMainWindow
          station={station}
          mode={mode}
          playback={playback}
          currentEpisode={currentEpisode}
          cutPoint={cutPoint}
          currentTrackIndex={currentTrackIndex}
          devices={devices}
          selectedDeviceId={selectedDeviceId}
          user={user}
          showEq={showEq}
          showPl={showPl}
          showVideo={showVideo}
          showStations={false}
          isPipSupported={false}
          isPipOpen={true}
          isInsidePip={true}
          scale={effectiveScale}
          onToggleEq={() => setShowEq((v) => !v)}
          onTogglePl={() => setShowPl((v) => !v)}
          onToggleVideo={() => setShowVideo((v) => !v)}
          onToggleStations={() => undefined}
          onTogglePip={onClosePip}
          onCycleScale={() => undefined}
          onEditStation={() => station && onEditStation(station)}
          onPrevious={onPrevious}
          onPlay={handleMainPlay}
          onPause={onPause}
          onStop={onStop}
          onNext={onNext}
          onSeekTo={onSeekTo}
          onSetVolume={onSetVolume}
          onToggleShuffle={onToggleShuffle}
          onToggleRepeat={onToggleRepeat}
          onSelectDevice={onSelectDevice}
          onRefreshDevices={onRefreshDevices}
          onLogout={onLogout}
        />

        {showVideo && (
          <WinampVideoWindow
            videoId={youtubeVideoId}
            episodeTitle={currentEpisode?.title}
            isPlaying={mode === 'PLAYING_PODCAST'}
            currentProgressMs={currentProgressMs}
            useSyncedIframe={!isFullscreenMobile}
            onSetYouTubeVideoSlot={onSetYouTubeVideoSlot}
            onClose={() => setShowVideo(false)}
          />
        )}

        {showEq && <WinampEqualizerWindow onClose={() => setShowEq(false)} />}

        {showPl && (
          <WinampPlaylistWindow
            station={station}
            stations={stations}
            mode={mode}
            rundown={rundown}
            selectedKey={selectedKey}
            onSelectKey={setSelectedKey}
            currentDurationMs={currentDurationMs}
            currentProgressMs={currentProgressMs}
            isPipSupported={false}
            onClose={() => setShowPl(false)}
            onSelectStation={onSelectStation}
            onCreateStation={onCreateStation}
            onEditStation={onEditStation}
            onDeleteStation={onDeleteStation}
            onExportStations={onExportStations}
            onImportStations={onImportStations}
            onPlayEpisode={onPlayEpisode}
            onPlayTrack={onPlayTrack}
            onMarkEpisodeDone={onMarkEpisodeDone}
            isTouchMode={isFullscreenMobile}
            onSwitchToMusic={onSwitchToMusic}
            onSwitchToPodcast={onSwitchToPodcast}
            hasActiveEpisode={Boolean(currentEpisode)}
            onSkipPodcast={onSkipPodcast}
            onRefreshEpisodes={onRefreshEpisodes}
            onToggleStations={() => undefined}
            onTogglePip={onClosePip}
            onPrevious={onPrevious}
            onPlay={onPlay}
            onPause={onPause}
            onStop={onStop}
            onNext={onNext}
            onLogout={onLogout}
          />
        )}
      </div>
    </div>
  );
};

export const FloatingMiniPlayer: React.FC<FloatingMiniPlayerProps> = (props) => {
  const { isPipOpen, isFullscreenOpen, onCloseFullscreen, getPipWindow, ...rest } = props;
  const rootRef = useRef<Root | null>(null);

  const handleClosePip = useCallback(() => {
    getPipWindow()?.close();
  }, [getPipWindow]);

  useLayoutEffect(() => {
    if (!isPipOpen) return;
    const pipWindow = getPipWindow();
    if (!pipWindow) return;

    const container = pipWindow.document.createElement('div');
    pipWindow.document.documentElement.style.height = '100%';
    pipWindow.document.body.innerHTML = '';
    pipWindow.document.body.style.margin = '0';
    pipWindow.document.body.style.height = '100%';
    pipWindow.document.body.style.overflow = 'hidden';
    container.style.height = '100%';
    pipWindow.document.body.appendChild(container);

    const root = createRoot(container);
    rootRef.current = root;

    return () => {
      rootRef.current = null;
      queueMicrotask(() => {
        root.unmount();
      });
    };
  }, [isPipOpen, getPipWindow]);

  useEffect(() => {
    if (!isPipOpen || !rootRef.current) return;
    rootRef.current.render(
      <ErrorBoundary>
        <FloatingMiniPlayerContent {...rest} onClosePip={handleClosePip} />
      </ErrorBoundary>
    );
  });

  if (isFullscreenOpen && !isPipOpen) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0c0f16] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 py-2.5 bg-[#121212] border-b border-white/10">
          <button
            type="button"
            onClick={onCloseFullscreen}
            className="flex items-center gap-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 px-3 py-1.5 rounded-full transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver
          </button>
          <span className="text-xs font-semibold text-[#B3B3B3] truncate max-w-[60%]">
            {rest.station ? `${rest.station.name} · Reproductor` : 'Reproductor Winamp'}
          </span>
          <div className="w-12" />
        </div>
        <ErrorBoundary>
          <FloatingMiniPlayerContent
            {...rest}
            isFullscreenMobile={true}
            onClosePip={onCloseFullscreen}
          />
        </ErrorBoundary>
      </div>
    );
  }

  return null;
};
