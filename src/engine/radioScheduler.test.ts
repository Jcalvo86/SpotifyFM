import { describe, expect, it } from 'vitest';
import type { SpotifyEpisode, SpotifyTrack } from '../spotify/types';
import type { RadioStation, StationProgress } from '../types/radio';
import {
  buildCompletedEpisodes,
  buildEpisodeQueue,
  buildRadioRundown,
  candidateToActiveEpisode,
  findTrackIndexInBlock,
  pickMusicBlock,
  pickNextEpisode,
  restoreEpisodeInProgress,
  skipEpisodeInProgress,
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

  it('mantiene isCurrent cuando está en PAUSED usando lastActiveMode', () => {
    const station: RadioStation = {
      id: 'st-3',
      name: 'Pause FM',
      frequency: '99.9 FM',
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

    const block = [makeTrack('t1'), makeTrack('t2')];
    const pausedMusic = buildRadioRundown({
      station,
      mode: 'PAUSED',
      lastActiveMode: 'PLAYING_MUSIC',
      playlistTracks: block,
      currentMusicBlock: block,
      currentTrackIndex: 1,
      currentEpisode: null,
      upcomingEpisodes: [],
      recentTrackUris: [],
    });

    expect(pausedMusic.some((r) => r.kind === 'music' && r.isCurrent && r.track?.id === 't2')).toBe(true);

    const pausedPodcast = buildRadioRundown({
      station,
      mode: 'PAUSED',
      lastActiveMode: 'PLAYING_PODCAST',
      playlistTracks: block,
      currentMusicBlock: [],
      currentTrackIndex: 0,
      currentEpisode: {
        episodeId: 'ep-active',
        showId: 's1',
        showName: 'Show 1',
        title: 'Episodio activo',
        uri: 'spotify:episode:ep-active',
        durationMs: 1_200_000,
        positionMs: 120_000,
        releaseDate: '2026-12-10',
        chapters: [
          { title: 'Intro', startMs: 0, endMs: 600_000 },
          { title: 'Cierre', startMs: 600_000, endMs: 1_200_000 },
        ],
      },
      upcomingEpisodes: [],
      recentTrackUris: [],
    });

    expect(
      pausedPodcast.some((r) => r.kind === 'podcast_segment' && r.isCurrent && r.episode.episodeId === 'ep-active')
    ).toBe(true);
  });

  it('mantiene el episodio activo visible y marcado incluso en los últimos 5s o fuera del top 3', () => {
    const station: RadioStation = {
      id: 'st-4',
      name: 'Pod FM',
      frequency: '104.5 FM',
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

    const makeUpcoming = (id: string) => ({
      episodeId: id,
      showId: 's1',
      showName: 'Show',
      title: `Ep ${id}`,
      uri: `spotify:episode:${id}`,
      durationMs: 600_000,
      initialPositionMs: 0,
      releaseDate: '2026-12-10',
      description: '',
      isInProgress: false,
    });

    const rundown = buildRadioRundown({
      station,
      mode: 'PLAYING_PODCAST',
      playlistTracks: [],
      currentMusicBlock: [],
      currentTrackIndex: 0,
      currentEpisode: {
        episodeId: 'ep-4',
        showId: 's1',
        showName: 'Show',
        title: 'Ep ep-4',
        uri: 'spotify:episode:ep-4',
        durationMs: 600_000,
        positionMs: 597_000,
        releaseDate: '2026-12-01',
        chapters: [{ title: 'Final', startMs: 0, endMs: 600_000 }],
      },
      upcomingEpisodes: [
        makeUpcoming('ep-1'),
        makeUpcoming('ep-2'),
        makeUpcoming('ep-3'),
        makeUpcoming('ep-4'),
      ],
      recentTrackUris: [],
    });

    expect(
      rundown.some((r) => r.kind === 'podcast_segment' && r.isCurrent && r.episode.episodeId === 'ep-4')
    ).toBe(true);
  });

  it('conserva la numeración canónica y marca isCurrent en el segmento correspondiente cuando positionMs está en un segmento posterior', () => {
    const station: RadioStation = {
      id: 'st-5',
      name: 'Seg FM',
      frequency: '105.5 FM',
      playlistId: 'pl-1',
      playlistName: 'Mix',
      shows: [{ id: 's1', name: 'Show' }],
      songsBetweenSegments: 1,
      songsBetweenPodcasts: 2,
      podcastBlockMinutes: 12,
      preferChapters: false,
      shufflePlaylist: false,
      createdAt: 1,
    };

    const currentEpisode = {
      episodeId: 'ep-seg',
      showId: 's1',
      showName: 'Show',
      title: 'Episodio largo',
      uri: 'spotify:episode:ep-seg',
      durationMs: 2_160_000, // 36 min -> 3 segmentos de 12 min
      positionMs: 720_000, // inicio del segmento 2
      releaseDate: '2026-12-10',
      chapters: [],
    };

    const keepRundown = buildRadioRundown({
      station,
      mode: 'PLAYING_PODCAST',
      playlistTracks: [makeTrack('t1'), makeTrack('t2')],
      currentMusicBlock: [],
      currentTrackIndex: 0,
      currentEpisode,
      upcomingEpisodes: [],
      recentTrackUris: [],
      rundownMode: 'keep_played',
    });

    // Esperado en keep_played: Seg 1 (played), Música (played), Seg 2 (current), Música, Seg 3
    expect(keepRundown.map((r) => r.kind)).toEqual([
      'podcast_segment',
      'music',
      'podcast_segment',
      'music',
      'podcast_segment',
    ]);
    expect(keepRundown.map((r) => [r.isPlayed ?? false, r.isCurrent])).toEqual([
      [true, false],
      [true, false],
      [false, true],
      [false, false],
      [false, false],
    ]);
    const seg2 = keepRundown[2];
    expect(seg2.kind === 'podcast_segment' && seg2.segment.index).toBe(2);
    expect(seg2.kind === 'podcast_segment' && seg2.segment.total).toBe(3);

    const shiftRundown = buildRadioRundown({
      station,
      mode: 'PLAYING_PODCAST',
      playlistTracks: [makeTrack('t1'), makeTrack('t2')],
      currentMusicBlock: [],
      currentTrackIndex: 0,
      currentEpisode,
      upcomingEpisodes: [],
      recentTrackUris: [],
      rundownMode: 'shift_played',
    });

    const firstShift = shiftRundown[0];
    expect(firstShift.kind).toBe('podcast_segment');
    expect(firstShift.isCurrent).toBe(true);
    expect(firstShift.kind === 'podcast_segment' && firstShift.segment.index).toBe(2);
    expect(firstShift.kind === 'podcast_segment' && firstShift.segment.total).toBe(3);
  });
});

describe('pickNextEpisode y findTrackIndexInBlock', () => {
  it('preserva description y chapters al retomar un episodio activo', () => {
    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Tech Podcast',
        episodes: [makeEpisode('ep-1', '2026-12-10')],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-1',
        showId: 's1',
        showName: 'Tech Podcast',
        title: 'Episode ep-1',
        uri: 'spotify:episode:ep-1',
        durationMs: 1_800_000,
        positionMs: 300_000,
        releaseDate: '2026-12-10',
        chapters: [{ title: 'Intro', startMs: 0, endMs: 600_000 }],
      },
      completedEpisodeIds: [],
      recentTrackUris: [],
    };

    const next = pickNextEpisode(shows, progress);
    expect(next).not.toBeNull();
    expect(next?.description).toContain('00:00 Intro');
    const active = candidateToActiveEpisode(next!);
    expect(active.chapters.length).toBe(2);
  });

  it('encuentra la canción en el bloque por uri, id o nombre+artista (track relink)', () => {
    const block = [makeTrack('t1'), makeTrack('t2')];
    expect(findTrackIndexInBlock(block, makeTrack('t2'))).toBe(1);

    const relinked: SpotifyTrack = {
      ...makeTrack('relinked-id'),
      uri: 'spotify:track:relinked-uri',
      name: 'Track t2',
      artists: [{ id: 'a1', name: 'Artist' }],
    };
    expect(findTrackIndexInBlock(block, relinked)).toBe(1);
    expect(findTrackIndexInBlock(block, null)).toBe(-1);
  });
});

describe('skipEpisodeInProgress', () => {
  it('limpia activeEpisode y agrega episodeId a completedEpisodeIds sin duplicados', () => {
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-1',
        showId: 's1',
        showName: 'Tech Podcast',
        title: 'Episode ep-1',
        uri: 'spotify:episode:ep-1',
        durationMs: 1_800_000,
        positionMs: 300_000,
        releaseDate: '2026-12-10',
        chapters: [],
      },
      completedEpisodeIds: ['ep-0'],
      recentTrackUris: ['spotify:track:t1'],
    };

    const next = skipEpisodeInProgress(progress, 'ep-1');
    expect(next.activeEpisode).toBeNull();
    expect(next.completedEpisodeIds).toEqual(['ep-0', 'ep-1']);
    expect(next.recentTrackUris).toEqual(['spotify:track:t1']);

    const repeated = skipEpisodeInProgress(next, 'ep-1');
    expect(repeated.completedEpisodeIds).toEqual(['ep-0', 'ep-1']);
  });

  it('salta todos los segmentos restantes del episodio y selecciona el próximo episodio nuevo', () => {
    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Tech Podcast',
        episodes: [
          makeEpisode('ep-skip', '2026-12-12'),
          makeEpisode('ep-next', '2026-12-11'),
        ],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-skip',
        showId: 's1',
        showName: 'Tech Podcast',
        title: 'Episode ep-skip',
        uri: 'spotify:episode:ep-skip',
        durationMs: 1_800_000,
        positionMs: 120_000,
        releaseDate: '2026-12-12',
        chapters: [
          { title: 'Intro', startMs: 0, endMs: 600_000 },
          { title: 'Tema', startMs: 600_000, endMs: 1_800_000 },
        ],
      },
      completedEpisodeIds: [],
      recentTrackUris: [],
    };

    const nextProgress = skipEpisodeInProgress(progress, 'ep-skip');
    const nextEp = pickNextEpisode(shows, nextProgress);
    expect(nextEp?.episodeId).toBe('ep-next');
  });

  it('arma el rundown en PLAYING_MUSIC con la tanda musical seguida del nuevo episodio sin segmentos del saltado', () => {
    const station: RadioStation = {
      id: 'st-skip',
      name: 'Skip FM',
      frequency: '100.5 FM',
      playlistId: 'pl-1',
      playlistName: 'Mix',
      shows: [{ id: 's1', name: 'Tech Podcast' }],
      songsBetweenSegments: 1,
      songsBetweenPodcasts: 2,
      podcastBlockMinutes: 10,
      preferChapters: true,
      shufflePlaylist: false,
      createdAt: 1,
    };

    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Tech Podcast',
        episodes: [
          makeEpisode('ep-skip', '2026-12-12'),
          makeEpisode('ep-next', '2026-12-11'),
        ],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-skip',
        showId: 's1',
        showName: 'Tech Podcast',
        title: 'Episode ep-skip',
        uri: 'spotify:episode:ep-skip',
        durationMs: 1_800_000,
        positionMs: 120_000,
        releaseDate: '2026-12-12',
        chapters: [
          { title: 'Intro', startMs: 0, endMs: 600_000 },
          { title: 'Tema', startMs: 600_000, endMs: 1_800_000 },
        ],
      },
      completedEpisodeIds: [],
      recentTrackUris: [],
    };

    const nextProgress = skipEpisodeInProgress(progress, 'ep-skip');
    const upcomingEpisodes = buildEpisodeQueue(shows, nextProgress);
    const musicBlock = [makeTrack('t1'), makeTrack('t2')];

    const rundown = buildRadioRundown({
      station,
      mode: 'PLAYING_MUSIC',
      playlistTracks: musicBlock,
      currentMusicBlock: musicBlock,
      currentTrackIndex: 0,
      currentEpisode: null,
      upcomingEpisodes,
      recentTrackUris: [],
    });

    expect(rundown.slice(0, 2).map((r) => r.kind)).toEqual(['music', 'music']);
    const podcastItems = rundown.filter((r) => r.kind === 'podcast_segment');
    expect(podcastItems.length).toBeGreaterThan(0);
    expect(podcastItems.every((r) => r.episode.episodeId === 'ep-next')).toBe(true);
    expect(podcastItems.some((r) => r.episode.episodeId === 'ep-skip')).toBe(false);
  });

  it('mantiene el episodio activo primero aunque shufflePodcasts esté activo', () => {
    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Show 1',
        episodes: [
          makeEpisode('ep-1', '2026-12-10'),
          makeEpisode('ep-2', '2026-12-11'),
          makeEpisode('ep-3', '2026-12-12'),
        ],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: {
        episodeId: 'ep-1',
        showId: 's1',
        showName: 'Show 1',
        title: 'Episode ep-1',
        uri: 'spotify:episode:ep-1',
        durationMs: 1_800_000,
        positionMs: 240_000,
        releaseDate: '2026-12-10',
        chapters: [],
      },
      completedEpisodeIds: [],
      recentTrackUris: [],
    };

    const queue = buildEpisodeQueue(shows, progress, { shufflePodcasts: true });
    expect(queue.map((e) => e.episodeId).sort()).toEqual(['ep-1', 'ep-2', 'ep-3']);
    expect(queue[0].episodeId).toBe('ep-1');

    const picked = pickNextEpisode(shows, progress, { shufflePodcasts: true });
    expect(picked?.episodeId).toBe('ep-1');
    expect(picked?.initialPositionMs).toBe(240_000);
  });

  it('buildCompletedEpisodes ordena del más reciente completado/saltado hacia atrás y restoreEpisodeInProgress lo restaura', () => {
    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Show 1',
        episodes: [
          makeEpisode('ep-1', '2026-12-10'),
          makeEpisode('ep-2', '2026-12-11'),
          makeEpisode('ep-3', '2026-12-12'),
        ],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: null,
      completedEpisodeIds: ['ep-1', 'ep-3'],
      recentTrackUris: [],
    };

    const completed = buildCompletedEpisodes(shows, progress);
    expect(completed.map((e) => e.episodeId)).toEqual(['ep-3', 'ep-1']);

    const restored = restoreEpisodeInProgress(progress, 'ep-3', {
      episodeId: 'ep-3',
      showId: 's1',
      showName: 'Show 1',
      title: 'Episode ep-3',
      uri: 'spotify:episode:ep-3',
      durationMs: 1_800_000,
      positionMs: 60_000,
      releaseDate: '2026-12-12',
      chapters: [],
    });
    expect(restored.completedEpisodeIds).toEqual(['ep-1']);
    expect(restored.activeEpisode?.episodeId).toBe('ep-3');
    expect(restored.activeEpisode?.positionMs).toBe(60_000);
  });

  it('pickNextEpisode respeta preferredNextEpisode cuando no hay activeEpisode', () => {
    const shows: ShowWithEpisodes[] = [
      {
        showId: 's1',
        showName: 'Show 1',
        episodes: [makeEpisode('ep-1', '2026-12-10'), makeEpisode('ep-2', '2026-12-12')],
      },
    ];
    const progress: StationProgress = {
      activeEpisode: null,
      completedEpisodeIds: [],
      recentTrackUris: [],
    };
    const queue = buildEpisodeQueue(shows, progress);
    const preferred = queue.find((e) => e.episodeId === 'ep-1')!;
    const picked = pickNextEpisode(shows, progress, {
      shufflePodcasts: true,
      preferredNextEpisode: preferred,
    });
    expect(picked?.episodeId).toBe('ep-1');
  });
});
