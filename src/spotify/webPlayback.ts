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
  reconnectWebPlayer: () => Promise<string | null>;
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
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const reconnectPromiseRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const disconnectCurrentPlayer = useCallback(() => {
    generationRef.current += 1;
    if (playerRef.current) {
      try {
        playerRef.current.disconnect();
      } catch {
        // Ignore disconnect errors on stale SDK instances
      }
      playerRef.current = null;
    }
    if (mountedRef.current) {
      setWebDeviceId(null);
      setWebPlayerReady(false);
    }
  }, []);

  const connectPlayer = useCallback(async (): Promise<string | null> => {
    if (!isAuthenticated || !hasStreamingScope()) {
      return null;
    }

    const gen = generationRef.current + 1;
    generationRef.current = gen;

    if (playerRef.current) {
      try {
        playerRef.current.disconnect();
      } catch {
        // Ignore disconnect errors on stale SDK instances
      }
      playerRef.current = null;
    }

    if (mountedRef.current) {
      setWebPlayerReady(false);
      setWebDeviceId(null);
    }

    try {
      await loadSpotifyWebPlaybackSdk();
      if (!mountedRef.current || generationRef.current !== gen || !window.Spotify?.Player) {
        return null;
      }

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (deviceId: string | null) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          resolve(deviceId);
        };

        const timeoutId = window.setTimeout(() => {
          finish(null);
        }, 6000);

        const player = new window.Spotify!.Player({
          name: 'SpotifyFM (Chrome)',
          getOAuthToken: (cb) => {
            void getValidAccessToken().then((token) => {
              if (token) cb(token);
            });
          },
          volume: 0.8,
        });

        player.addListener('ready', (payload) => {
          if (!mountedRef.current || generationRef.current !== gen) {
            finish(null);
            return;
          }
          const data = payload as { device_id?: string };
          if (data?.device_id) {
            setWebDeviceId(data.device_id);
            setWebPlayerReady(true);
            setWebPlayerError(null);
            finish(data.device_id);
          } else {
            finish(null);
          }
        });

        player.addListener('not_ready', () => {
          if (!mountedRef.current || generationRef.current !== gen) return;
          setWebPlayerReady(false);
          setWebDeviceId(null);
        });

        player.addListener('initialization_error', (payload) => {
          if (!mountedRef.current || generationRef.current !== gen) {
            finish(null);
            return;
          }
          const data = payload as { message?: string };
          setWebPlayerReady(false);
          setWebDeviceId(null);
          setWebPlayerError(data?.message ?? 'No se pudo inicializar el reproductor de Chrome.');
          finish(null);
        });

        player.addListener('authentication_error', (payload) => {
          if (!mountedRef.current || generationRef.current !== gen) {
            finish(null);
            return;
          }
          const data = payload as { message?: string };
          setNeedsStreamingReauth(true);
          setWebPlayerReady(false);
          setWebDeviceId(null);
          setWebPlayerError(data?.message ?? 'Permiso de streaming requerido.');
          finish(null);
        });

        player.addListener('account_error', (payload) => {
          if (!mountedRef.current || generationRef.current !== gen) {
            finish(null);
            return;
          }
          const data = payload as { message?: string };
          setWebPlayerError(
            data?.message ?? 'El reproductor integrado requiere Spotify Premium.'
          );
          finish(null);
        });

        playerRef.current = player;
        void player.connect().then((connected) => {
          if (!connected) {
            finish(null);
          }
        }).catch(() => {
          finish(null);
        });
      });
    } catch (err) {
      if (mountedRef.current && generationRef.current === gen) {
        setWebPlayerError(
          err instanceof Error ? err.message : 'No se pudo iniciar el reproductor de Chrome.'
        );
      }
      return null;
    }
  }, [isAuthenticated]);

  const reconnectWebPlayer = useCallback(async (): Promise<string | null> => {
    if (reconnectPromiseRef.current) {
      return reconnectPromiseRef.current;
    }
    const promise = connectPlayer().finally(() => {
      if (reconnectPromiseRef.current === promise) {
        reconnectPromiseRef.current = null;
      }
    });
    reconnectPromiseRef.current = promise;
    return promise;
  }, [connectPlayer]);

  useEffect(() => {
    if (!isAuthenticated) {
      disconnectCurrentPlayer();
      setNeedsStreamingReauth(false);
      setWebPlayerError(null);
      return;
    }

    if (!hasStreamingScope()) {
      setNeedsStreamingReauth(true);
      return;
    }

    setNeedsStreamingReauth(false);
    void connectPlayer();

    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) {
        disconnectCurrentPlayer();
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void reconnectWebPlayer();
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      disconnectCurrentPlayer();
    };
  }, [isAuthenticated, connectPlayer, disconnectCurrentPlayer, reconnectWebPlayer]);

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
    reconnectWebPlayer,
    resumeWebPlayer,
    pauseWebPlayer,
    seekWebPlayer,
    setWebPlayerVolume,
  };
}
