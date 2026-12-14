import { albumQuery, playlistQuery } from '@/data/music/queries';
import type { Paged } from '@/data/music/api';
import { queryClient } from '@/lib/queryClient';
import type { ArtistRef, MusicItem, Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';

/** A shelf or search item as a queue track. */
export function toTrack(item: Track | MusicItem, fallbackArtwork?: string | null): Track {
  if ('videoId' in item) return item.thumbnail || !fallbackArtwork ? item : { ...item, thumbnail: fallbackArtwork };
  return {
    videoId: item.id,
    title: item.title,
    artists: item.artists,
    album: item.album,
    durationSec: item.durationSec,
    explicit: item.explicit,
    thumbnail: item.thumbnail ?? fallbackArtwork ?? null,
    index: null,
    plays: null,
  };
}

/** One song on its own (Search, Home, a shelf): the queue is that song, then AutoPlay. */
export function playTrack(item: Track | MusicItem, fallbackArtwork?: string | null, source?: QueueSource) {
  const track = toTrack(item, fallbackArtwork);
  usePlayer.getState().playTrack(track, source ?? { title: track.title, type: 'other' });
}

export interface ListContext {
  source: QueueSource;
  /** Album artwork, for tracks that have none of their own. */
  fallbackArtwork?: string | null | undefined;
  /** The album's artists, for tracks credited to nobody. */
  fallbackArtists?: ArtistRef[] | undefined;
}

export function prepareList(tracks: Track[], { fallbackArtwork, fallbackArtists }: ListContext): Track[] {
  return tracks.filter((t) => !t.unavailable).map((t) => {
    const withArt = toTrack(t, fallbackArtwork);
    return withArt.artists.length || !fallbackArtists ? withArt : { ...withArt, artists: fallbackArtists };
  });
}

/** An album, playlist or list of songs, from [startIndex]: the list becomes the queue's context. */
export function playList(tracks: Track[], startIndex: number, context: ListContext) {
  usePlayer.getState().playTracks(prepareList(tracks, context), startIndex, context.source);
}

/** The header's Shuffle: shuffle on, and the list from a random track. */
export function shuffleList(tracks: Track[], context: ListContext) {
  const playable = tracks.filter((track) => !track.unavailable);
  if (!playable.length) return;
  const player = usePlayer.getState();
  if (!player.shuffle) player.toggleShuffle();
  player.playTracks(prepareList(playable, context), Math.floor(Math.random() * playable.length), context.source);
}

/** Follow a playlist's remaining pages only when an action needs the whole list. */
export async function completePlaylistTracks(
  pages: readonly { tracks: Track[]; next: Paged<Track[]>['next'] }[],
): Promise<Track[]> {
  const tracks = pages.flatMap((page) => page.tracks);
  let next = pages.at(-1)?.next;
  while (next) {
    const page = await next();
    tracks.push(...page.data);
    next = page.next;
  }
  return tracks;
}

/** Starts a collection directly from its artwork, preserving its queue source. */
export async function playCollection(item: MusicItem) {
  if (item.kind === 'album') {
    const album = await queryClient.fetchQuery(albumQuery(item.id));
    if (!album.tracks.some((track) => !track.unavailable)) throw new Error('No playable album tracks');
    playList(album.tracks, 0, {
      source: { id: item.id, title: item.title, type: 'album' },
      fallbackArtwork: album.thumbnail,
      fallbackArtists: album.artists,
    });
  } else if (item.kind === 'playlist') {
    const { pages } = await queryClient.fetchInfiniteQuery(playlistQuery(item.id));
    const tracks = await completePlaylistTracks(pages);
    if (!tracks.length) throw new Error('Empty playlist');
    playList(tracks, 0, { source: { id: item.id, title: item.title, type: 'playlist' } });
  }
}
