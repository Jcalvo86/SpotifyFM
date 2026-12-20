import { describe, expect, it } from 'vitest';
import { normalizeStation } from '../storage/stationsStore';
import type { RadioStation } from '../types/radio';
import {
  buildYouTubeVideoUri,
  extractYouTubeVideoIdFromUri,
  isYouTubeUri,
  MIN_YOUTUBE_PODCAST_DURATION_MS,
  parseIso8601DurationMs,
  parseYouTubeChannelInput,
  parseYouTubePlaylistId,
} from './types';

describe('YouTube utilities', () => {
  it('parses ISO 8601 durations correctly', () => {
    expect(parseIso8601DurationMs('PT1H23M45S')).toBe((3600 + 23 * 60 + 45) * 1000);
    expect(parseIso8601DurationMs('PT4M10S')).toBe((4 * 60 + 10) * 1000);
    expect(parseIso8601DurationMs('PT45S')).toBe(45_000);
    expect(parseIso8601DurationMs('P1DT2H')).toBe((24 + 2) * 3600 * 1000);
    expect(parseIso8601DurationMs('invalid')).toBe(0);
    expect(parseIso8601DurationMs('')).toBe(0);
  });

  it('keeps MIN_YOUTUBE_PODCAST_DURATION_MS at 3 minutes to filter Shorts', () => {
    expect(MIN_YOUTUBE_PODCAST_DURATION_MS).toBe(180_000);
    expect(parseIso8601DurationMs('PT59S')).toBeLessThan(MIN_YOUTUBE_PODCAST_DURATION_MS);
    expect(parseIso8601DurationMs('PT3M1S')).toBeGreaterThan(MIN_YOUTUBE_PODCAST_DURATION_MS);
  });

  it('extracts playlist IDs from URLs and raw IDs', () => {
    expect(
      parseYouTubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890abcdef')
    ).toBe('PL1234567890abcdef');
    expect(
      parseYouTubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdef123456')
    ).toBe('PLabcdef123456');
    expect(parseYouTubePlaylistId('PL1234567890abcdef')).toBe('PL1234567890abcdef');
    expect(parseYouTubePlaylistId('https://example.com/playlist?list=PL12345678')).toBeNull();
  });

  it('parses channel handles, channel IDs and playlist URLs', () => {
    expect(parseYouTubeChannelInput('https://www.youtube.com/@MKBHD')).toEqual({
      type: 'handle',
      value: 'MKBHD',
    });
    expect(parseYouTubeChannelInput('@LexFridman')).toEqual({
      type: 'handle',
      value: 'LexFridman',
    });
    expect(
      parseYouTubeChannelInput('https://www.youtube.com/channel/UCBcRF18a7Qf58cCRy5xuWwQ')
    ).toEqual({
      type: 'id',
      value: 'UCBcRF18a7Qf58cCRy5xuWwQ',
    });
    expect(parseYouTubeChannelInput('UCBcRF18a7Qf58cCRy5xuWwQ')).toEqual({
      type: 'id',
      value: 'UCBcRF18a7Qf58cCRy5xuWwQ',
    });
    expect(
      parseYouTubeChannelInput('https://www.youtube.com/playlist?list=PL1234567890abcdef')
    ).toEqual({
      type: 'playlist',
      value: 'PL1234567890abcdef',
    });
    expect(parseYouTubeChannelInput('PL1234567890abcdef')).toEqual({
      type: 'playlist',
      value: 'PL1234567890abcdef',
    });
  });

  it('builds and extracts YouTube video URIs', () => {
    const uri = buildYouTubeVideoUri('dQw4w9WgXcQ');
    expect(uri).toBe('youtube:video:dQw4w9WgXcQ');
    expect(isYouTubeUri(uri)).toBe(true);
    expect(isYouTubeUri('spotify:track:123')).toBe(false);
    expect(extractYouTubeVideoIdFromUri(uri)).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoIdFromUri('spotify:track:123')).toBeNull();
  });

  it('normalizes legacy Spotify stations with backwards-compatible defaults', () => {
    const legacy: RadioStation = {
      id: 'st-1',
      name: 'Retro FM',
      frequency: '99.1 FM',
      playlistId: 'pl-1',
      playlistName: 'Rock 90s',
      shows: [{ id: 'sh-1', name: 'Tech Talk' }],
      songsBetweenSegments: 1,
      songsBetweenPodcasts: 2,
      podcastBlockMinutes: 15,
      preferChapters: true,
      shufflePlaylist: true,
      createdAt: 1700000000000,
    };

    const normalized = normalizeStation(legacy);
    expect(normalized.musicProvider).toBe('spotify');
    expect(normalized.shows[0].provider).toBe('spotify');
    expect(normalized.shows[0].sourceKind).toBe('show');
  });
});
