import { MenuSeparator } from '@/components/Menu';
import { Artwork } from './Artwork';

export function MusicMenuHeader({ title, artwork, artists, kind }: {
  title: string;
  artwork?: string | null;
  artists?: string;
  kind: 'Album' | 'Song' | 'Playlist';
}) {
  return (
    <>
      <div className="flex items-center gap-3 px-2 py-1.5">
        <div className="w-[38px] shrink-0">
          <Artwork src={artwork ?? null} displayWidth={38} radius={6} eager />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate type-body font-semibold text-primary" title={title}>{title}</div>
          <div className="flex items-center gap-1 type-callout text-secondary">
            {kind !== 'Playlist' && artists && (
              <>
                <span className="min-w-0 truncate" title={artists}>{artists}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="shrink-0">{kind}</span>
          </div>
        </div>
      </div>
      <MenuSeparator />
    </>
  );
}
