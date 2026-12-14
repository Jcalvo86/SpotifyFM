import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Radio, ShieldCheck } from 'lucide-react';
import { getClientId, getEnvClientId, getRedirectUri, redirectToSpotifyLogin } from '../spotify/auth';

interface LoginScreenProps {
  initialError?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ initialError }) => {
  const envClientId = getEnvClientId();
  const [clientId, setClientId] = useState<string>(() => getClientId());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [loading, setLoading] = useState(false);

  const redirectUri = getRedirectUri();

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback silencioso
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!clientId.trim()) {
      setError('Pegá tu Client ID de Spotify Developer Dashboard para continuar.');
      return;
    }
    try {
      setLoading(true);
      await redirectToSpotifyLogin(clientId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la conexión.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#1a2e22] via-[#121212] to-black flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#121212] border border-white/10 shadow-2xl p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-12 w-12 rounded-full bg-[#1DB954] flex items-center justify-center text-black shadow-lg">
            <Radio className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">SpotifyFM</h1>
            <p className="text-sm text-[#B3B3B3]">
              Tu radio FM personalizada mezclando playlists y podcasts en vivo
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-lg bg-red-500/15 border border-red-500/40 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}

        <div className="mb-6 rounded-xl bg-[#181818] border border-white/5 p-4 space-y-3 text-xs sm:text-sm text-[#B3B3B3]">
          <p className="font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1DB954]" />
            Configuración rápida (1 sola vez)
          </p>
          <ol className="list-decimal list-inside space-y-2 leading-relaxed">
            <li>
              Creá una app gratuita en{' '}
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
              En <strong>Redirect URIs</strong>, agregá exactamente:
              <div className="mt-1.5 flex items-center gap-2 bg-black/60 rounded-lg px-3 py-2 border border-white/10">
                <code className="text-xs text-white flex-1 truncate">{redirectUri}</code>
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
            <li>Copiá el <strong>Client ID</strong> de tu app y pegalo abajo.</li>
          </ol>
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          <div>
            <label htmlFor="client-id" className="block text-xs font-semibold uppercase tracking-wider text-[#B3B3B3] mb-2">
              Spotify Client ID
            </label>
            <input
              id="client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              disabled={Boolean(envClientId)}
              placeholder="Ej: 4a1b2c3d4e5f67890abcdef123456789"
              className="w-full rounded-lg bg-[#242424] border border-white/10 px-4 py-3 text-sm text-white placeholder-[#727272] focus:outline-none focus:border-[#1DB954] transition"
            />
            {envClientId && (
              <p className="mt-1.5 text-xs text-[#1DB954]">
                Cargado automáticamente desde tu variable VITE_SPOTIFY_CLIENT_ID.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[#1DB954] hover:bg-[#1ED760] active:scale-[0.99] text-black font-bold py-3.5 px-6 transition cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Redirigiendo a Spotify...' : 'Conectar con Spotify'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-[#727272]">
          Requiere Spotify Premium para controlar la reproducción en vivo vía Spotify Connect.
        </p>
      </div>
    </div>
  );
};
