import { describe, expect, it } from 'vitest';
import { libraryShuffleTarget } from '@/data/music/api';
import type { Track } from '@/data/music/types';
import { appendLibraryEntries, libraryTrackPage } from './libraryQueue';
import { asEntry, type QueueSource } from './timeline';

const track = (videoId: string): Track => ({
  videoId, title: videoId, artists: [], thumbnail: null, album: null,
  durationSec: 120, explicit: false, index: null, plays: null,
});
const source: QueueSource = { title: 'Songs', type: 'library', id: 'songs' };

describe('Songs library playback', () => {
  it('decodes the server shuffle endpoint using its badge and keeps its seed', () => {
    const row = (iconType: string) => ({
      musicResponsiveListItemRenderer: {
        thumbnail: { musicIconBadgeRenderer: { icon: { iconType } } },
        navigationEndpoint: { watchPlaylistEndpoint: { playlistId: 'library', videoId: 'seed', params: 'abc%3D' } },
      },
    });
    expect(libraryShuffleTarget([row('MUSIC_PLAY')])).toBeUndefined();
    expect(libraryShuffleTarget([row('MUSIC_PLAY'), row('MUSIC_SHUFFLE')])).toEqual({
      playlistId: 'library', videoId: 'seed', params: 'abc=',
    });
  });

  it('preserves the browse continuation without fetching it early', async () => {
    let calls = 0;
    const page = (id: string) => ({ title: 'Songs', shelves: [], grid: [], tracks: [track(id)] });
    const first = libraryTrackPage({
      data: page('first'),
      next: async () => {
        calls++;
        return { data: page('continued'), next: null };
      },
    });
    expect(calls).toBe(0);
    expect((await first.next!()).data.map((song) => song.videoId)).toEqual(['continued']);
    expect(calls).toBe(1);
  });

  it('adds new library tracks ahead of radio and preserves existing entries', () => {
    const seed = asEntry(track('first'), 'context', source);
    const manual = asEntry(track('manual'), 'user', null);
    const radio = asEntry(track('radio'), 'autoplay', null);
    const seen = new Set(['first']);
    const queue = appendLibraryEntries([seed, manual, radio], [track('first'), track('last'), track('last')], source, seen);
    expect(queue.map((entry) => entry.track.videoId)).toEqual(['first', 'manual', 'last', 'radio']);
    expect(queue[0]).toBe(seed);
    expect(queue[2]?.source).toBe(source);
    expect(seen.has('last')).toBe(true);
  });
});
