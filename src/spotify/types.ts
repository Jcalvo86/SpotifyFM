export interface SpotifyImage {
  url: string;
  height?: number | null;
  width?: number | null;
}

export interface SpotifyUser {
  id: string;
  display_name: string | null;
  email?: string;
  images: SpotifyImage[];
  product?: string;
}

export interface SpotifyDevice {
  id: string | null;
  is_active: boolean;
  is_private_session: boolean;
  is_restricted: boolean;
  name: string;
  type: string;
  volume_percent: number | null;
}

export interface SpotifyPlaylist {
  id: string;
  name: string;
  description: string | null;
  images: SpotifyImage[] | null;
  owner: {
    display_name: string | null;
  } | null;
  tracks?: {
    total: number;
  } | null;
  items?: {
    total: number;
  } | null;
}

export interface SpotifyArtist {
  id: string;
  name: string;
}

export interface SpotifyAlbum {
  id: string;
  name: string;
  images: SpotifyImage[];
}

export interface SpotifyTrack {
  type: 'track';
  provider?: 'spotify' | 'youtube';
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  is_local?: boolean;
  is_playable?: boolean;
  artists: SpotifyArtist[];
  album: SpotifyAlbum;
}

export interface SpotifyShow {
  id: string;
  name: string;
  publisher: string;
  description: string;
  images: SpotifyImage[];
  total_episodes: number;
}

export interface SpotifyResumePoint {
  fully_played: boolean;
  resume_position_ms: number;
}

export interface SpotifyEpisode {
  type: 'episode';
  provider?: 'spotify' | 'youtube';
  id: string;
  uri: string;
  name: string;
  description: string;
  html_description?: string;
  duration_ms: number;
  release_date: string;
  images: SpotifyImage[];
  resume_point?: SpotifyResumePoint;
  show?: {
    id: string;
    name: string;
    publisher?: string;
    images?: SpotifyImage[];
  };
}

export type SpotifyPlayableItem = SpotifyTrack | SpotifyEpisode;

export interface SpotifyPlaybackState {
  device: SpotifyDevice | null;
  shuffle_state: boolean;
  repeat_state: 'off' | 'track' | 'context';
  timestamp: number;
  progress_ms: number | null;
  is_playing: boolean;
  currently_playing_type: 'track' | 'episode' | 'ad' | 'unknown';
  item: SpotifyPlayableItem | null;
}

export interface PagingObject<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  next: string | null;
}
