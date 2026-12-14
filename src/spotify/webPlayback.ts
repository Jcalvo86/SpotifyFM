import { useCallback, useEffect, useRef, useState } from 'react';
import { getValidAccessToken, hasStreamingScope } from './auth';

interface SpotifySdkPlayerOptions {
  name: string;
  getOAuthToken: (cb: (token: string) => void) => void;
  volume?: number;
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  resume?: () => Promise<void>;
  pause?: () => Promise<void>;
  seek?: (positionMs: number) => Promise<void>;
  setVolume?: (volume: number) => Promise<void>;
  addListener: (event: string, cb: (payload: unknown) => void) => boolean;
}

interface SpotifySdkNamespace {
  Player: new (options: SpotifySdkPlayerOptions) => SpotifySdkPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifySdkNamespace;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let sdkLoadPromise: Promise<void> | null = null;

export function loadSpotifyWebPlaybackSdk(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.Spotify?.Player) return Promise.resolve();
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const previousCallback = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      previousCallback?.();
      resolve();
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.scdn.co/spotify-player.js"]'
    );
    if (existing) {
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(new Error('No se pudo cargar el reproductor web de Spotify.'));
    };
    document.body.appendChild(script);
  });

  return sdkLoadPromise;
}

export interface WebPlayerHookState {
  webDeviceId: string | null;
  webPlayerReady: boolean;
  needsStreamingReauth: boolean;
  webPlayerError: string | null;
  activateWebPlayer: () => Promise<void>;
  resumeWebPlayer: () => Promise<boolean>;
  pauseWebPlayer: () => Promise<boolean>;
  seekWebPlayer: (positionMs: number) => Promise<boolean>;
  setWebPlayerVolume: (volumePercent: number) => Promise<void>;
}

export function useSpotifyWebPlayer(isAuthenticated: boolean): WebPlayerHookState {
  const [webDeviceId, setWebDeviceId] = useState<string | null>(null);
  const [webPlayerReady, setWebPlayerReady] = useState(false);
  const [needsStreamingReauth, setNeedsStreamingReauth] = useState(false);
  const [webPlayerError, setWebPlayerError] = useState<string | null>(null);
  const playerRef = useRef<SpotifySdkPlayer | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setWebDeviceId(null);
      setWebPlayerReady(false);
      setNeedsStreamingReauth(false);
      setWebPlayerError(null);
      return;
    }

    if (!hasStreamingScope()) {
      setNeedsStreamingReauth(true);
      return;
    }

    setNeedsStreamingReauth(false);
    let cancelled = false;

    void (async () => {
      try {
        await loadSpotifyWebPlaybackSdk();
        if (cancelled || !window.Spotify?.Player) return;

        const player = new window.Spotify.Player({
          name: 'SpotifyFM (Chrome)',
          getOAuthToken: (cb) => {
            void getValidAccessToken().then((token) => {
              if (token) cb(token);
            });
          },
          volume: 0.8,
        });

        player.addListener('ready', (payload) => {
          if (cancelled) return;
          const data = payload as { device_id?: string };
          if (data?.device_id) {
            setWebDeviceId(data.device_id);
            setWebPlayerReady(true);
            setWebPlayerError(null);
          }
        });

        player.addListener('not_ready', () => {
          if (cancelled) return;
          setWebPlayerReady(false);
        });

        player.addListener('authentication_error', (payload) => {
          if (cancelled) return;
          const data = payload as { message?: string };
          setNeedsStreamingReauth(true);
          setWebPlayerReady(false);
          setWebPlayerError(data?.message ?? 'Permiso de streaming requerido.');
        });

        player.addListener('account_error', (payload) => {
          if (cancelled) return;
          const data = payload as { message?: string };
          setWebPlayerError(
            data?.message ?? 'El reproductor integrado requiere Spotify Premium.'
          );
        });

        playerRef.current = player;
        await player.connect();
      } catch (err) {
        if (!cancelled) {
          setWebPlayerError(
            err instanceof Error ? err.message : 'No se pudo iniciar el reproductor de Chrome.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      if (playerRef.current) {
        playerRef.current.disconnect();
        playerRef.current = null;
      }
      setWebDeviceId(null);
      setWebPlayerReady(false);
    };
  }, [isAuthenticated]);

  const activateWebPlayer = useCallback(async () => {
    try {
      await playerRef.current?.activateElement?.();
    } catch {
      // Ignore if browser rejects or not needed
    }
  }, []);

  const resumeWebPlayer = useCallback(async (): Promise<boolean> => {
    if (!playerRef.current?.resume) return false;
    try {
      await playerRef.current.resume();
      return true;
    } catch {
      return false;
    }
  }, []);

  const pauseWebPlayer = useCallback(async (): Promise<boolean> => {
    if (!playerRef.current?.pause) return false;
    try {
      await playerRef.current.pause();
      return true;
    } catch {
      return false;
    }
  }, []);

  const seekWebPlayer = useCallback(async (positionMs: number): Promise<boolean> => {
    if (!playerRef.current?.seek) return false;
    try {
      await playerRef.current.seek(Math.max(0, Math.floor(positionMs)));
      return true;
    } catch {
      return false;
    }
  }, []);

  const setWebPlayerVolume = useCallback(async (volumePercent: number) => {
    const normalized = Math.max(0, Math.min(1, volumePercent / 100));
    try {
      await playerRef.current?.setVolume?.(normalized);
    } catch {
      // Ignore SDK volume errors
    }
  }, []);

  return {
    webDeviceId,
    webPlayerReady,
    needsStreamingReauth,
    webPlayerError,
    activateWebPlayer,
    resumeWebPlayer,
    pauseWebPlayer,
    seekWebPlayer,
    setWebPlayerVolume,
  };
}
