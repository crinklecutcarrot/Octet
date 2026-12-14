import { useQuery } from '@tanstack/react-query';
import { AudioLines, Pencil, Users } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { PrefetchLink } from '@/components/PrefetchLink';
import { fetchAlbumCredits, findArtistPageId } from '@/data/music/api';
import type { AlbumPage, ArtistRef } from '@/data/music/types';
import { normalizedArtistName } from '@/lib/artistCredits';
import { artistHref } from './links';

const roles = [
  { key: 'performed', label: 'Performed by', Icon: Users },
  { key: 'written', label: 'Written by', Icon: Pencil },
  { key: 'produced', label: 'Produced by', Icon: AudioLines },
] as const;

function PerformerLink({ name, artists }: { name: string; artists: ArtistRef[] }) {
  const key = normalizedArtistName(name);
  const known = [...new Set(artists.filter((artist) => normalizedArtistName(artist.name) === key && artist.id)
    .map((artist) => artist.id!))];
  const lookup = useQuery({
    queryKey: ['music', 'featured-performer', key],
    queryFn: () => findArtistPageId(name, true),
    enabled: !!key && known.length === 0,
    staleTime: 30 * 60_000,
  });
  const href = artistHref(known.length === 1 ? known[0]! : known.length ? null : lookup.data ?? null);
  return href ? <PrefetchLink to={href} className="underline">{name}</PrefetchLink> : name;
}

export function AlbumCredits({ album }: { album: AlbumPage }) {
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!section.current || visible) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(true);
    });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [visible]);

  const credits = useQuery({
    queryKey: ['music', 'album-credits', album.id],
    enabled: visible,
    staleTime: 30 * 60_000,
    queryFn: ({ signal }) => fetchAlbumCredits(album.tracks, album.artists, signal),
  });
  const rows = roles.filter(({ key }) => credits.data?.[key].length);
  const artists = [...album.artists, ...album.tracks.flatMap((track) => track.artists)];
  return (
    <section ref={section} className="mx-(--body-gutter) mt-10 px-3 pb-8" aria-label="Album Credits">
      <h2 className="mb-2 type-title-2-emphasized text-primary">Album Credits</h2>
      {rows.length === 0 ? (
        <p className="py-2 type-body text-secondary">
          {credits.isPending ? 'Loading credits…' : 'Credits unavailable'}
        </p>
      ) : (
        <ul className="divide-y divide-divider">
          {rows.map(({ key, label, Icon }) => (
            <li key={key} className="flex items-center gap-3 px-2 py-2.5 type-body text-primary">
              <Icon size={18} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">
                <strong>{label}:</strong>{' '}
                {credits.data?.[key].map((name, index) => (
                  <Fragment key={name}>
                    {index > 0 && ', '}
                    {key === 'performed' ? (
                      <PerformerLink name={name} artists={artists} />
                    ) : key === 'produced' ? (
                      <a href={'https://www.google.com/search?' + new URLSearchParams({ q: name + ' Genius' })}
                        target="_blank" rel="noopener noreferrer" className="underline">{name}</a>
                    ) : name}
                  </Fragment>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
