const STORAGE_KEYS = {
  CLIENT_ID: 'spotifyfm_client_id',
  CODE_VERIFIER: 'spotifyfm_pkce_verifier',
  AUTH_STATE: 'spotifyfm_oauth_state',
  ACCESS_TOKEN: 'spotifyfm_access_token',
  REFRESH_TOKEN: 'spotifyfm_refresh_token',
  EXPIRES_AT: 'spotifyfm_expires_at',
  GRANTED_SCOPE: 'spotifyfm_granted_scope',
} as const;

export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-read-playback-position',
].join(' ');

export function getEnvClientId(): string {
  return (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim() ?? '';
}

export function getClientId(): string {
  const fromEnv = getEnvClientId();
  if (fromEnv) return fromEnv;
  return localStorage.getItem(STORAGE_KEYS.CLIENT_ID)?.trim() ?? '';
}

export function saveClientId(clientId: string): void {
  const cleaned = clientId.trim();
  if (cleaned) {
    localStorage.setItem(STORAGE_KEYS.CLIENT_ID, cleaned);
  } else {
    localStorage.removeItem(STORAGE_KEYS.CLIENT_ID);
  }
}

export function getRedirectUri(): string {
  return `${window.location.origin}/callback`;
}

function generateRandomString(length: number): string {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (v) => possible[v % possible.length]).join('');
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function redirectToSpotifyLogin(explicitClientId?: string): Promise<void> {
  if (explicitClientId !== undefined) {
    saveClientId(explicitClientId);
  }
  const clientId = getClientId();
  if (!clientId) {
    throw new Error('Falta el Client ID de Spotify.');
  }

  const verifier = generateRandomString(64);
  const challenge = await generateCodeChallenge(verifier);
  const state = generateRandomString(24);

  localStorage.setItem(STORAGE_KEYS.CODE_VERIFIER, verifier);
  localStorage.setItem(STORAGE_KEYS.AUTH_STATE, state);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SPOTIFY_SCOPES,
    redirect_uri: getRedirectUri(),
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

function persistTokenResponse(data: TokenResponse): string {
  const expiresAt = Date.now() + data.expires_in * 1000 - 60_000;
  localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, data.access_token);
  localStorage.setItem(STORAGE_KEYS.EXPIRES_AT, String(expiresAt));
  if (data.refresh_token) {
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, data.refresh_token);
  }
  if (data.scope) {
    localStorage.setItem(STORAGE_KEYS.GRANTED_SCOPE, data.scope);
  }
  return data.access_token;
}

let callbackPromise: Promise<void> | null = null;
let lastExchangedCode: string | null = null;

export async function handleAuthCallback(search: string): Promise<void> {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    throw new Error(`Spotify denegó el acceso: ${error}`);
  }

  const code = params.get('code');
  if (code && lastExchangedCode === code) {
    return;
  }
  if (callbackPromise) {
    return callbackPromise;
  }

  callbackPromise = (async () => {
    const returnedState = params.get('state');
    const savedState = localStorage.getItem(STORAGE_KEYS.AUTH_STATE);
    const verifier = localStorage.getItem(STORAGE_KEYS.CODE_VERIFIER);
    const clientId = getClientId();

    if (!code || !verifier || !clientId) {
      throw new Error('Faltan datos de verificación PKCE para completar el login.');
    }
    if (savedState && returnedState !== savedState) {
      throw new Error('El parámetro state de OAuth no coincide.');
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      client_id: clientId,
      code_verifier: verifier,
    });

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Error al intercambiar el código de Spotify (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as TokenResponse;
    persistTokenResponse(data);
    lastExchangedCode = code;
    localStorage.removeItem(STORAGE_KEYS.CODE_VERIFIER);
    localStorage.removeItem(STORAGE_KEYS.AUTH_STATE);
  })();

  try {
    await callbackPromise;
  } finally {
    callbackPromise = null;
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
    const clientId = getClientId();
    if (!refreshToken || !clientId) {
      return null;
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    });

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      logout();
      return null;
    }

    const data = (await response.json()) as TokenResponse;
    return persistTokenResponse(data);
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function getValidAccessToken(): Promise<string | null> {
  const token = localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
  const expiresAt = Number(localStorage.getItem(STORAGE_KEYS.EXPIRES_AT) ?? '0');

  if (!token) return null;
  if (Date.now() < expiresAt) return token;

  return refreshAccessToken();
}

export function hasStoredSession(): boolean {
  return Boolean(
    localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN) || localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)
  );
}

export function hasStreamingScope(): boolean {
  const scope = localStorage.getItem(STORAGE_KEYS.GRANTED_SCOPE) ?? '';
  return scope.split(/\s+/).includes('streaming');
}

export function logout(): void {
  localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.EXPIRES_AT);
  localStorage.removeItem(STORAGE_KEYS.GRANTED_SCOPE);
  localStorage.removeItem(STORAGE_KEYS.CODE_VERIFIER);
  localStorage.removeItem(STORAGE_KEYS.AUTH_STATE);
  lastExchangedCode = null;
  window.dispatchEvent(new Event('spotifyfm:logout'));
}
