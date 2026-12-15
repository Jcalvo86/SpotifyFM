import React, { useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, Radio, ShieldCheck, Youtube } from 'lucide-react';
import { getClientId, getEnvClientId, getRedirectUri, redirectToSpotifyLogin } from '../spotify/auth';
import type { UserSettings } from '../types/radio';
import { getMyYouTubeProfile } from '../youtube/api';
import {
  connectYouTubeGoogle,
  getEnvGoogleClientId,
  getEnvYouTubeApiKey,
  getGoogleClientId,
  getYouTubeApiKey,
  saveGoogleClientId,
  saveYouTubeApiKey,
} from '../youtube/auth';
import type { YouTubeUserProfile } from '../youtube/types';

interface LoginScreenProps {
  initialError?: string | null;
  settings: UserSettings;
  onChangeSettings: (next: UserSettings) => void;
  spotifyAuthenticated: boolean;
  youtubeReady: boolean;
  youtubeProfile: YouTubeUserProfile | null;
  onYouTubeChanged: () => void;
  onContinue?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  initialError,
  settings,
  onChangeSettings,
  spotifyAuthenticated,
  youtubeReady,
  youtubeProfile,
  onYouTubeChanged,
  onContinue,
}) => {
  const envClientId = getEnvClientId();
  const envGoogleId = getEnvGoogleClientId();
  const envYtApiKey = getEnvYouTubeApiKey();

  const [clientId, setClientId] = useState<string>(() => getClientId());
  const [googleClientId, setGoogleClientId] = useState<string>(() => getGoogleClientId());
  const [ytApiKey, setYtApiKey] = useState<string>(() => getYouTubeApiKey());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [loadingSpotify, setLoadingSpotify] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);

  const redirectUri = getRedirectUri();
  const spotifyEnabled = settings.providers.spotify;
  const youtubeEnabled = settings.providers.youtube;
  const canEnter = (spotifyEnabled && spotifyAuthenticated) || (youtubeEnabled && youtubeReady);

  const selectMode = (mode: 'spotify' | 'youtube' | 'both') => {
    setError(null);
    onChangeSettings({
      providers: {
        spotify: mode === 'spotify' || mode === 'both',
        youtube: mode === 'youtube' || mode === 'both',
      },
    });
  };

  const currentMode: 'spotify' | 'youtube' | 'both' =
    spotifyEnabled && youtubeEnabled ? 'both' : youtubeEnabled ? 'youtube' : 'spotify';

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback silencioso
    }
  };

  const handleConnectSpotify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!clientId.trim()) {
      setError('Pegá tu Client ID de Spotify Developer Dashboard para continuar.');
      return;
    }
    try {
      setLoadingSpotify(true);
      await redirectToSpotifyLogin(clientId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la conexión.');
      setLoadingSpotify(false);
    }
  };

  const handleConnectGoogle = async () => {
    setError(null);
    if (!googleClientId.trim()) {
      setError('Pegá tu Google OAuth Client ID para conectar tu cuenta de YouTube.');
      return;
    }
    try {
      setLoadingGoogle(true);
      saveGoogleClientId(googleClientId);
      await connectYouTubeGoogle(googleClientId);
      await getMyYouTubeProfile().catch(() => null);
      onYouTubeChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar con Google.');
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleSaveApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ytApiKey.trim()) {
      setError('Ingresá tu YouTube Data API v3 Key o conectá con Google.');
      return;
    }
    saveYouTubeApiKey(ytApiKey);
    onYouTubeChanged();
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#1a2e22] via-[#121212] to-black flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#121212] border border-white/10 shadow-2xl p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-12 w-12 rounded-full bg-[#1DB954] flex items-center justify-center text-black shadow-lg">
            <Radio className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">SpotifyFM</h1>
            <p className="text-sm text-[#B3B3B3]">
              Tu radio FM personalizada mezclando música y podcasts en vivo
            </p>
          </div>
        </div>

        {/* Selector de plataformas */}
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B3B3B3] mb-2">
            ¿Qué plataformas querés usar?
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => selectMode('spotify')}
              className={`rounded-xl px-3 py-2.5 text-xs font-bold border transition cursor-pointer ${
                currentMode === 'spotify'
                  ? 'bg-[#1DB954]/20 border-[#1DB954] text-[#1ED760]'
                  : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
              }`}
            >
              Solo Spotify
            </button>
            <button
              type="button"
              onClick={() => selectMode('youtube')}
              className={`rounded-xl px-3 py-2.5 text-xs font-bold border transition cursor-pointer ${
                currentMode === 'youtube'
                  ? 'bg-red-500/20 border-red-500 text-red-300'
                  : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
              }`}
            >
              Solo YouTube
            </button>
            <button
              type="button"
              onClick={() => selectMode('both')}
              className={`rounded-xl px-3 py-2.5 text-xs font-bold border transition cursor-pointer ${
                currentMode === 'both'
                  ? 'bg-white/15 border-white/40 text-white'
                  : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
              }`}
            >
              Spotify + YouTube
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-lg bg-red-500/15 border border-red-500/40 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}

        <div className="space-y-5">
          {/* Bloque Spotify */}
          {spotifyEnabled && (
            <div className="rounded-xl bg-[#181818] border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-sm text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1DB954]" />
                  Spotify (Premium requerido)
                </p>
                {spotifyAuthenticated && (
                  <span className="text-[11px] font-bold text-[#1ED760]">✓ Conectado</span>
                )}
              </div>

              {!spotifyAuthenticated && (
                <>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#B3B3B3] leading-relaxed">
                    <li>
                      Creá una app en{' '}
                      <a
                        href="https://developer.spotify.com/dashboard"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#1DB954] hover:underline inline-flex items-center gap-1"
                      >
                        Spotify Developer Dashboard
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      .
                    </li>
                    <li>
                      Agregá esta <strong>Redirect URI</strong>:
                      <div className="mt-1 flex items-center gap-2 bg-black/60 rounded-lg px-3 py-1.5 border border-white/10">
                        <code className="text-[11px] text-white flex-1 truncate">{redirectUri}</code>
                        <button
                          type="button"
                          onClick={handleCopyRedirect}
                          className="text-xs text-[#1DB954] hover:text-[#1ED760] flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </li>
                  </ol>

                  <form onSubmit={handleConnectSpotify} className="space-y-3">
                    <input
                      type="text"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      disabled={Boolean(envClientId)}
                      placeholder="Spotify Client ID"
                      className="w-full rounded-lg bg-[#242424] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-[#727272] focus:outline-none focus:border-[#1DB954]"
                    />
                    <button
                      type="submit"
                      disabled={loadingSpotify}
                      className="w-full rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold py-2.5 px-5 text-sm transition cursor-pointer disabled:opacity-60"
                    >
                      {loadingSpotify ? 'Redirigiendo a Spotify...' : 'Conectar con Spotify'}
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* Bloque YouTube */}
          {youtubeEnabled && (
            <div className="rounded-xl bg-[#181818] border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-sm text-white flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-red-400" />
                  YouTube (Solo Audio)
                </p>
                {youtubeReady && (
                  <span className="text-[11px] font-bold text-red-300">
                    ✓ Listo{youtubeProfile?.title ? ` (${youtubeProfile.title})` : ''}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-semibold uppercase text-[#B3B3B3]">
                    Opción A: Conectar cuenta Google (para Mis Playlists y Suscripciones)
                  </label>
                  <a
                    href="https://console.cloud.google.com/apis/credentials"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-red-400 hover:text-red-300 hover:underline inline-flex items-center gap-1 shrink-0"
                  >
                    Obtener en Google Cloud <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                    disabled={Boolean(envGoogleId)}
                    placeholder="Google OAuth Client ID (.apps.googleusercontent.com)"
                    className="flex-1 rounded-lg bg-[#242424] border border-white/10 px-3 py-2 text-xs text-white placeholder-[#727272] focus:outline-none focus:border-red-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConnectGoogle()}
                    disabled={loadingGoogle}
                    className="rounded-full bg-red-500 hover:bg-red-400 text-white text-xs font-bold px-4 py-2 transition cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {loadingGoogle ? 'Conectando...' : 'Conectar Google'}
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveApiKey} className="space-y-2 pt-2 border-t border-white/5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-semibold uppercase text-[#B3B3B3]">
                    Opción B: YouTube Data API v3 Key (búsqueda pública y URLs)
                  </label>
                  <a
                    href="https://console.cloud.google.com/apis/credentials"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-red-400 hover:text-red-300 hover:underline inline-flex items-center gap-1 shrink-0"
                  >
                    Obtener API Key <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-3.5 h-3.5 text-[#727272] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={ytApiKey}
                      onChange={(e) => setYtApiKey(e.target.value)}
                      disabled={Boolean(envYtApiKey)}
                      placeholder="AIzaSy..."
                      className="w-full rounded-lg bg-[#242424] border border-white/10 pl-8 pr-3 py-2 text-xs text-white placeholder-[#727272] focus:outline-none focus:border-red-400"
                    />
                  </div>
                  {!envYtApiKey && (
                    <button
                      type="submit"
                      className="rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-4 py-2 transition cursor-pointer shrink-0"
                    >
                      Guardar Key
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {canEnter && onContinue && (
            <button
              type="button"
              onClick={onContinue}
              className="w-full rounded-full bg-white hover:bg-white/90 text-black font-bold py-3 px-6 text-sm transition cursor-pointer"
            >
              Entrar a la Radio →
            </button>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-[#727272]">
          Podés cambiar estas plataformas en cualquier momento desde Configuración (⚙️).
        </p>
      </div>
    </div>
  );
};
