import { describe, expect, it } from 'vitest';
import type { SpotifyEpisode, SpotifyTrack } from '../spotify/types';
import type { RadioStation, StationProgress } from '../types/radio';
import {
  buildRadioRundown,
  pickMusicBlock,
  pickNextEpisode,
  type ShowWithEpisodes,
} from './radioScheduler';

function makeTrack(id: string): SpotifyTrack {
  return {
    type: 'track',
    id,
    uri: `spotify:track:${id}`,
    name: `Track ${id}`,
    duration_ms: 180_000,
    artists: [{ id: 'a1', name: 'Artist' }],
    album: { id: 'al1', name: 'Album', images: [] },
  };
}

function makeEpisode(
  id: string,
  releaseDate: string,
  opts: { fullyPlayed?: boolean; resumeMs?: number } = {}
): SpotifyEpisode {
  return {
    type: 'episode',
    id,
    uri: `spotify:episode:${id}`,
    name: `Episode ${id}`,
    description: '00:00 Intro\n10:00 Tema',
    duration_ms: 1_800_000,
    release_date: releaseDate,
    images: [],
    resume_point: {
      fully_played: opts.fullyPlayed ?? false,
      resume_position_ms: opts.resumeMs ?? 0,
    },
  };
}

describe('pickMusicBlock', () => {
  it('evita repetir canciones recientes hasta agotar la playlist', () => {
    const tracks = [makeTrack('1'), makeTrack('2'), makeTrack('3'), makeTrack('4')];
    const first = pickMusicBlock(tracks, 2, [], false);
    expect(first.tracks.map((t) => t.id)).toEqual(['1', '2']);

    const second = pickMusicBlock(tracks, 2, first.updatedRecentUris, false);
    expect(second.tracks.map((t) => t.id)).toEqual(['3', '4']);
  });

  it('reinicia el ciclo cuando ya sonaron todas las canciones', () => {
    const tracks = [makeTrack('1'), makeTrack('2'), makeTrack('3')];
    const res = pickMusicBlock(tracks, 2, ['spotify:track:1', 'spotify:track:2'], false);
    expect(res.tracks.map((t) => t.id)).toEqual(['3', '1']);
  });
});

describe('pickNextEpisode', () => {
  const shows: ShowWithEpisodes[] = [
    {
      showId: 's1',
      showName: 'Tech Podcast',
      episodes: [
        makeEpisode('ep-old', '2026-10-01'),
        makeEpisode('ep-played', '2026-12-10', { fullyPlayed: true }),
      ],
    },
    {
      showId: 's2',
      showName: 'News Podcast',
      episodes: [
        makeEpisode('ep-newest', '2026-12-12'),
        makeEpisode('ep-mid', '2026-11-20'),
      ],
    },
  ];

  it('prioriza el episodio más reciente no escuchado entre todos los podcasts', () => {
    const emptyProgress: StationProgress = {
      activeEpisode: null,
      completedEpisodeIds: [],
      recentTrackUris: [],
    };
    const next = pickNextEpisode(shows, emptyProgress);
    expect(next?.episodeId).toBe('ep-newest');
  });

  it('retoma el episodio activo en progreso antes de pasar a otro podcast', () => {
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-old',
        showId: 's1',
        showName: 'Tech Podcast',
        title: 'Episode ep-old',
        uri: 'spotify:episode:ep-old',
        durationMs: 1_800_000,
        positionMs: 420_000,
        releaseDate: '2026-10-01',
        chapters: [],
      },
      completedEpisodeIds: [],
      recentTrackUris: [],
    };
    const next = pickNextEpisode(shows, progress);
    expect(next?.episodeId).toBe('ep-old');
    expect(next?.initialPositionMs).toBe(420_000);
  });

  it('devuelve null cuando todos los episodios ya fueron completados', () => {
    const progress: StationProgress = {
      activeEpisode: null,
      completedEpisodeIds: ['ep-old', 'ep-newest', 'ep-mid'],
      recentTrackUris: [],
    };
    const next = pickNextEpisode(shows, progress);
    expect(next).toBeNull();
  });

  it('salta episodios cuyo resume_point está cerca del final (últimos 90s)', () => {
    const nearEndShow: ShowWithEpisodes[] = [
      {
        showId: 's3',
        showName: 'Lateral',
        episodes: [
          {
            ...makeEpisode('ep-outro', '2026-12-14', { resumeMs: 2_640_000 }),
            duration_ms: 2_685_000, // 44:00 / 44:45
          },
          {
            ...makeEpisode('ep-fresh', '2026-12-13', { resumeMs: 0 }),
            duration_ms: 2_685_000,
          },
        ],
      },
    ];
    const emptyProgress: StationProgress = {
      activeEpisode: null,
      completedEpisodeIds: [],
      recentTrackUris: [],
    };
    const next = pickNextEpisode(nearEndShow, emptyProgress);
    expect(next?.episodeId).toBe('ep-fresh');
    expect(next?.initialPositionMs).toBe(0);
  });
});

describe('buildRadioRundown', () => {
  it('intercala 1 canción entre segmentos de un podcast y 2 canciones entre podcasts distintos', () => {
    const station: RadioStation = {
      id: 'st-1',
      name: 'Better Me',
      frequency: '98.5 FM',
      playlistId: 'pl-1',
      playlistName: 'Espresso',
      shows: [{ id: 's1', name: 'Podcast 1' }],
      songsBetweenSegments: 1,
      songsBetweenPodcasts: 2,
      podcastBlockMinutes: 10,
      preferChapters: true,
      shufflePlaylist: true,
      createdAt: 1,
    };

    const tracks = [makeTrack('t1'), makeTrack('t2'), makeTrack('t3'), makeTrack('t4'), makeTrack('t5')];
    const rundown = buildRadioRundown({
      station,
      mode: 'IDLE',
      playlistTracks: tracks,
      currentMusicBlock: [],
      currentTrackIndex: 0,
      currentEpisode: null,
      upcomingEpisodes: [
        {
          episodeId: 'ep1',
          showId: 's1',
          showName: 'Podcast 1',
          title: 'Episodio 1',
          uri: 'spotify:episode:ep1',
          durationMs: 1_200_000,
          initialPositionMs: 0,
          releaseDate: '2026-12-10',
          description: '00:00 Parte A\n10:00 Parte B',
          isInProgress: false,
        },
        {
          episodeId: 'ep2',
          showId: 's1',
          showName: 'Podcast 1',
          title: 'Episodio 2',
          uri: 'spotify:episode:ep2',
          durationMs: 600_000,
          initialPositionMs: 0,
          releaseDate: '2026-12-09',
          description: '',
          isInProgress: false,
        },
      ],
      recentTrackUris: [],
    });

    // Esperado: 2 canciones intro -> Ep1 Seg 1 -> 1 canción entre segmentos -> Ep1 Seg 2 -> 2 canciones entre podcasts -> Ep2 Seg 1
    expect(rundown.map((item) => item.kind)).toEqual([
      'music',
      'music',
      'podcast_segment',
      'music',
      'podcast_segment',
      'music',
      'music',
      'podcast_segment',
    ]);
  });

  it('mantiene los temas ya reproducidos arriba en keep_played y los quita en shift_played', () => {
    const station: RadioStation = {
      id: 'st-2',
      name: 'Test FM',
      frequency: '101.1 FM',
      playlistId: 'pl-1',
      playlistName: 'Mix',
      shows: [],
      songsBetweenSegments: 1,
      songsBetweenPodcasts: 2,
      podcastBlockMinutes: 10,
      preferChapters: true,
      shufflePlaylist: false,
      createdAt: 1,
    };

    const block = [makeTrack('t1'), makeTrack('t2'), makeTrack('t3')];

    const keepRundown = buildRadioRundown({
      station,
      mode: 'PLAYING_MUSIC',
      playlistTracks: block,
      currentMusicBlock: block,
      currentTrackIndex: 1,
      currentEpisode: null,
      upcomingEpisodes: [],
      recentTrackUris: [],
      rundownMode: 'keep_played',
    });

    expect(keepRundown.slice(0, 3).map((r) => [r.isPlayed ?? false, r.isCurrent])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);

    const shiftRundown = buildRadioRundown({
      station,
      mode: 'PLAYING_MUSIC',
      playlistTracks: block,
      currentMusicBlock: block,
      currentTrackIndex: 1,
      currentEpisode: null,
      upcomingEpisodes: [],
      recentTrackUris: [],
      rundownMode: 'shift_played',
    });

    expect(shiftRundown.slice(0, 2).map((r) => [r.isPlayed ?? false, r.isCurrent])).toEqual([
      [false, true],
      [false, false],
    ]);
  });
});
