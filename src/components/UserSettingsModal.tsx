import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  Settings,
  X,
  Youtube,
} from 'lucide-react';
import {
  getClientId as getSpotifyClientId,
  getEnvClientId as getEnvSpotifyClientId,
  getRedirectUri as getSpotifyRedirectUri,
  redirectToSpotifyLogin,
} from '../spotify/auth';
import type { SpotifyUser } from '../spotify/types';
import type { UserSettings } from '../types/radio';
import { getMyYouTubeProfile } from '../youtube/api';
import {
  connectYouTubeGoogle,
  disconnectYouTubeGoogle,
  getEnvGoogleClientId,
  getEnvYouTubeApiKey,
  getGoogleClientId,
  getYouTubeApiKey,
  saveGoogleClientId,
  saveYouTubeApiKey,
} from '../youtube/auth';
import type { YouTubeUserProfile } from '../youtube/types';

interface UserSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onChangeSettings: (next: UserSettings) => void;
  spotifyUser: SpotifyUser | null;
  spotifyAuthenticated: boolean;
  onSpotifyLogout: () => void;
  youtubeProfile: YouTubeUserProfile | null;
  youtubeOAuthConnected: boolean;
  youtubeApiKeySet: boolean;
  onYouTubeChanged: () => void;
}

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onChangeSettings,
  spotifyUser,
  spotifyAuthenticated,
  onSpotifyLogout,
  youtubeProfile,
  youtubeOAuthConnected,
  youtubeApiKeySet,
  onYouTubeChanged,
}) => {
  const envSpotifyId = getEnvSpotifyClientId();
  const envGoogleId = getEnvGoogleClientId();
  const envYtApiKey = getEnvYouTubeApiKey();

  const [spotifyClientId, setSpotifyClientId] = useState(() => getSpotifyClientId());
  const [googleClientId, setGoogleClientId] = useState(() => getGoogleClientId());
  const [ytApiKey, setYtApiKey] = useState(() => getYouTubeApiKey());
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [showYtGuide, setShowYtGuide] = useState(false);
  const [loadingSpotify, setLoadingSpotify] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [savedKeyNotice, setSavedKeyNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSpotifyClientId(getSpotifyClientId());
    setGoogleClientId(getGoogleClientId());
    setYtApiKey(getYouTubeApiKey());
    setError(null);
    setSavedKeyNotice(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const redirectUri = getSpotifyRedirectUri();
  const originUri = typeof window !== 'undefined' ? window.location.origin : '';

  const toggleProvider = (provider: 'spotify' | 'youtube') => {
    setError(null);
    const next: UserSettings = {
      providers: {
        ...settings.providers,
        [provider]: !settings.providers[provider],
      },
    };
    if (!next.providers.spotify && !next.providers.youtube) {
      setError('Tenés que dejar al menos una plataforma activada (Spotify o YouTube).');
      return;
    }
    onChangeSettings(next);
  };

  const handleCopy = async (text: string, which: 'redirect' | 'origin') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'redirect') {
        setCopiedRedirect(true);
        setTimeout(() => setCopiedRedirect(false), 2000);
      } else {
        setCopiedOrigin(true);
        setTimeout(() => setCopiedOrigin(false), 2000);
      }
    } catch {
      // ignore
    }
  };

  const handleConnectSpotify = async () => {
    setError(null);
    if (!spotifyClientId.trim()) {
      setError('Ingresá tu Spotify Client ID para conectar con Spotify.');
      return;
    }
    try {
      setLoadingSpotify(true);
      await redirectToSpotifyLogin(spotifyClientId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar con Spotify.');
      setLoadingSpotify(false);
    }
  };

  const handleConnectGoogle = async () => {
    setError(null);
    if (!googleClientId.trim()) {
      setError('Ingresá tu Google OAuth Client ID para conectar tu cuenta de YouTube.');
      return;
    }
    try {
      setLoadingGoogle(true);
      saveGoogleClientId(googleClientId);
      await connectYouTubeGoogle(googleClientId);
      await getMyYouTubeProfile().catch(() => null);
      onYouTubeChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar con Google/YouTube.');
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleSaveYtKey = () => {
    setError(null);
    saveYouTubeApiKey(ytApiKey);
    onYouTubeChanged();
    setSavedKeyNotice(true);
    setTimeout(() => setSavedKeyNotice(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-[#181818] border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[#1DB954]" />
            <div>
              <h2 className="text-lg font-bold text-white leading-tight">
                Configuración de Usuario
              </h2>
              <p className="text-xs text-[#B3B3B3]">
                Elegí qué plataformas usar en tus estaciones (Spotify, YouTube o ambas)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Cerrar configuración"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-lg bg-red-500/15 border border-red-500/40 px-4 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          {/* Tarjeta Spotify */}
          <div className="rounded-xl bg-[#202020] border border-white/10 p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center font-black text-sm">
                  S
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-white">Spotify</h3>
                    {spotifyAuthenticated ? (
                      <span className="rounded-full bg-[#1DB954]/20 text-[#1ED760] text-[10px] font-bold px-2 py-0.5">
                        Conectado{spotifyUser?.display_name ? ` · ${spotifyUser.display_name}` : ''}
                      </span>
                    ) : (
                      <span className="rounded-full bg-white/10 text-[#B3B3B3] text-[10px] font-semibold px-2 py-0.5">
                        Sin conectar
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#B3B3B3]">
                    Playlists musicales, podcasts y Spotify Connect (requiere Premium)
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.providers.spotify}
                onClick={() => toggleProvider('spotify')}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition cursor-pointer ${
                  settings.providers.spotify ? 'bg-[#1DB954]' : 'bg-[#404040]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    settings.providers.spotify ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {settings.providers.spotify && (
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-semibold uppercase text-[#B3B3B3]">
                      Spotify Client ID
                    </label>
                    <a
                      href="https://developer.spotify.com/dashboard"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-[#1DB954] hover:text-[#1ED760] hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      Obtener en Spotify <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <input
                    type="text"
                    value={spotifyClientId}
                    onChange={(e) => setSpotifyClientId(e.target.value)}
                    disabled={Boolean(envSpotifyId)}
                    placeholder="Ej: 4a1b2c3d4e5f..."
                    className="w-full rounded-lg bg-[#141414] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#1DB954]"
                  />
                </div>

                <div className="flex items-center gap-2 bg-black/40 rounded-lg px-3 py-1.5 border border-white/5 text-[11px]">
                  <span className="text-[#B3B3B3] shrink-0">Redirect URI:</span>
                  <code className="text-white flex-1 truncate">{redirectUri}</code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(redirectUri, 'redirect')}
                    className="text-[#1DB954] hover:text-[#1ED760] flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedRedirect ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedRedirect ? 'Copiado' : 'Copiar'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConnectSpotify()}
                    disabled={loadingSpotify}
                    className="rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold px-4 py-2 transition cursor-pointer disabled:opacity-60"
                  >
                    {loadingSpotify
                      ? 'Redirigiendo...'
                      : spotifyAuthenticated
                        ? 'Reconectar Spotify'
                        : 'Conectar con Spotify'}
                  </button>
                  {spotifyAuthenticated && (
                    <button
                      type="button"
                      onClick={onSpotifyLogout}
                      className="rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold px-4 py-2 flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Desconectar Spotify
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Tarjeta YouTube */}
          <div className="rounded-xl bg-[#202020] border border-white/10 p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center">
                  <Youtube className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-white">YouTube (Solo Audio)</h3>
                    {youtubeOAuthConnected && (
                      <span className="rounded-full bg-red-500/20 text-red-300 text-[10px] font-bold px-2 py-0.5">
                        Google conectado{youtubeProfile?.title ? ` · ${youtubeProfile.title}` : ''}
                      </span>
                    )}
                    {youtubeApiKeySet && (
                      <span className="rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold px-2 py-0.5">
                        API Key activa
                      </span>
                    )}
                    {!youtubeOAuthConnected && !youtubeApiKeySet && (
                      <span className="rounded-full bg-white/10 text-[#B3B3B3] text-[10px] font-semibold px-2 py-0.5">
                        Sin configurar
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#B3B3B3]">
                    Playlists musicales, canales y podcasts de YouTube en segundo plano sin video
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.providers.youtube}
                onClick={() => toggleProvider('youtube')}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition cursor-pointer ${
                  settings.providers.youtube ? 'bg-red-500' : 'bg-[#404040]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    settings.providers.youtube ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {settings.providers.youtube && (
              <div className="pt-3 border-t border-white/10 space-y-4">
                {/* Google OAuth */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[11px] font-semibold uppercase text-[#B3B3B3]">
                      Google OAuth Client ID (para "Mis playlists" y "Mis suscripciones")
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
                      placeholder="Ej: 1234567890-abc.apps.googleusercontent.com"
                      className="flex-1 rounded-lg bg-[#141414] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-400"
                    />
                    {youtubeOAuthConnected ? (
                      <button
                        type="button"
                        onClick={() => {
                          disconnectYouTubeGoogle();
                          onYouTubeChanged();
                        }}
                        className="rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Desconectar Google
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleConnectGoogle()}
                        disabled={loadingGoogle}
                        className="rounded-full bg-red-500 hover:bg-red-400 text-white text-xs font-bold px-4 py-2 transition cursor-pointer disabled:opacity-60 shrink-0"
                      >
                        {loadingGoogle ? 'Conectando...' : 'Conectar con Google'}
                      </button>
                    )}
                  </div>
                </div>

                {/* API Key */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[11px] font-semibold uppercase text-[#B3B3B3]">
                      YouTube Data API v3 Key (búsquedas públicas y URLs)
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
                        className="w-full rounded-lg bg-[#141414] border border-white/10 pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-red-400"
                      />
                    </div>
                    {!envYtApiKey && (
                      <button
                        type="button"
                        onClick={handleSaveYtKey}
                        className="rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-4 py-2 transition cursor-pointer shrink-0"
                      >
                        {savedKeyNotice ? '✓ Guardada' : 'Guardar API Key'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Guía rápida */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowYtGuide((v) => !v)}
                    className="text-xs text-[#B3B3B3] hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    {showYtGuide ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    ¿Cómo obtengo el Client ID o API Key en Google Cloud?
                  </button>

                  {showYtGuide && (
                    <div className="mt-2 rounded-lg bg-black/40 border border-white/10 p-3 text-[11px] text-[#B3B3B3] space-y-1.5 leading-relaxed">
                      <p>
                        1. Creá un proyecto en{' '}
                        <a
                          href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                          target="_blank"
                          rel="noreferrer"
                          className="text-red-400 hover:underline inline-flex items-center gap-0.5"
                        >
                          Google Cloud Console <ExternalLink className="w-3 h-3" />
                        </a>{' '}
                        y habilitá <strong>YouTube Data API v3</strong>.
                      </p>
                      <p>
                        2. En{' '}
                        <a
                          href="https://console.cloud.google.com/apis/credentials"
                          target="_blank"
                          rel="noreferrer"
                          className="text-red-400 hover:underline inline-flex items-center gap-0.5 font-semibold"
                        >
                          Credenciales <ExternalLink className="w-3 h-3" />
                        </a>
                        , creá una <strong>API Key</strong> y/o un{' '}
                        <strong>ID de cliente OAuth (Aplicación web)</strong>.
                      </p>
                      <div className="flex items-center gap-2 bg-black/60 rounded px-2.5 py-1 border border-white/10">
                        <span className="shrink-0">Origen JavaScript autorizado:</span>
                        <code className="text-white flex-1 truncate">{originUri}</code>
                        <button
                          type="button"
                          onClick={() => void handleCopy(originUri, 'origin')}
                          className="text-red-400 hover:text-red-300 flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {copiedOrigin ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedOrigin ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <p className="text-[11px] text-[#727272]">
            Nota: Si desactivás una plataforma, tus estaciones guardadas se conservan intactas para cuando vuelvas a activarla.
          </p>
        </div>

        <div className="px-6 py-3.5 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white text-black font-bold px-6 py-2 text-xs hover:scale-105 transition cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};
