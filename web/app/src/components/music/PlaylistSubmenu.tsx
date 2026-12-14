import { ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Menu, MenuHeader, MenuItem } from '@/components/Menu';
import { AddToPlaylistIcon } from '@/components/icons/MenuIcons';
import { useAddToPlaylist, usePlaylistOptions } from '@/data/music/queries';
import { toast } from '@/state/toast';

export function PlaylistSubmenu({ videoId, sourceId, onPick, onDone }: {
  videoId: string;
  sourceId?: string;
  onPick?: (playlistId: string) => Promise<void>;
  onDone: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const options = usePlaylistOptions(videoId, anchor !== null);
  const add = useAddToPlaylist();
  const stopClosing = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  const scheduleClose = () => {
    stopClosing();
    timer.current = setTimeout(() => setAnchor(null), 220);
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const destinations = options.data?.filter((option) => option.playlistId.replace(/^VL/, '') !== sourceId?.replace(/^VL/, ''));
  const label = onPick ? 'Save to Playlist' : 'Add to Playlist';
  return (
    <>
      <MenuItem
        icon={<AddToPlaylistIcon size={17} />}
        trailing={<ChevronRight size={14} />}
        submenuOpen={anchor !== null}
        onPointerEnter={(event) => {
          stopClosing();
          setAnchor(event.currentTarget);
        }}
        onPointerLeave={scheduleClose}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight') return;
          event.preventDefault();
          stopClosing();
          setAnchor(event.currentTarget);
          requestAnimationFrame(() => {
            const menu = document.querySelector<HTMLElement>('[data-menu-submenu]');
            (menu?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? menu)?.focus();
          });
        }}
        onSelect={(event) => {
          stopClosing();
          setAnchor(event.currentTarget);
        }}
      >
        {label}
      </MenuItem>
      {anchor && (
        <Menu
          anchor={anchor}
          label={label}
          submenu
          onClose={() => setAnchor(null)}
          onPointerEnter={stopClosing}
          onPointerLeave={scheduleClose}
          panelClassName="w-[225px]"
        >
          <MenuHeader>{label}</MenuHeader>
          {options.isPending && <MenuItem disabled onSelect={() => {}}>Loading…</MenuItem>}
          {options.isError && <MenuItem disabled onSelect={() => {}}>Couldn’t load your playlists</MenuItem>}
          {destinations?.length === 0 && <MenuItem disabled onSelect={() => {}}>No playlists available</MenuItem>}
          {destinations?.map(({ playlistId, title }) => (
            <MenuItem
              key={playlistId}
              onSelect={() => {
                const addItems = onPick ? onPick(playlistId) : add.mutateAsync({ playlistId, videoId });
                void addItems.then(
                  () => toast('Added to ' + title),
                  () => toast('Couldn’t finish adding to ' + title),
                );
                onDone();
              }}
            >
              {title}
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}
