import type { SpotifyTrack } from '../spotify/types';

export interface StationShowRef {
  id: string;
  name: string;
  image?: string;
}

export interface RadioStation {
  id: string;
  name: string;
  frequency: string;
  playlistId: string;
  playlistName: string;
  playlistImage?: string;
  shows: StationShowRef[];
  songsBetweenSegments: number;
  songsBetweenPodcasts: number;
  songsPerBlock?: number;
  podcastBlockMinutes: number;
  preferChapters: boolean;
  shufflePlaylist: boolean;
  createdAt: number;
}

export interface EpisodeChapter {
  title: string;
  startMs: number;
  endMs: number;
}

export type CutReason = 'chapter' | 'timer' | 'episode_end';

export interface CutPoint {
  cutAtMs: number;
  reason: CutReason;
  currentChapterTitle: string | null;
  nextChapterTitle: string | null;
}

export interface ActiveEpisodeState {
  episodeId: string;
  showId: string;
  showName: string;
  title: string;
  uri: string;
  image?: string;
  durationMs: number;
  positionMs: number;
  releaseDate: string;
  chapters: EpisodeChapter[];
}

export interface StationProgress {
  activeEpisode: ActiveEpisodeState | null;
  completedEpisodeIds: string[];
  recentTrackUris: string[];
}

export type RadioMode = 'IDLE' | 'PLAYING_MUSIC' | 'PLAYING_PODCAST' | 'PAUSED' | 'ERROR';

export interface EpisodeCandidate {
  episodeId: string;
  showId: string;
  showName: string;
  title: string;
  uri: string;
  image?: string;
  durationMs: number;
  initialPositionMs: number;
  releaseDate: string;
  description: string;
  isInProgress: boolean;
}

export interface EpisodeSegment {
  index: number;
  total: number;
  title: string;
  startMs: number;
  endMs: number;
  cutReason: CutReason;
}

export type RundownDisplayMode = 'keep_played' | 'shift_played';

export type RundownItem =
  | {
      kind: 'music';
      key: string;
      blockReason: 'intro' | 'between_segments' | 'between_podcasts';
      isCurrent: boolean;
      isPlayed?: boolean;
      track: SpotifyTrack | null;
      label: string;
      subtitle: string;
      image?: string;
      durationMs?: number;
    }
  | {
      kind: 'podcast_segment';
      key: string;
      isCurrent: boolean;
      isPlayed?: boolean;
      episode: EpisodeCandidate;
      segment: EpisodeSegment;
    };
