import { desktop } from '@/desktop';
import type { Track } from '@/data/music/types';

export const statsUpdateEvent = 'octet-listening-stats';

let track: Track | undefined;
let lastTick: { time: number; position: number } | undefined;
let played = 0;
let pending = 0;
let counted = false;

export function flushDesktopListening() {
  if (!track || !desktop?.stats || pending < 1) return;
  const threshold = Math.max(30_000, Math.min(240_000, (track.durationSec || 60) * 500));
  const play = !counted && played >= threshold;
  counted ||= play;
  desktop.stats.sample({
    id: track.videoId, title: track.title, artist: track.artists.map(({ name }) => name).join(', '),
    artistId: track.artists.length === 1 ? track.artists[0]?.id : undefined,
    album: track.album?.name, albumId: track.album?.id, art: track.thumbnail,
    ms: Math.floor(pending), play,
  });
  pending = 0;
  window.dispatchEvent(new Event(statsUpdateEvent));
}

export function interruptDesktopListening(endTrack = false) {
  flushDesktopListening();
  lastTick = undefined;
  if (endTrack) {
    track = undefined;
    played = 0;
    counted = false;
  }
}

export function sampleDesktopListening(current: Track, position: number) {
  if (!desktop?.stats) return;
  if (track?.videoId !== current.videoId) interruptDesktopListening(true);
  track = current;
  const now = performance.now();
  if (lastTick) {
    const elapsed = now - lastTick.time;
    const progress = position - lastTick.position;
    if (elapsed <= 5_000 && progress > 0 && progress <= elapsed / 500 + 0.2) {
      played += elapsed;
      pending += elapsed;
    }
  }
  lastTick = { time: now, position };
  if (pending >= 10_000) flushDesktopListening();
}
