import { useRef } from 'react';
import { toast } from '@/state/toast';
import { CollectionMenu } from './CollectionMenu';
import { PrefetchLink } from '@/components/PrefetchLink';
import { PauseIcon, PlayIcon } from '@/components/icons/Transport';
import type { MusicItem } from '@/data/music/types';
import { usePlayer } from '@/state/player';
import { Artwork } from './Artwork';
import { ExplicitBadge } from './ExplicitBadge';
import { artistHref, hrefFor } from './links';
import { playCollection, playTrack, toTrack } from './play';
import { isMusicItemCurrent, isTrackRowCurrent } from './nowPlayingMatch';
import { PlayingIndicator } from './PlayingIndicator';
import { LikedMark } from './FavoriteButton';
import { TrackMenu } from './TrackMenu';

const isPlayable = (item: MusicItem) => item.kind === 'song' || item.kind === 'video';

/* Lockups (report §2). */
const lockup = 'flex min-w-0 flex-col [contain:layout_style]';
const caption = 'mt-2 flex min-w-0 flex-col gap-px';
const title = 'flex min-w-0 items-center type-callout [&>:first-child]:truncate';
const subtitle = 'truncate type-callout text-secondary';
const overlayLink = 'absolute inset-0 z-1 rounded-[inherit]';

/** Artist names as links where YouTube links them, else the given subtitle. */
function Byline({ item }: { item: MusicItem }) {
  const linked = item.artists.some((a) => a.id);
  if (!linked || item.kind === 'album' || item.kind === 'playlist') return <>{item.subtitle}</>;
  return (
    <>
      {item.artists.map((artist, i) => {
        const href = artistHref(artist.id);
        return (
          <span key={`${artist.name}-${i}`}>
            {i > 0 && ', '}
            {href ? (
              <PrefetchLink to={href} className="hover:underline">
                {artist.name}
              </PrefetchLink>
            ) : (
              artist.name
            )}
          </span>
        );
      })}
    </>
  );
}

function PlayPlatter({ item, collection }: { item: MusicItem; collection: boolean }) {
  const loading = useRef(false);
  return (
    <button
      className="pointer-events-none absolute bottom-2.5 left-2.5 z-3 grid size-[30px] place-items-center rounded-full bg-thin-material text-white opacity-0 transition-opacity duration-100 group-hover/art:pointer-events-auto group-hover/art:opacity-100 group-focus-within/art:pointer-events-auto group-focus-within/art:opacity-100 group-hover/art:[backdrop-filter:saturate(180%)_blur(16px)] hover:bg-key-bg focus-visible:opacity-100"
      aria-label={`Play ${item.title}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!collection) {
          playTrack(item);
        } else if (!loading.current) {
          loading.current = true;
          void playCollection(item)
            .catch(() => toast('Couldn’t play ' + item.title))
            .finally(() => { loading.current = false; });
        }
      }}
    >
      <PlayIcon size={16} />
    </button>
  );
}

/** The artwork with its hover scrim, linking to the item or playing it. */
function LockupArtwork({ item, width, aspect }: { item: MusicItem; width: number; aspect: number }) {
  const href = hrefFor(item);
  const collection = item.kind === "album" || item.kind === "playlist";
  const showPlay = isPlayable(item) || collection;
  const current = usePlayer((s) =>
    isMusicItemCurrent(
      s.nowPlaying?.videoId,
      s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null,
      item,
      s.nowPlaying?.aliasVideoIds,
    ),
  );
  const playing = usePlayer((s) => current && (s.status === 'playing' || s.status === 'buffering'));
  return (
    <div data-track-context={isPlayable(item) || undefined} className="group/art relative rounded-artwork-md">
      <Artwork src={item.thumbnail} displayWidth={width} aspect={aspect} radius="var(--radius-artwork-medium)" />
      {current && (
        <PlayingIndicator
          playing={playing}
          className={`pointer-events-none absolute bottom-2.5 left-2.5 z-1${showPlay ? ' group-hover/art:invisible group-focus-within/art:invisible' : ''}`}
        />
      )}
      {href ? (
        <PrefetchLink to={href} className={overlayLink} aria-label={item.title} />
      ) : (
        <button className={overlayLink} aria-label={`Play ${item.title}`} onClick={() => playTrack(item)} />
      )}
      {/* Hover scrim and platter (report §2: --lockupHoverBGColor, opacity .1s ease-in). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-2 rounded-[inherit] bg-lockup-hover opacity-0 transition-opacity duration-100 ease-in group-focus-within/art:opacity-100 group-hover/art:opacity-100" />
      {showPlay && <PlayPlatter item={item} collection={collection} />}
      {/* The track menu (report §14) for playable items: top-right, the
          platter's counterpart in the same glass, revealed with the scrim
          and held visible while its menu is open. */}
      {isPlayable(item) && (
        <TrackMenu
          track={toTrack(item)}
          className="absolute top-2 right-2 z-3 grid size-7 place-items-center rounded-full bg-thin-material text-white opacity-0 transition-opacity duration-100 ease-in group-hover/art:opacity-100 group-hover/art:[backdrop-filter:saturate(180%)_blur(16px)] focus-visible:opacity-100 focus-visible:[backdrop-filter:saturate(180%)_blur(16px)] hover:bg-key-bg data-open:opacity-100 data-open:[backdrop-filter:saturate(180%)_blur(16px)]"
        />
      )}
      {(item.kind === 'album' || item.kind === 'playlist') && (
        <CollectionMenu
          collection={{
            id: item.id, title: item.title, kind: item.kind, artwork: item.thumbnail,
            artists: item.artists.map((artist) => artist.name).join(', '),
          }}
          className="absolute top-2 right-2 z-3 grid size-7 place-items-center rounded-full bg-thin-material text-white opacity-0 transition-opacity duration-100 ease-in group-hover/art:opacity-100 group-hover/art:[backdrop-filter:saturate(180%)_blur(16px)] focus-visible:opacity-100 focus-visible:[backdrop-filter:saturate(180%)_blur(16px)] hover:bg-key-bg data-open:opacity-100 data-open:[backdrop-filter:saturate(180%)_blur(16px)] group-hover/collection:opacity-100"
        />
      )}
    </div>
  );
}

/** Square lockup (report §2): artwork, hover scrim with play platter, title and subtitle. */
export function SquareLockup({ item, width = 220 }: { item: MusicItem; width?: number }) {
  const href = hrefFor(item);
  return (
    <div data-context-menu className={`group/collection ${lockup}`}>
      <LockupArtwork item={item} width={Math.max(width, 280)} aspect={1} />
      <div className={caption}>
        <div className={title}>
          {href ? (
            <PrefetchLink to={href} className="hover:underline">
              {item.title}
            </PrefetchLink>
          ) : (
            <span>{item.title}</span>
          )}
          {item.explicit && <ExplicitBadge />}
        </div>
        <div className={subtitle}>
          <Byline item={item} />
        </div>
      </div>
    </div>
  );
}

/** 16:9 video lockup (report §2, type C). */
export function VideoLockup({ item, width = 300 }: { item: MusicItem; width?: number }) {
  return (
    <div className={lockup}>
      <LockupArtwork item={item} width={width} aspect={16 / 9} />
      <div className={caption}>
        <div className={title}>
          <span>{item.title}</span>
          {item.explicit && <ExplicitBadge />}
        </div>
        <div className={subtitle}>{item.subtitle}</div>
      </div>
    </div>
  );
}

/** Circular artist lockup (report §2, type H). */
export function CircleLockup({ item, width = 160 }: { item: MusicItem; width?: number }) {
  return (
    <PrefetchLink to={hrefFor(item) ?? '#'} className="group/circle flex min-w-0 flex-col items-center gap-2.5 [contain:layout_style]">
      <Artwork src={item.thumbnail} displayWidth={Math.max(width, 280)} radius="50%" />
      <span className="max-w-full truncate text-center type-body group-hover/circle:underline">{item.title}</span>
    </PrefetchLink>
  );
}

/** A song row inside a shelf (report §2, track lockup): 40px art, title, byline. */
export function TrackLockup({ item, onPlay }: { item: MusicItem; onPlay?: () => void }) {
  const playable = isPlayable(item);
  const current = usePlayer(
    (s) =>
      playable &&
      isTrackRowCurrent(s.nowPlaying, s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null, {
        videoId: item.id,
        title: item.title,
        artists: item.artists,
        durationSec: item.durationSec,
      }),
  );
  const playing = usePlayer((s) => current && (s.status === 'playing' || s.status === 'buffering'));
  const togglePlay = usePlayer((s) => s.togglePlay);
  const play = onPlay ?? (() => playTrack(item));
  const onArtClick = () => (current ? togglePlay() : play());
  return (
    // 52px art column (40 + 12 gap), content, menu; 55px tall.
    <div data-track-context className="group/track grid h-[55px] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 py-[7.5px] pr-3.5 pl-0 [contain:layout_style]">
      <button
        className="group/art relative w-10 rounded-artwork-sm"
        aria-label={playing ? `Pause ${item.title}` : `Play ${item.title}`}
        onClick={onArtClick}
      >
        <Artwork src={item.thumbnail} displayWidth={40} radius="var(--radius-artwork-small)" />
        {current && (
          <PlayingIndicator
            playing={playing}
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 group-hover/track:invisible"
          />
        )}
        <span
          className="absolute inset-0 grid place-items-center rounded-[inherit] bg-lockup-hover text-white opacity-0 transition-opacity duration-100 ease-in group-hover/track:opacity-100 group-focus-visible/art:opacity-100"
          aria-hidden="true"
        >
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </span>
      </button>
      <div className="flex min-w-0 flex-col gap-px px-1">
        <div className="flex min-w-0 items-center type-body">
          <button className="min-w-0 truncate text-left" onClick={play}>
            {item.title}
          </button>
          {item.explicit && <ExplicitBadge />}
        </div>
        <div className="truncate type-callout text-secondary">
          <Byline item={item} />
        </div>
      </div>
      {/* The track row's ⋯ (report §14), at the card's end: revealed on hover
          or focus, and held visible while its menu is open. The space is
          always reserved so the title doesn't jump when it appears. */}
      {isPlayable(item) && (
        <div className="flex items-center gap-1">
          <LikedMark videoId={item.id} />
          <TrackMenu
            track={toTrack(item)}
            className="grid size-7 place-items-center rounded-full opacity-0 transition-[opacity,color] duration-100 ease-in [color:var(--artist-icon,var(--keyColor))] group-hover/track:opacity-100 focus-visible:opacity-100 hover:bg-quinary data-open:opacity-100"
          />
        </div>
      )}
    </div>
  );
}
