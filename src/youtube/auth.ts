import type { YouTubeUserProfile } from './types';

const YT_STORAGE_KEYS = {
  API_KEY: 'spotifyfm_yt_api_key',
  GOOGLE_CLIENT_ID: 'spotifyfm_yt_google_client_id',
  ACCESS_TOKEN: 'spotifyfm_yt_access_token',
  EXPIRES_AT: 'spotifyfm_yt_expires_at',
  PROFILE: 'spotifyfm_yt_profile',
} as const;

export const YOUTUBE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GoogleTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

function notifyAuthChange(): void {
  window.dispatchEvent(new Event('spotifyfm:youtube-auth-change'));
}

export function getEnvYouTubeApiKey(): string {
  return (import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined)?.trim() ?? '';
}

export function getYouTubeApiKey(): string {
  const fromEnv = getEnvYouTubeApiKey();
  if (fromEnv) return fromEnv;
  return localStorage.getItem(YT_STORAGE_KEYS.API_KEY)?.trim() ?? '';
}

export function saveYouTubeApiKey(apiKey: string): void {
  const cleaned = apiKey.trim();
  if (cleaned) {
    localStorage.setItem(YT_STORAGE_KEYS.API_KEY, cleaned);
  } else {
    localStorage.removeItem(YT_STORAGE_KEYS.API_KEY);
  }
  notifyAuthChange();
}

export function getEnvGoogleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
}

export function getGoogleClientId(): string {
  const fromEnv = getEnvGoogleClientId();
  if (fromEnv) return fromEnv;
  return localStorage.getItem(YT_STORAGE_KEYS.GOOGLE_CLIENT_ID)?.trim() ?? '';
}

export function saveGoogleClientId(clientId: string): void {
  const cleaned = clientId.trim();
  if (cleaned) {
    localStorage.setItem(YT_STORAGE_KEYS.GOOGLE_CLIENT_ID, cleaned);
  } else {
    localStorage.removeItem(YT_STORAGE_KEYS.GOOGLE_CLIENT_ID);
  }
}

export function getValidYouTubeAccessToken(): string | null {
  const token = localStorage.getItem(YT_STORAGE_KEYS.ACCESS_TOKEN);
  const expiresAt = Number(localStorage.getItem(YT_STORAGE_KEYS.EXPIRES_AT) ?? '0');
  if (!token) return null;
  if (Date.now() >= expiresAt) {
    localStorage.removeItem(YT_STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(YT_STORAGE_KEYS.EXPIRES_AT);
    return null;
  }
  return token;
}

export function hasYouTubeOAuthSession(): boolean {
  return Boolean(getValidYouTubeAccessToken());
}

export function isYouTubeConfigured(): boolean {
  return Boolean(getValidYouTubeAccessToken() || getYouTubeApiKey());
}

export function getStoredYouTubeProfile(): YouTubeUserProfile | null {
  try {
    const raw = localStorage.getItem(YT_STORAGE_KEYS.PROFILE);
    if (!raw) return null;
    return JSON.parse(raw) as YouTubeUserProfile;
  } catch {
    return null;
  }
}

export function saveStoredYouTubeProfile(profile: YouTubeUserProfile | null): void {
  if (profile) {
    localStorage.setItem(YT_STORAGE_KEYS.PROFILE, JSON.stringify(profile));
  } else {
    localStorage.removeItem(YT_STORAGE_KEYS.PROFILE);
  }
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('No se pudo cargar Google Identity Services.')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('No se pudo cargar Google Identity Services (verificá tu conexión).'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function connectYouTubeGoogle(explicitClientId?: string): Promise<string> {
  if (explicitClientId !== undefined) {
    saveGoogleClientId(explicitClientId);
  }
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('Falta el Google OAuth Client ID para conectar tu cuenta de YouTube.');
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services no está disponible en este navegador.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: YOUTUBE_OAUTH_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description || response.error || 'Google denegó el acceso a YouTube.'
            )
          );
          return;
        }
        const expiresInSec = Number(response.expires_in ?? 3600);
        const expiresAt = Date.now() + expiresInSec * 1000 - 60_000;
        localStorage.setItem(YT_STORAGE_KEYS.ACCESS_TOKEN, response.access_token);
        localStorage.setItem(YT_STORAGE_KEYS.EXPIRES_AT, String(expiresAt));
        notifyAuthChange();
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err?.message || 'No se pudo completar el inicio de sesión con Google.'));
      },
    });

    client.requestAccessToken({ prompt: 'consent' });
  });
}

export function disconnectYouTubeGoogle(): void {
  const token = localStorage.getItem(YT_STORAGE_KEYS.ACCESS_TOKEN);
  if (token && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(token);
    } catch {
      // ignore revoke errors
    }
  }
  localStorage.removeItem(YT_STORAGE_KEYS.ACCESS_TOKEN);
  localStorage.removeItem(YT_STORAGE_KEYS.EXPIRES_AT);
  localStorage.removeItem(YT_STORAGE_KEYS.PROFILE);
  notifyAuthChange();
}
