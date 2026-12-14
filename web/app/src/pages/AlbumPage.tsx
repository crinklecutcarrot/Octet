import { useQuery } from '@tanstack/react-query';
import { AlbumCredits } from '@/components/music/AlbumCredits';
import { useParams } from 'react-router';
import { DetailHeader } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { Shelves } from '@/components/music/ShelfView';
import { LoadError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { fetchAlbumReleaseDate, useAlbumMotion } from '@/data/apple/motionArt';
import { useAlbum, useYouTubeReady } from '@/data/music/queries';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { AlbumSkeleton } from '@/skeletons/PageSkeletons';

/** An album (report §3): header, numbered tracks, footer, "more" shelves. */
export default function AlbumPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const album = useAlbum(id);
  usePageTint(useArtworkColor(album.data?.thumbnail));
  const motion = useAlbumMotion(album.data?.title, album.data?.artists.map((a) => a.name).join(', '));

  const year = album.data?.subtitle.match(/\b(?:19|20)\d{2}\b/)?.[0] ?? '';
  const artist = album.data?.artists[0]?.name ?? '';
  const count = Number.parseInt(album.data?.meta.match(/[\d,]+(?=\s+(?:songs?|tracks?)\b)/i)?.[0]?.replaceAll(',', '') ?? '', 10)
    || album.data?.tracks.length || 0;
  const date = useQuery({
    queryKey: ['music', 'album-release-date', id, year, count],
    queryFn: () => fetchAlbumReleaseDate(album.data!.title, artist, year, count),
    enabled: !!album.data && !!artist && !!year && count > 0,
    retry: false,
    staleTime: 24 * 60 * 60_000,
  });

  if (missing) return <NeedsExtension />;
  if (album.isError) return <LoadError error={album.error} onRetry={() => void album.refetch()} />;
  if (!album.data) return <AlbumSkeleton />;

  const data = album.data;
  const tracks = data.tracks;
  const playable = tracks.filter((track) => !track.unavailable);
  // Album tracks carry no artist or artwork of their own; the queue credits the album's.
  const context = {
    source: { title: data.title, type: 'album' as const, id: data.id },
    fallbackArtwork: data.thumbnail,
    fallbackArtists: data.artists,
  };
  return (
    <>
      <DetailHeader
        info={date.data ? { ...data, subtitle: data.subtitle.replace(year, date.data) } : data}
        source={context.source}
        canPlay={playable.length > 0}
        motion={motion}
        onPlay={() => playList(playable, 0, context)}
        onShuffle={() => shuffleList(playable, context)}
      />
      <TrackList
        tracks={tracks}
        variant="album"
        fallbackArtwork={data.thumbnail}
        fallbackArtists={data.artists}
        source={context.source}
      />
      {tracks.length > 0 && <AlbumCredits album={data} />}
      {data.more.length > 0 && (
        // "More By" and friends sit on the alternate shelf background (report §3, section--alternate).
        <div className="bg-shelf pb-5">
          <Shelves shelves={data.more} />
        </div>
      )}
    </>
  );
}
