import React, { useEffect, useRef, useState } from 'react';
import { formatMs } from '../../engine/chapterParser';
import { createBackgroundInterval } from '../../engine/workerTimer';
import type { SpotifyDevice, SpotifyPlaybackState, SpotifyUser } from '../../spotify/types';
import type { ActiveEpisodeState, CutPoint, RadioMode, RadioStation } from '../../types/radio';
import { WinampDigits } from './WinampDigits';
import { WinampVisualizer, type VisualizerMode } from './WinampVisualizer';

interface WinampMainWindowProps {
  station: RadioStation | null;
  mode: RadioMode;
  playback: SpotifyPlaybackState | null;
  currentEpisode: ActiveEpisodeState | null;
  cutPoint: CutPoint | null;
  currentTrackIndex: number;
  devices: SpotifyDevice[];
  selectedDeviceId: string | null;
  user: SpotifyUser | null;
  showEq: boolean;
  showPl: boolean;
  showVideo?: boolean;
  showStations: boolean;
  isPipSupported: boolean;
  isPipOpen: boolean;
  isInsidePip?: boolean;
  scale: number;
  onToggleEq: () => void;
  onTogglePl: () => void;
  onToggleVideo?: () => void;
  onToggleStations: () => void;
  onTogglePip: () => void;
  onCycleScale: () => void;
  onEditStation: () => void;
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
  onSwitchToFullMode?: () => void;
  onLogout: () => void;
}

export const WinampMainWindow: React.FC<WinampMainWindowProps> = ({
  station,
  mode,
  playback,
  currentEpisode,
  cutPoint,
  currentTrackIndex,
  devices,
  selectedDeviceId,
  user,
  showEq,
  showPl,
  showVideo = false,
  showStations,
  isPipSupported,
  isPipOpen,
  isInsidePip = false,
  scale,
  onToggleEq,
  onTogglePl,
  onToggleVideo,
  onToggleStations,
  onTogglePip,
  onCycleScale,
  onEditStation,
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
  onSwitchToFullMode,
  onLogout,
}) => {
  const [shaded, setShaded] = useState(false);
  const [showRemaining, setShowRemaining] = useState(false);
  const [visMode, setVisMode] = useState<VisualizerMode>('spectrum');
  const [showCutInfo, setShowCutInfo] = useState(false);
  const [showBoltMenu, setShowBoltMenu] = useState(false);

  // Smooth interpolated timer between 2s Spotify polls
  const isPlaying =
    mode === 'PLAYING_MUSIC' ||
    mode === 'PLAYING_PODCAST' ||
    Boolean(playback?.is_playing);
  const item = playback?.item ?? null;
  const isEpisodeItem = item?.type === 'episode';
  const isPodcast = mode === 'PLAYING_PODCAST' || isEpisodeItem;

  const durationMs = item?.duration_ms ?? currentEpisode?.durationMs ?? 0;
  const rawProgressMs = playback?.progress_ms ?? currentEpisode?.positionMs ?? 0;

  const [displayMs, setDisplayMs] = useState(rawProgressMs);
  const lastSyncRef = useRef<{ ms: number; at: number }>({ ms: rawProgressMs, at: Date.now() });

  useEffect(() => {
    lastSyncRef.current = { ms: rawProgressMs, at: Date.now() };
    setDisplayMs(rawProgressMs);
  }, [rawProgressMs, item?.uri]);

  useEffect(() => {
    if (!isPlaying) return;
    return createBackgroundInterval(() => {
      const elapsed = Date.now() - lastSyncRef.current.at;
      const next = Math.min(
        durationMs > 0 ? durationMs : Number.MAX_SAFE_INTEGER,
        lastSyncRef.current.ms + elapsed
      );
      setDisplayMs(next);
    }, 250);
  }, [isPlaying, durationMs]);

  // Volume state & debounced API call
  const serverVolume = playback?.device?.volume_percent ?? 80;
  const [localVolume, setLocalVolume] = useState(serverVolume);
  const isDraggingVolRef = useRef(false);
  const volTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDraggingVolRef.current) {
      setLocalVolume(serverVolume);
    }
  }, [serverVolume]);

  // Balance visual state (0..100, 50 = center)
  const [balance, setBalance] = useState(50);

  // Seek dragging state
  const [seekPreviewPct, setSeekPreviewPct] = useState<number | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const volBarRef = useRef<HTMLDivElement | null>(null);
  const balBarRef = useRef<HTMLDivElement | null>(null);

  const cycleVisMode = () => {
    setVisMode((prev) =>
      prev === 'spectrum' ? 'oscilloscope' : prev === 'oscilloscope' ? 'off' : 'spectrum'
    );
  };

  // Track title for green marquee
  const trackNumber = currentTrackIndex + 1;
  const trackTitle =
    item?.name ??
    (mode === 'PLAYING_PODCAST' || currentEpisode
      ? currentEpisode?.title ?? 'Podcast'
      : station
        ? `${station.name} (${station.frequency})`
        : 'SpotifyFM Radio');
  const trackArtist = item
    ? isEpisodeItem
      ? item.show?.name ?? currentEpisode?.showName ?? 'Podcast'
      : (item.artists ?? []).map((a) => a.name).join(', ')
    : currentEpisode?.showName ?? 'Winamp 2.91';

  const cutNotice =
    mode === 'PLAYING_PODCAST' && cutPoint
      ? `CUT IN ${formatMs(Math.max(0, cutPoint.cutAtMs - displayMs))} (${
          cutPoint.reason === 'chapter'
            ? 'CHAPTER'
            : cutPoint.reason === 'episode_end'
              ? 'END'
              : 'TIMER'
        })`
      : null;

  const marqueeText = showCutInfo && cutNotice
    ? `${cutNotice} *** ${station?.name ?? 'SpotifyFM'} ***`
    : `${trackNumber}. ${trackArtist} - ${trackTitle} (${formatMs(durationMs)})` +
      (station ? `  ***  ${station.name} ${station.frequency}` : '') +
      (cutNotice ? `  ***  ${cutNotice}` : '');

  const shuffleOn = playback?.shuffle_state ?? station?.shufflePlaylist ?? false;
  const repeatState = playback?.repeat_state ?? 'off';
  const repeatOn = repeatState !== 'off';

  // Pointer drag helpers using getBoundingClientRect() and ownerWin (works cleanly with CSS zoom & Document PiP)
  const startSeekDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (durationMs <= 0 || !seekBarRef.current) return;
    const ownerWin = e.currentTarget.ownerDocument.defaultView ?? window;
    const rect = seekBarRef.current.getBoundingClientRect();
    const calcPct = (clientX: number) =>
      Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));

    setSeekPreviewPct(calcPct(e.clientX));

    const onMove = (ev: PointerEvent) => {
      setSeekPreviewPct(calcPct(ev.clientX));
    };
    const onUp = (ev: PointerEvent) => {
      ownerWin.removeEventListener('pointermove', onMove);
      ownerWin.removeEventListener('pointerup', onUp);
      const finalPct = calcPct(ev.clientX);
      setSeekPreviewPct(null);
      onSeekTo((finalPct / 100) * durationMs);
    };
    ownerWin.addEventListener('pointermove', onMove);
    ownerWin.addEventListener('pointerup', onUp);
  };

  const commitVolume = (vol: number) => {
    if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
    volTimerRef.current = window.setTimeout(() => {
      onSetVolume(vol);
    }, 120);
  };

  const startVolDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!volBarRef.current) return;
    const ownerWin = e.currentTarget.ownerDocument.defaultView ?? window;
    isDraggingVolRef.current = true;
    const rect = volBarRef.current.getBoundingClientRect();
    const calcVol = (clientX: number) =>
      Math.round(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)));

    const initial = calcVol(e.clientX);
    setLocalVolume(initial);
    commitVolume(initial);

    const onMove = (ev: PointerEvent) => {
      const v = calcVol(ev.clientX);
      setLocalVolume(v);
      commitVolume(v);
    };
    const onUp = (ev: PointerEvent) => {
      isDraggingVolRef.current = false;
      ownerWin.removeEventListener('pointermove', onMove);
      ownerWin.removeEventListener('pointerup', onUp);
      if (volTimerRef.current) {
        window.clearTimeout(volTimerRef.current);
        volTimerRef.current = null;
      }
      const finalVol = calcVol(ev.clientX);
      setLocalVolume(finalVol);
      onSetVolume(finalVol);
    };
    ownerWin.addEventListener('pointermove', onMove);
    ownerWin.addEventListener('pointerup', onUp);
  };

  const startBalDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!balBarRef.current) return;
    const ownerWin = e.currentTarget.ownerDocument.defaultView ?? window;
    const rect = balBarRef.current.getBoundingClientRect();
    const calcBal = (clientX: number) =>
      Math.round(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)));

    setBalance(calcBal(e.clientX));
    const onMove = (ev: PointerEvent) => setBalance(calcBal(ev.clientX));
    const onUp = () => {
      ownerWin.removeEventListener('pointermove', onMove);
      ownerWin.removeEventListener('pointerup', onUp);
    };
    ownerWin.addEventListener('pointermove', onMove);
    ownerWin.addEventListener('pointerup', onUp);
  };

  const progressPct =
    seekPreviewPct !== null
      ? seekPreviewPct
      : durationMs > 0
        ? Math.min(100, (displayMs / durationMs) * 100)
        : 0;

  // Seek thumb is 29px wide inside 248px groove -> max left = 219px
  const seekThumbLeft = Math.round((progressPct / 100) * (248 - 29));
  // Volume thumb is 14px wide inside 58px groove -> max left = 44px
  const volThumbLeft = Math.round((localVolume / 100) * (58 - 14));
  // Balance thumb is 14px wide inside 28px groove -> max left = 14px
  const balThumbLeft = Math.round((balance / 100) * (28 - 14));

  const cutMarkerLeft =
    mode === 'PLAYING_PODCAST' && cutPoint && durationMs > 0
      ? Math.round(Math.min(1, cutPoint.cutAtMs / durationMs) * 246)
      : null;

  // Volume groove color shifts green -> yellow -> orange -> red
  const volColor =
    localVolume < 45
      ? '#16b816'
      : localVolume < 72
        ? '#b8d816'
        : localVolume < 88
          ? '#f08810'
          : '#e82010';

  const kbps = mode === 'PLAYING_PODCAST' ? '128' : '320';
  const khz = mode === 'PLAYING_PODCAST' ? '44' : '48';

  return (
    <div className={`winamp-window winamp-main-window ${shaded ? 'shaded' : ''}`}>
      {/* Titlebar (14px) */}
      <div className="winamp-titlebar">
        {/* Mini lightning menu */}
        <button
          type="button"
          onClick={() => {
            setShowBoltMenu((v) => !v);
            onRefreshDevices();
          }}
          title="Menú Winamp / Dispositivos"
          className="winamp-titlebar-btn"
        >
          <span style={{ color: '#f5d042', fontSize: 7, fontWeight: 900 }}>⚡</span>
        </button>

        <div className="winamp-titlebar-bars" />
        <span className="winamp-titlebar-text">WINAMP</span>
        <div className="winamp-titlebar-bars" />

        {/* Minimize -> Toggle Stations */}
        <button
          type="button"
          onClick={onToggleStations}
          title={showStations ? 'Ocultar estaciones' : 'Mostrar estaciones'}
          className="winamp-titlebar-btn"
        >
          _
        </button>

        {/* Shade */}
        <button
          type="button"
          onClick={() => setShaded((s) => !s)}
          title={shaded ? 'Expandir Winamp' : 'Modo barra compacta'}
          className="winamp-titlebar-btn"
        >
          ■
        </button>

        {/* Close / PiP */}
        <button
          type="button"
          onClick={isPipSupported && !isInsidePip ? onTogglePip : onStop}
          title={
            isPipSupported && !isInsidePip
              ? isPipOpen
                ? 'Cerrar mini ventana flotante'
                : 'Abrir en ventana flotante (PiP)'
              : 'Detener reproducción'
          }
          className="winamp-titlebar-btn"
        >
          ×
        </button>
      </div>

      {!shaded && (
        <div className="relative" style={{ width: 273, height: 100 }}>
          {/* Left LCD Box (Clutterbar + Digits + Spectrum) */}
          <div
            className="winamp-lcd absolute flex"
            style={{ left: 10, top: 8, width: 98, height: 43, padding: '2px 3px' }}
          >
            {/* O A I D V Clutterbar */}
            <div className="flex flex-col justify-between items-center mr-[4px]" style={{ width: 7 }}>
              <button
                type="button"
                onClick={onEditStation}
                title="O: Editar estación"
                className="text-[6px] leading-none font-bold text-[#788878] hover:text-[#00ff00] cursor-pointer p-0 bg-transparent border-0"
              >
                O
              </button>
              <button
                type="button"
                onClick={isPipSupported ? onTogglePip : undefined}
                title="A: Ventana flotante (Always on Top)"
                className={`text-[6px] leading-none font-bold cursor-pointer p-0 bg-transparent border-0 ${
                  isPipOpen ? 'text-[#00ff00]' : 'text-[#788878] hover:text-[#00ff00]'
                }`}
              >
                A
              </button>
              <button
                type="button"
                onClick={() => setShowCutInfo((v) => !v)}
                title="I: Ver info de corte / estación"
                className={`text-[6px] leading-none font-bold cursor-pointer p-0 bg-transparent border-0 ${
                  showCutInfo ? 'text-[#00ff00]' : 'text-[#788878] hover:text-[#00ff00]'
                }`}
              >
                I
              </button>
              <button
                type="button"
                onClick={onCycleScale}
                title={`D: Escala actual ${scale}x (click para cambiar)`}
                className="text-[6px] leading-none font-bold text-[#788878] hover:text-[#00ff00] cursor-pointer p-0 bg-transparent border-0"
              >
                D
              </button>
              <button
                type="button"
                onClick={cycleVisMode}
                title="V: Cambiar visualizador"
                className="text-[6px] leading-none font-bold text-[#788878] hover:text-[#00ff00] cursor-pointer p-0 bg-transparent border-0"
              >
                V
              </button>
            </div>

            {/* Digits + Visualizer */}
            <div className="flex flex-col justify-between flex-1">
              <div className="flex justify-end pr-[1px]">
                <WinampDigits
                  mode={mode}
                  elapsedMs={displayMs}
                  durationMs={durationMs}
                  showRemaining={showRemaining}
                  onToggleRemaining={() => setShowRemaining((v) => !v)}
                />
              </div>
              <WinampVisualizer
                isPlaying={isPlaying}
                isPodcast={isPodcast}
                visMode={visMode}
                onCycleVisMode={cycleVisMode}
              />
            </div>
          </div>

          {/* Right Track Info Marquee LCD */}
          <div
            className="winamp-lcd absolute overflow-hidden flex items-center"
            style={{ left: 112, top: 8, width: 152, height: 15, padding: '0 4px' }}
          >
            <div className={`winamp-marquee-track ${isPlaying ? 'animate' : ''}`}>
              <span className="text-[9px] font-mono text-[#00ff00] tracking-tight pr-6">
                {marqueeText}
              </span>
              {isPlaying && (
                <span className="text-[9px] font-mono text-[#00ff00] tracking-tight pr-6">
                  {marqueeText}
                </span>
              )}
            </div>
          </div>

          {/* kbps / kHz / mono / stereo row */}
          <div
            className="absolute flex items-center justify-between"
            style={{ left: 112, top: 27, width: 152, height: 14 }}
          >
            <div className="flex items-center gap-[3px]">
              <div
                className="winamp-lcd flex items-center justify-center font-mono text-[8px] text-[#00ff00]"
                style={{ width: 20, height: 12 }}
              >
                {isPlaying || mode === 'PAUSED' ? kbps : '---'}
              </div>
              <span className="text-[7px] text-[#c7ccd4] font-bold">kbps</span>
              <div
                className="winamp-lcd flex items-center justify-center font-mono text-[8px] text-[#00ff00]"
                style={{ width: 16, height: 12 }}
              >
                {isPlaying || mode === 'PAUSED' ? khz : '--'}
              </div>
              <span className="text-[7px] text-[#c7ccd4] font-bold">kHz</span>
            </div>

            <div className="flex items-center gap-[4px] text-[7px] font-bold tracking-tight">
              <span style={{ color: '#454f45' }}>mono</span>
              <span style={{ color: isPlaying ? '#00ff00' : '#2f452f' }}>stereo</span>
            </div>
          </div>

          {/* Volume + Balance + EQ/PL row */}
          <div
            className="absolute flex items-center justify-between"
            style={{ left: 112, top: 44, width: 152, height: 14 }}
          >
            {/* Volume slider (58px) */}
            <div
              ref={volBarRef}
              onPointerDown={startVolDrag}
              title={`Volumen: ${localVolume}%`}
              className="winamp-vol-groove"
              style={{
                width: 58,
                background: `linear-gradient(90deg, ${volColor} ${localVolume}%, #11111c ${localVolume}%)`,
              }}
            >
              <div className="winamp-slider-thumb" style={{ left: volThumbLeft }}>
                <span />
                <span />
                <span />
              </div>
            </div>

            {/* Balance slider (28px) */}
            <div
              ref={balBarRef}
              onPointerDown={startBalDrag}
              title="Balance L/R"
              className="winamp-vol-groove"
              style={{
                width: 28,
                background: 'linear-gradient(90deg, #161626 0%, #16b816 50%, #161626 100%)',
              }}
            >
              <div className="winamp-slider-thumb" style={{ left: balThumbLeft }}>
                <span />
                <span />
                <span />
              </div>
            </div>

            {/* EQ, PL & VID buttons */}
            <div className="flex items-center gap-[1px]">
              <button
                type="button"
                onClick={onToggleEq}
                title="Mostrar/ocultar Ecualizador"
                className={`winamp-btn ${showEq ? 'is-pressed' : ''}`}
                style={{ width: 19, height: 12, fontSize: 6.5, fontWeight: 700, gap: 1 }}
              >
                <span className={`winamp-led ${showEq ? 'on' : ''}`} />
                EQ
              </button>
              <button
                type="button"
                onClick={onTogglePl}
                title="Mostrar/ocultar Playlist"
                className={`winamp-btn ${showPl ? 'is-pressed' : ''}`}
                style={{ width: 19, height: 12, fontSize: 6.5, fontWeight: 700, gap: 1 }}
              >
                <span className={`winamp-led ${showPl ? 'on' : ''}`} />
                PL
              </button>
              {onToggleVideo && (
                <button
                  type="button"
                  onClick={onToggleVideo}
                  title="Mostrar/ocultar ventana de Video"
                  className={`winamp-btn ${showVideo ? 'is-pressed' : ''}`}
                  style={{ width: 22, height: 12, fontSize: 6, fontWeight: 700, gap: 1 }}
                >
                  <span className={`winamp-led ${showVideo ? 'on' : ''}`} />
                  VID
                </button>
              )}
            </div>
          </div>

          {/* Seek Bar (248px wide) */}
          <div
            ref={seekBarRef}
            onPointerDown={startSeekDrag}
            title={
              durationMs > 0
                ? `Posición: ${formatMs(displayMs)} / ${formatMs(durationMs)}`
                : 'Barra de progreso'
            }
            className="winamp-seek-groove absolute"
            style={{ left: 13, top: 61 }}
          >
            {cutMarkerLeft !== null && (
              <div
                title={`Corte a las ${formatMs(cutPoint!.cutAtMs)}`}
                style={{
                  position: 'absolute',
                  left: cutMarkerLeft,
                  top: 0,
                  width: 2,
                  height: 8,
                  backgroundColor: '#ff9900',
                  zIndex: 1,
                }}
              />
            )}
            <div className="winamp-seek-thumb" style={{ left: seekThumbLeft, zIndex: 2 }} />
          </div>

          {/* Transport Buttons Row */}
          <div
            className="absolute flex items-center"
            style={{ left: 13, top: 76, width: 251, height: 18 }}
          >
            {/* Previous |< */}
            <button
              type="button"
              onClick={onPrevious}
              title="Anterior"
              className="winamp-btn"
              style={{ width: 23, height: 18 }}
            >
              <svg width="9" height="8" viewBox="0 0 9 8" shapeRendering="crispEdges">
                <rect x="0" y="1" width="1.5" height="6" fill="#232830" />
                <polygon points="8,1 2,4 8,7" fill="#232830" />
              </svg>
            </button>

            {/* Play > */}
            <button
              type="button"
              onClick={onPlay}
              title="Reproducir"
              className={`winamp-btn ${isPlaying ? 'is-pressed' : ''}`}
              style={{ width: 23, height: 18 }}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges">
                <polygon points="1,1 7,4 1,7" fill={isPlaying ? '#006600' : '#232830'} />
              </svg>
            </button>

            {/* Pause || */}
            <button
              type="button"
              onClick={onPause}
              title="Pausar"
              className={`winamp-btn ${mode === 'PAUSED' ? 'is-pressed' : ''}`}
              style={{ width: 23, height: 18 }}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges">
                <rect x="1.5" y="1" width="2" height="6" fill="#232830" />
                <rect x="4.5" y="1" width="2" height="6" fill="#232830" />
              </svg>
            </button>

            {/* Stop [] */}
            <button
              type="button"
              onClick={onStop}
              title="Detener"
              className="winamp-btn"
              style={{ width: 23, height: 18 }}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges">
                <rect x="1.5" y="1.5" width="5" height="5" fill="#232830" />
              </svg>
            </button>

            {/* Next >| */}
            <button
              type="button"
              onClick={onNext}
              title="Siguiente"
              className="winamp-btn"
              style={{ width: 22, height: 18 }}
            >
              <svg width="9" height="8" viewBox="0 0 9 8" shapeRendering="crispEdges">
                <polygon points="1,1 7,4 1,7" fill="#232830" />
                <rect x="7.5" y="1" width="1.5" height="6" fill="#232830" />
              </svg>
            </button>

            {/* Eject ^ -> Toggle Stations */}
            <button
              type="button"
              onClick={onToggleStations}
              title="Abrir / cerrar Estaciones FM"
              className={`winamp-btn ml-[5px] ${showStations ? 'is-pressed' : ''}`}
              style={{ width: 22, height: 16 }}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges">
                <polygon points="4,1 7.5,4.5 0.5,4.5" fill="#232830" />
                <rect x="0.5" y="5.5" width="7" height="1.5" fill="#232830" />
              </svg>
            </button>

            {/* SHUFFLE */}
            <button
              type="button"
              onClick={onToggleShuffle}
              title={`Shuffle: ${shuffleOn ? 'ON' : 'OFF'}`}
              className={`winamp-btn ml-[6px] ${shuffleOn ? 'is-pressed' : ''}`}
              style={{ width: 46, height: 15, fontSize: 6.5, fontWeight: 700, gap: 2 }}
            >
              <span className={`winamp-led ${shuffleOn ? 'on' : ''}`} />
              SHUFFLE
            </button>

            {/* REPEAT */}
            <button
              type="button"
              onClick={onToggleRepeat}
              title={`Repeat: ${repeatState.toUpperCase()}`}
              className={`winamp-btn ml-[2px] ${repeatOn ? 'is-pressed' : ''}`}
              style={{ width: 27, height: 15, fontSize: 6.5, fontWeight: 700, gap: 2 }}
            >
              <span className={`winamp-led ${repeatOn ? 'on' : ''}`} />
              <span style={{ fontSize: 8 }}>↻</span>
            </button>

            {/* Classic Winamp Lightning Bolt */}
            <button
              type="button"
              onClick={() => {
                setShowBoltMenu((v) => !v);
                onRefreshDevices();
              }}
              title="Dispositivos Spotify Connect y cuenta"
              className="ml-auto cursor-pointer bg-transparent border-0 p-0 flex items-center justify-center"
              style={{ width: 14, height: 16 }}
            >
              <svg width="11" height="14" viewBox="0 0 11 14" shapeRendering="crispEdges">
                <polygon points="6,0 1,8 5,8 4,14 10,6 6,6" fill="#f5c638" stroke="#664400" strokeWidth="0.7" />
              </svg>
            </button>
          </div>

          {/* Bolt Quick Menu (Spotify Connect Devices & Account) */}
          {showBoltMenu && (
            <div
              className="winamp-popup absolute z-50"
              style={{ right: 4, bottom: 22, width: 170, padding: 3 }}
            >
              <div className="flex items-center justify-between px-1 pb-1 mb-1 border-b border-[#4c4c6e]">
                <span className="text-[8px] font-bold text-[#e7d6a5]">SPOTIFY CONNECT</span>
                <button
                  type="button"
                  onClick={() => setShowBoltMenu(false)}
                  className="text-[8px] text-[#c7ccd4] hover:text-white cursor-pointer bg-transparent border-0"
                >
                  ×
                </button>
              </div>
              <div className="max-h-28 overflow-y-auto winamp-scrollbar space-y-[1px]">
                {devices.length === 0 ? (
                  <div className="text-[8px] text-[#88aa88] px-1 py-1 bg-black">
                    Sin dispositivos activos
                  </div>
                ) : (
                  devices.map((dev) => {
                    const active = dev.id === selectedDeviceId || dev.is_active;
                    return (
                      <button
                        key={dev.id ?? dev.name}
                        type="button"
                        disabled={!dev.id}
                        onClick={() => {
                          if (dev.id) {
                            onSelectDevice(dev.id);
                            setShowBoltMenu(false);
                          }
                        }}
                        className="winamp-popup-item"
                        style={active ? { color: '#ffffff', fontWeight: 700 } : undefined}
                      >
                        <span className="truncate">{dev.name}</span>
                        <span>{active ? '●' : ''}</span>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="mt-1 pt-1 border-t border-[#4c4c6e] space-y-[2px]">
                {onSwitchToFullMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowBoltMenu(false);
                      onSwitchToFullMode();
                    }}
                    className="winamp-popup-item"
                  >
                    <span>⤢ Modo Completo (Organizar)</span>
                  </button>
                )}
                <div className="flex items-center justify-between pt-[1px]">
                  <span className="text-[8px] text-[#a0a8b8] truncate max-w-[95px]">
                    {user?.display_name ?? user?.id ?? 'Spotify'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowBoltMenu(false);
                      onLogout();
                    }}
                    className="winamp-btn px-1.5"
                    style={{ height: 12, fontSize: 7, fontWeight: 700 }}
                  >
                    SALIR
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
