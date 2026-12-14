import type { Paged } from '@/data/music/api';
import type { BrowsePage, LibraryShuffleTarget, Track } from '@/data/music/types';
import { asEntry, type QueueEntry, type QueueSource } from './timeline';

export type LibraryPage = Paged<Track[]>;

export function libraryTrackPage(page: Paged<BrowsePage>): LibraryPage {
  return {
    data: page.data.tracks,
    next: page.next ? async () => libraryTrackPage(await page.next!()) : null,
  };
}

/** First page for server shuffle, or the complete catalogue for a local fallback. */
export async function shuffledLibraryPage(
  target: LibraryShuffleTarget | undefined,
  preferAudio: boolean,
  current: () => boolean,
): Promise<{ page: LibraryPage; serverShuffled: boolean }> {
  const { fetchLibrary, fetchLibraryShuffle } = await import('@/data/music/api');
  if (target) {
    const page = await fetchLibraryShuffle(target, preferAudio).catch(() => null);
    if (page?.data.length) return { page, serverShuffled: true };
  }
  let page = libraryTrackPage(await fetchLibrary('songs'));
  const data = [...page.data];
  while (page.next && current()) {
    page = await page.next();
    data.push(...page.data);
  }
  return { page: { data, next: null }, serverShuffled: false };
}

/** Locate the song already playing in the library's normal order. */
export async function orderedLibraryPage(
  ids: ReadonlySet<string>,
  current: () => boolean,
): Promise<LibraryPage> {
  const { fetchLibrary } = await import('@/data/music/api');
  const first = libraryTrackPage(await fetchLibrary('songs'));
  let page = first;
  while (current()) {
    const index = page.data.findIndex((track) => ids.has(track.videoId));
    if (index >= 0) return { data: page.data.slice(index + 1), next: page.next };
    if (!page.next) break;
    page = await page.next();
  }
  return first;
}

export function appendLibraryEntries(
  queue: readonly QueueEntry[],
  tracks: readonly Track[],
  source: QueueSource,
  seen: Set<string>,
): QueueEntry[] {
  const fresh: QueueEntry[] = [];
  for (const track of tracks) {
    if (seen.has(track.videoId)) continue;
    seen.add(track.videoId);
    fresh.push(asEntry(track, 'context', source));
  }
  const radio = queue.findIndex((entry) => entry.tier === 'autoplay');
  return radio < 0 ? [...queue, ...fresh] : [...queue.slice(0, radio), ...fresh, ...queue.slice(radio)];
}
