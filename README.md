# SpotifyFM — Tu Radio FM sobre Spotify

Aplicación web que convierte tu cuenta de **Spotify Premium** en una estación de radio FM personalizada: intercala tandas configurables de canciones de una playlist con los episodios más recientes de tus podcasts favoritos, cortando de forma natural entre capítulos (si el episodio incluye timestamps) o por tiempo para retomar exactamente donde quedó.

Incluye reproducción integrada directa en Chrome (vía **Spotify Web Playback SDK**) y un **Mini Reproductor Flotante estilo Winamp 2.x** (`Document Picture-in-Picture`) siempre visible sobre otras ventanas.

---

## Funciones principales

- **Multi-estación estilo dial FM**: creá y guardá distintas estaciones (ej. `98.5 FM — Mañana Noticias`) en tu navegador, con **Exportar / Importar JSON**.
- **Programación FM en vivo (Rundown)**: visualizá la cola intercalada de música y segmentos de podcast, con menú para elegir si el marcador `▶` avanza hacia abajo o si se quitan los ítems ya reproducidos de arriba.
- **Cortes naturales por capítulos o temporizador**: detecta marcas de tiempo (`00:00 Intro`, `12:30 Tema`) en la descripción del episodio para cortar entre temas; si no hay capítulos, usa bloques de minutos configurables y salta automáticamente episodios ya cercanos al final.
- **Reproducción directa en Chrome**: funciona sin necesidad de abrir la app de Spotify aparte mediante el dispositivo integrado `SpotifyFM (Chrome)`, o controlando cualquier dispositivo vía **Spotify Connect**.
- **Mini Reproductor Flotante Winamp (Document PiP)**: ventana flotante en Chrome/Edge con dígitos LED de 7 segmentos, visualizador de espectro/osciloscopio, barra de seek, volumen, playlist interactiva y controles de transporte.
- **PWA instalable**: instalable desde el navegador en escritorio y Android.

---

## Requisitos

Elegí desde la pantalla inicial o **Configuración (⚙️)** si querés usar **Spotify**, **YouTube** o **ambos**:

- **Spotify**: cuenta de **Spotify Premium** y un **Client ID** gratuito de [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
- **YouTube (Solo Audio)**: una **API Key** de YouTube Data API v3 y/o un **Google OAuth Client ID** desde [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com) (opcional para traer "Mis playlists" y "Mis suscripciones").

---

## Configuración local (1 sola vez)

1. Creá una app en [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. En **Redirect URIs**, agregá exactamente:
   ```text
   http://127.0.0.1:5173/callback
   ```
3. Copiá el **Client ID** (podés pegarlo en la pantalla de login al abrir la app, o definirlo en `.env.local` tomando `.env.example` como base):
   ```env
   VITE_SPOTIFY_CLIENT_ID=tu_client_id_aqui
   ```
4. Instalá dependencias y ejecutá en desarrollo:
   ```bash
   npm install
   npm run dev
   ```
5. Abrí `http://127.0.0.1:5173` en Chrome o Edge.

> **Autenticación segura:** La app usa **OAuth 2.0 con PKCE** directamente desde el navegador, sin `client_secret` ni servidor backend. Tu `Client ID` y tokens se guardan únicamente en el `localStorage` de tu navegador.

---

## Despliegue en Vercel y uso en Android

El repositorio incluye [`vercel.json`](vercel.json) con rewrites para que la ruta `/callback` resuelva correctamente como SPA.

1. Subí el repositorio a GitHub e importalo en [Vercel](https://vercel.com) (o ejecutá `vercel --prod`).
2. En tu app de **Spotify Developer Dashboard**, agregá la URL de producción en **Redirect URIs**:
   ```text
   https://tu-proyecto.vercel.app/callback
   ```
3. *(Opcional)* Configurá `VITE_SPOTIFY_CLIENT_ID` en las Environment Variables de Vercel.
4. **En Android:** abrí la URL de Vercel en Chrome y tocá **"Instalar app"** / **"Agregar a pantalla principal"**. Para reproducir audio en móvil, usá **Spotify Connect** seleccionando la app oficial de Spotify de tu teléfono.

---

## Scripts disponibles

- `npm run dev` — Inicia el servidor local en `http://127.0.0.1:5173`
- `npm run test` — Ejecuta los tests unitarios con Vitest
- `npm run typecheck` — Verifica tipos con TypeScript (`tsc --noEmit`)
- `npm run build` — Genera el build de producción en `dist/`
- `npm run preview` — Previsualiza el build de producción localmente

---

## Stack tecnológico

- **React 19** + **TypeScript** + **Vite**
- **Tailwind CSS v4**
- **Spotify Web API (OAuth PKCE)** + **Spotify Web Playback SDK**
- **Vitest** para tests unitarios
