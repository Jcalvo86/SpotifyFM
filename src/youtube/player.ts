import { useCallback, useEffect, useRef, useState } from 'react';

interface YTPlayerInstance {
  loadVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getVideoData?: () => { video_id?: string };
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          height?: string | number;
          width?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: () => void;
            onStateChange?: (event: { data: number }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: -1;
        ENDED: 0;
        PLAYING: 1;
        PAUSED: 2;
        BUFFERING: 3;
        CUED: 5;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YouTubePlayerSnapshot {
  isPlaying: boolean;
  isPaused: boolean;
  isEnded: boolean;
  positionMs: number;
  durationMs: number;
  videoId: string | null;
  volumePercent: number;
}

let ytApiLoadPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (window.YT?.Player) {
    return Promise.resolve();
  }
  if (ytApiLoadPromise) {
    return ytApiLoadPromise;
  }

  ytApiLoadPromise = new Promise<void>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve();
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiLoadPromise = null;
        reject(new Error('No se pudo cargar el reproductor de YouTube.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiLoadPromise;
}

export function useYouTubeAudioPlayer(
  enabled: boolean,
  onVideoEnded: () => void,
  onPlayerError?: (message: string, code: number) => void,
  onVideoPlaying?: () => void
) {
  const [isReady, setIsReady] = useState(false);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const readyWaitersRef = useRef<Array<() => void>>([]);
  const onVideoEndedRef = useRef(onVideoEnded);
  const onPlayerErrorRef = useRef(onPlayerError);
  const onVideoPlayingRef = useRef(onVideoPlaying);
  const currentVideoIdRef = useRef<string | null>(null);
  const volumeRef = useRef<number>(80);

  onVideoEndedRef.current = onVideoEnded;
  onPlayerErrorRef.current = onPlayerError;
  onVideoPlayingRef.current = onVideoPlaying;

  const ensurePlayer = useCallback(async (): Promise<YTPlayerInstance> => {
    if (playerRef.current && isReady) {
      return playerRef.current;
    }

    await loadYouTubeIframeApi();

    if (playerRef.current) {
      if (isReady) return playerRef.current;
      await new Promise<void>((resolve) => {
        readyWaitersRef.current.push(resolve);
      });
      return playerRef.current;
    }

    if (!containerRef.current) {
      const host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.style.position = 'fixed';
      host.style.left = '-9999px';
      host.style.bottom = '0';
      host.style.width = '200px';
      host.style.height = '200px';
      host.style.opacity = '0';
      host.style.pointerEvents = 'none';
      host.style.zIndex = '-1';
      const inner = document.createElement('div');
      host.appendChild(inner);
      document.body.appendChild(host);
      containerRef.current = host;
    }

    const targetEl = containerRef.current.firstElementChild as HTMLElement;

    return new Promise<YTPlayerInstance>((resolve, reject) => {
      if (!window.YT?.Player) {
        reject(new Error('YouTube IFrame API no disponible.'));
        return;
      }

      const instance = new window.YT.Player(targetEl, {
        width: 200,
        height: 200,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            instance.setVolume(volumeRef.current);
            setIsReady(true);
            const waiters = readyWaitersRef.current.splice(0);
            waiters.forEach((w) => w());
            resolve(instance);
          },
          onStateChange: (event) => {
            if (event.data === window.YT?.PlayerState.PLAYING) {
              onVideoPlayingRef.current?.();
            } else if (event.data === window.YT?.PlayerState.ENDED) {
              onVideoEndedRef.current();
            }
          },
          onError: (event) => {
            const code = event.data;
            const msg =
              code === 101 || code === 150
                ? 'El propietario de este video de YouTube deshabilitó la reproducción embebida.'
                : `No se pudo reproducir el audio de YouTube (código ${code}).`;
            onPlayerErrorRef.current?.(msg, code);
          },
        },
      });

      playerRef.current = instance;
    });
  }, [isReady]);

  useEffect(() => {
    if (!enabled) {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      if (containerRef.current) {
        containerRef.current.remove();
        containerRef.current = null;
      }
      setIsReady(false);
    }
  }, [enabled]);

  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      if (containerRef.current) {
        containerRef.current.remove();
        containerRef.current = null;
      }
    };
  }, []);

  const loadAndPlay = useCallback(
    async (videoId: string, startMs = 0) => {
      const player = await ensurePlayer();
      currentVideoIdRef.current = videoId;
      player.loadVideoById({
        videoId,
        startSeconds: Math.max(0, Math.floor(startMs / 1000)),
      });
      player.playVideo();
    },
    [ensurePlayer]
  );

  const play = useCallback(() => {
    playerRef.current?.playVideo();
  }, []);

  const pause = useCallback(() => {
    playerRef.current?.pauseVideo();
  }, []);

  const stop = useCallback(() => {
    try {
      playerRef.current?.stopVideo();
    } catch {
      // ignore
    }
  }, []);

  const seekTo = useCallback((positionMs: number) => {
    const sec = Math.max(0, positionMs / 1000);
    playerRef.current?.seekTo(sec, true);
  }, []);

  const setVolume = useCallback((volumePercent: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
    volumeRef.current = clamped;
    playerRef.current?.setVolume(clamped);
  }, []);

  const getSnapshot = useCallback((): YouTubePlayerSnapshot => {
    const p = playerRef.current;
    if (!p) {
      return {
        isPlaying: false,
        isPaused: false,
        isEnded: false,
        positionMs: 0,
        durationMs: 0,
        videoId: currentVideoIdRef.current,
        volumePercent: volumeRef.current,
      };
    }

    const state = p.getPlayerState?.() ?? -1;
    const currentSec = p.getCurrentTime?.() ?? 0;
    const durationSec = p.getDuration?.() ?? 0;
    const vol = p.getVolume?.();
    const videoId = p.getVideoData?.()?.video_id ?? currentVideoIdRef.current;

    return {
      isPlaying: state === 1 || state === 3,
      isPaused: state === 2,
      isEnded: state === 0,
      positionMs: Math.max(0, Math.round(currentSec * 1000)),
      durationMs: Math.max(0, Math.round(durationSec * 1000)),
      videoId: videoId || currentVideoIdRef.current,
      volumePercent: typeof vol === 'number' ? vol : volumeRef.current,
    };
  }, []);

  return {
    isReady,
    loadAndPlay,
    play,
    pause,
    stop,
    seekTo,
    setVolume,
    getSnapshot,
  };
}
