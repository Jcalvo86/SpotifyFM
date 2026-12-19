import React, { useCallback, useEffect, useRef, useState } from 'react';

interface WinampVideoWindowProps {
  videoId: string | null;
  episodeTitle?: string;
  isPlaying: boolean;
  currentProgressMs: number;
  useSyncedIframe: boolean;
  onSetYouTubeVideoSlot?: (el: HTMLElement | null) => void;
  onClose: () => void;
}

export const WinampVideoWindow: React.FC<WinampVideoWindowProps> = ({
  videoId,
  episodeTitle,
  isPlaying,
  currentProgressMs,
  useSyncedIframe,
  onSetYouTubeVideoSlot,
  onClose,
}) => {
  const [shaded, setShaded] = useState(false);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const progressRef = useRef(currentProgressMs);
  isPlayingRef.current = isPlaying;
  progressRef.current = currentProgressMs;

  const initialVideoRef = useRef<{ videoId: string | null; startSec: number }>({
    videoId: null,
    startSec: 0,
  });
  if (initialVideoRef.current.videoId !== videoId) {
    initialVideoRef.current = {
      videoId,
      startSec: Math.max(0, Math.floor(currentProgressMs / 1000)),
    };
  }

  const lastSyncedRef = useRef<{ ms: number; at: number; videoId: string | null }>({
    ms: currentProgressMs,
    at: Date.now(),
    videoId,
  });

  const sendYtCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      {
        type: 'yt_cmd',
        func,
        args,
      },
      window.location.origin
    );
  }, []);

  // Fullscreen mini mode (same document): attach shared YouTube player slot
  useEffect(() => {
    if (useSyncedIframe || shaded || !videoId || !slotRef.current) {
      onSetYouTubeVideoSlot?.(null);
      return;
    }
    onSetYouTubeVideoSlot?.(slotRef.current);
    return () => {
      onSetYouTubeVideoSlot?.(null);
    };
  }, [useSyncedIframe, shaded, videoId, onSetYouTubeVideoSlot]);

  // Document PiP mode: sync play/pause on the muted video iframe
  useEffect(() => {
    if (!useSyncedIframe || !videoId || shaded) return;
    sendYtCommand('mute');
    sendYtCommand(isPlaying ? 'playVideo' : 'pauseVideo');
    lastSyncedRef.current = {
      ms: progressRef.current,
      at: Date.now(),
      videoId,
    };
  }, [useSyncedIframe, videoId, shaded, isPlaying, sendYtCommand]);

  // Document PiP mode: resync seek position when main progress drifts (> 3s)
  useEffect(() => {
    if (!useSyncedIframe || !videoId || shaded) return;
    const prev = lastSyncedRef.current;
    if (prev.videoId !== videoId) {
      lastSyncedRef.current = { ms: currentProgressMs, at: Date.now(), videoId };
      return;
    }

    const elapsed = isPlaying ? Date.now() - prev.at : 0;
    const expectedMs = prev.ms + elapsed;
    if (Math.abs(currentProgressMs - expectedMs) > 3000) {
      sendYtCommand('seekTo', [Math.max(0, Math.floor(currentProgressMs / 1000)), true]);
      lastSyncedRef.current = { ms: currentProgressMs, at: Date.now(), videoId };
    }
  }, [useSyncedIframe, videoId, shaded, isPlaying, currentProgressMs, sendYtCommand]);

  const handleIframeLoad = useCallback(() => {
    sendYtCommand('mute');
    sendYtCommand('seekTo', [Math.max(0, Math.floor(progressRef.current / 1000)), true]);
    sendYtCommand(isPlayingRef.current ? 'playVideo' : 'pauseVideo');
    lastSyncedRef.current = {
      ms: progressRef.current,
      at: Date.now(),
      videoId,
    };
  }, [sendYtCommand, videoId]);

  const iframeSrc =
    videoId && useSyncedIframe
      ? `${window.location.origin}/yt-pip-player.html?v=${encodeURIComponent(
          videoId
        )}&start=${initialVideoRef.current.startSec}&autoplay=${
          isPlayingRef.current ? 1 : 0
        }`
      : null;

  return (
    <div className={`winamp-window ${shaded ? 'shaded' : ''}`} style={{ width: 275 }}>
      <div className="winamp-titlebar">
        <div className="winamp-titlebar-bars" />
        <span className="winamp-titlebar-text">WINAMP VIDEO</span>
        <div className="winamp-titlebar-bars" />
        <button
          type="button"
          onClick={() => setShaded((s) => !s)}
          title={shaded ? 'Expandir' : 'Colapsar'}
          className="winamp-titlebar-btn"
        >
          ■
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar Video"
          className="winamp-titlebar-btn"
        >
          ×
        </button>
      </div>

      {!shaded && (
        <div style={{ width: 273, padding: 6 }}>
          <div
            style={{
              width: 261,
              height: 147,
              background: '#000',
              border: '1px solid #101018',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            {!videoId ? (
              <div
                className="winamp-lcd w-full h-full flex flex-col items-center justify-center text-center px-3"
                style={{ gap: 4 }}
              >
                <span style={{ color: '#00e600', fontSize: 10, fontWeight: 700, letterSpacing: 1 }}>
                  VIDEO YOUTUBE
                </span>
                <span style={{ color: '#8fa88f', fontSize: 9, lineHeight: 1.3 }}>
                  Reproducí un podcast de YouTube para ver el video aquí
                </span>
              </div>
            ) : useSyncedIframe && iframeSrc ? (
              <iframe
                key={videoId}
                ref={iframeRef}
                src={iframeSrc}
                title={episodeTitle || 'Video del podcast de YouTube'}
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={handleIframeLoad}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
              />
            ) : (
              <div
                ref={slotRef}
                data-yt-zindex="60"
                style={{ width: '100%', height: '100%', background: '#000' }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
