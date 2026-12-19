import type { RadioStation, StationProgress } from '../types/radio';

const STATIONS_KEY = 'spotifyfm_stations_v1';
const PROGRESS_KEY = 'spotifyfm_progress_v1';
const SELECTED_STATION_KEY = 'spotifyfm_selected_station_v1';
const SELECTED_DEVICE_KEY = 'spotifyfm_selected_device_v1';

export const EMPTY_PROGRESS: StationProgress = {
  activeEpisode: null,
  completedEpisodeIds: [],
  recentTrackUris: [],
};

export function normalizeStation(s: RadioStation): RadioStation {
  const betweenPodcasts = s.songsBetweenPodcasts ?? s.songsPerBlock ?? 2;
  const betweenSegments = s.songsBetweenSegments ?? 1;
  return {
    ...s,
    musicProvider: s.musicProvider ?? 'spotify',
    shows: Array.isArray(s.shows)
      ? s.shows.map((sh) => ({
          ...sh,
          provider: sh.provider ?? 'spotify',
          sourceKind: sh.sourceKind ?? (sh.provider === 'youtube' ? 'channel' : 'show'),
        }))
      : [],
    songsBetweenSegments: Math.max(1, betweenSegments),
    songsBetweenPodcasts: Math.max(1, betweenPodcasts),
    songsPerBlock: betweenPodcasts,
    shufflePodcasts: Boolean(s.shufflePodcasts),
  };
}

export function loadStations(): RadioStation[] {
  try {
    const raw = localStorage.getItem(STATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RadioStation[];
    return Array.isArray(parsed) ? parsed.map(normalizeStation) : [];
  } catch {
    return [];
  }
}

export function saveStations(stations: RadioStation[]): void {
  localStorage.setItem(STATIONS_KEY, JSON.stringify(stations));
}

export function loadAllProgress(): Record<string, StationProgress> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StationProgress>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getStationProgress(stationId: string): StationProgress {
  const all = loadAllProgress();
  return all[stationId] ?? { ...EMPTY_PROGRESS };
}

export function saveStationProgress(stationId: string, progress: StationProgress): void {
  const all = loadAllProgress();
  all[stationId] = {
    activeEpisode: progress.activeEpisode,
    completedEpisodeIds: progress.completedEpisodeIds.slice(-300),
    recentTrackUris: progress.recentTrackUris.slice(-200),
  };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
}

export function deleteStationProgress(stationId: string): void {
  const all = loadAllProgress();
  delete all[stationId];
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
}

export function loadSelectedStationId(): string | null {
  return localStorage.getItem(SELECTED_STATION_KEY);
}

export function saveSelectedStationId(stationId: string | null): void {
  if (stationId) {
    localStorage.setItem(SELECTED_STATION_KEY, stationId);
  } else {
    localStorage.removeItem(SELECTED_STATION_KEY);
  }
}

export function loadSelectedDeviceId(): string | null {
  return localStorage.getItem(SELECTED_DEVICE_KEY);
}

export function saveSelectedDeviceId(deviceId: string | null): void {
  if (deviceId) {
    localStorage.setItem(SELECTED_DEVICE_KEY, deviceId);
  } else {
    localStorage.removeItem(SELECTED_DEVICE_KEY);
  }
}

interface ExportPayload {
  version: 1;
  exportedAt: string;
  stations: RadioStation[];
}

export function exportStationsJson(stations: RadioStation[]): string {
  const payload: ExportPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    stations,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedStationsJson(rawJson: string): RadioStation[] {
  const parsed = JSON.parse(rawJson) as Partial<ExportPayload> | RadioStation[];
  const list = Array.isArray(parsed) ? parsed : parsed.stations;
  if (!Array.isArray(list)) {
    throw new Error('El archivo no contiene una lista válida de estaciones.');
  }

  return list
    .filter(
      (s): s is RadioStation =>
        Boolean(s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.playlistId === 'string')
    )
    .map(normalizeStation);
}

const UNEMBEDDABLE_URIS_KEY = 'spotifyfm_yt_unembeddable_v1';

export function loadUnembeddableUris(): string[] {
  try {
    const raw = localStorage.getItem(UNEMBEDDABLE_URIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function addUnembeddableUri(uri: string): string[] {
  const existing = loadUnembeddableUris();
  if (existing.includes(uri)) return existing;
  const next = [...existing, uri].slice(-500);
  try {
    localStorage.setItem(UNEMBEDDABLE_URIS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
