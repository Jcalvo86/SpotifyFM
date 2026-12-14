import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { SpotifyDevice, SpotifyPlaybackState, SpotifyUser } from '../spotify/types';
import type {
  ActiveEpisodeState,
  CutPoint,
  EpisodeCandidate,
  RadioMode,
  RadioStation,
  RundownItem,
} from '../types/radio';
import { ErrorBoundary } from './ErrorBoundary';
import { WinampEqualizerWindow } from './winamp/WinampEqualizerWindow';
import { WinampMainWindow } from './winamp/WinampMainWindow';
import { WinampPlaylistWindow } from './winamp/WinampPlaylistWindow';

interface FloatingMiniPlayerProps {
  isPipOpen: boolean;
  getPipWindow: () => Window | null;
  station: RadioStation | null;
  stations: RadioStation[];
  mode: RadioMode;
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
  onMarkEpisodeDone: (episodeId: string) => void;
  onSwitchToMusic: () => void;
  onSwitchToPodcast: () => void;
  onRefreshEpisodes: () => void;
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
  extends Omit<FloatingMiniPlayerProps, 'isPipOpen' | 'getPipWindow'> {
  onClosePip: () => void;
}

const FloatingMiniPlayerContent: React.FC<FloatingMiniPlayerContentProps> = ({
  station,
  stations,
  mode,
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
  onMarkEpisodeDone,
  onSwitchToMusic,
  onSwitchToPodcast,
  onRefreshEpisodes,
  onLogout,
}) => {
  const [showPl, setShowPl] = useState(true);
  const [showEq, setShowEq] = useState(false);

  const currentDurationMs = playback?.item?.duration_ms ?? currentEpisode?.durationMs ?? 0;
  const currentProgressMs =
    displayProgressMs > 0
      ? displayProgressMs
      : playback?.progress_ms ?? currentEpisode?.positionMs ?? 0;

  return (
    <div className="winamp-root min-h-screen bg-[#0c0f16] flex items-start justify-center p-1 overflow-y-auto overflow-x-hidden">
      <div className="flex flex-col items-start" style={{ zoom: 1.3 }}>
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
          showStations={false}
          isPipSupported={false}
          isPipOpen={true}
          isInsidePip={true}
          scale={1.3}
          onToggleEq={() => setShowEq((v) => !v)}
          onTogglePl={() => setShowPl((v) => !v)}
          onToggleStations={() => undefined}
          onTogglePip={onClosePip}
          onCycleScale={() => undefined}
          onEditStation={() => station && onEditStation(station)}
          onPrevious={onPrevious}
          onPlay={onPlay}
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

        {showEq && <WinampEqualizerWindow onClose={() => setShowEq(false)} />}

        {showPl && (
          <WinampPlaylistWindow
            station={station}
            stations={stations}
            mode={mode}
            rundown={rundown}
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
            onMarkEpisodeDone={onMarkEpisodeDone}
            onSwitchToMusic={onSwitchToMusic}
            onSwitchToPodcast={onSwitchToPodcast}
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
  const { isPipOpen, getPipWindow, ...rest } = props;
  const rootRef = useRef<Root | null>(null);

  const handleClosePip = useCallback(() => {
    getPipWindow()?.close();
  }, [getPipWindow]);

  useLayoutEffect(() => {
    if (!isPipOpen) return;
    const pipWindow = getPipWindow();
    if (!pipWindow) return;

    const container = pipWindow.document.createElement('div');
    pipWindow.document.body.innerHTML = '';
    pipWindow.document.body.style.margin = '0';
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

  return null;
};
