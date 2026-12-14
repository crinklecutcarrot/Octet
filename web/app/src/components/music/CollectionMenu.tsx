import { MusicMenuHeader } from './MusicMenuHeader';
import { Check, Plus, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ContextMenuTrigger } from '@/components/ContextMenuTrigger';
import { Dialog, DialogButton } from '@/components/Dialog';
import { MenuItem, MenuSeparator } from '@/components/Menu';
import { ArtistIcon, PlayLastIcon, PlayNextIcon, RadioIcon, ShareIcon } from '@/components/icons/MenuIcons';
import { addTracksToPlaylist, deletePlaylist, fetchCollectionMix } from '@/data/music/api';
import { useAlbum, useListSavePending, usePlaylist, useSetListSaved, useSignedIn } from '@/data/music/queries';
import { LIKED_MUSIC_PLAYLIST } from '@/data/music/library';
import type { Track } from '@/data/music/types';
import { queryClient } from '@/lib/queryClient';
import { usePlayer } from '@/state/player';
import { copyText, toast } from '@/state/toast';
import { PlaylistSubmenu } from './PlaylistSubmenu';
import { artistHref, hrefFor } from './links';
import { completePlaylistTracks, prepareList, shuffleList } from './play';

interface Collection {
  id: string;
  title: string;
  kind: 'album' | 'playlist';
  artwork?: string | null;
  artists?: string;
}

export function CollectionMenu({ collection, className }: { collection: Collection; className: string }) {
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const closeConfirm = () => { if (!deleting) setConfirm(false); };

  async function remove() {
    setDeleting(true);
    try {
      await deletePlaylist(collection.id);
      setConfirm(false);
      if (location.pathname === hrefFor(collection)) navigate('/library/playlists', { replace: true });
      const id = collection.id.replace(/^VL/, '');
      for (const key of [id, 'VL' + id]) {
        queryClient.removeQueries({ queryKey: ['music', 'playlist', key], exact: true });
      }
      void queryClient.invalidateQueries({ queryKey: ['music', 'library'] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'home'] });
      toast('Playlist deleted');
    } catch {
      toast('Couldn’t delete the playlist');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <ContextMenuTrigger title={collection.title} className={className} keepInWindow>
        {(close) => <CollectionActions collection={collection} close={close} confirmDelete={() => {
          close();
          setConfirm(true);
        }} />}
      </ContextMenuTrigger>
      {confirm && (
        <Dialog
          title="Delete Playlist?"
          role="alertdialog"
          description={<>“{collection.title}” will be permanently deleted from your YouTube Music account.</>}
          onClose={closeConfirm}
          actions={
            <>
              <DialogButton onClick={closeConfirm} autoFocus disabled={deleting}>Cancel</DialogButton>
              <DialogButton tone="destructive" onClick={() => void remove()} disabled={deleting}>
                {deleting ? 'Deleting…' : 'Delete Playlist'}
              </DialogButton>
            </>
          }
        />
      )}
    </>
  );
}

function CollectionActions({ collection, close, confirmDelete }: {
  collection: Collection;
  close: () => void;
  confirmDelete: () => void;
}) {
  const { id, kind, title } = collection;
  const isAlbum = kind === 'album';
  const album = useAlbum(isAlbum ? id : '');
  const playlist = usePlaylist(isAlbum ? '' : id);
  const playlistPages = playlist.data?.pages;
  const playlistHeader = playlistPages?.[0]?.header;
  const info = isAlbum ? album.data : playlistHeader;
  const seed = isAlbum ? album.data?.tracks.find((track) => !track.unavailable) : playlistPages?.find((page) => page.tracks.length)?.tracks[0];
  const signedIn = useSignedIn();
  const setSaved = useSetListSaved();
  const library = signedIn ? info?.library : null;
  const savePending = useListSavePending(library?.playlistId);
  const normalizedId = id.replace(/^VL/, '');
  const owned = !isAlbum && signedIn && playlistHeader?.owned && normalizedId !== LIKED_MUSIC_PLAYLIST;
  const artist = isAlbum ? album.data?.artists.find((entry) => entry.id) : null;
  const artistLink = artist ? artistHref(artist.id) : null;
  const navigate = useNavigate();
  const context = {
    source: { type: kind, id, title },
    fallbackArtists: isAlbum ? album.data?.artists : undefined,
    fallbackArtwork: isAlbum ? album.data?.thumbnail : undefined,
  };

  const allTracks = () => isAlbum
    ? Promise.resolve(album.data?.tracks.filter((track) => !track.unavailable) ?? [])
    : completePlaylistTracks(playlistPages ?? []);

  function act(action: (tracks: Track[]) => void | Promise<void>, wholeList = true) {
    close();
    void (wholeList ? allTracks() : Promise.resolve(seed ? [seed] : [])).then((tracks) => {
      if (!tracks.length) throw new Error('No playable tracks');
      return action(tracks);
    }).catch(() => toast('Couldn’t play or queue this ' + kind));
  }

  const url = isAlbum
    ? 'https://music.youtube.com/browse/' + encodeURIComponent(id)
    : 'https://music.youtube.com/playlist?' + new URLSearchParams({ list: normalizedId });

  const playbackActions = (
    <>
      <MenuItem icon={<Shuffle size={17} />} disabled={!seed} onSelect={() => act((tracks) => shuffleList(tracks, context))}>Shuffle Play</MenuItem>
      <MenuItem icon={<RadioIcon size={17} />} disabled={!seed} onSelect={() => act(async ([track]) => {
        if (!track) return;
        const playlistId = isAlbum ? album.data?.playlistId : normalizedId;
        const mix = playlistId ? await fetchCollectionMix(playlistId, track.videoId).catch(() => []) : [];
        const player = usePlayer.getState();
        if (mix.length > 1) {
          player.playTracks(mix, 0, { type: 'radio', id: 'RDAMPL' + playlistId, title: title + ' Mix' });
        } else {
          await player.startRadio(prepareList([track], context)[0]!);
        }
      }, false)}>Start Mix</MenuItem>
      <MenuItem icon={<PlayNextIcon size={17} />} disabled={!seed} onSelect={() => act((tracks) => usePlayer.getState().playNext(prepareList(tracks, context), context.source))}>Play Next</MenuItem>
      <MenuItem icon={<PlayLastIcon size={17} />} disabled={!seed} onSelect={() => act((tracks) => usePlayer.getState().addToQueue(prepareList(tracks, context), context.source))}>Add to Queue</MenuItem>
    </>
  );
  const collectionActions = (
    <>
      {library && !owned && (
        <MenuItem
          icon={library.saved ? <Check size={17} strokeWidth={2.4} /> : <Plus size={17} strokeWidth={2.4} />}
          disabled={savePending}
          onSelect={() => setSaved.mutate({ playlistId: library.playlistId, saved: !library.saved }, {
            onSuccess: () => toast(library.saved ? 'Removed from Library' : 'Saved to Library'),
            onError: () => toast('Couldn’t update your library'),
          })}
        >
          {library.saved ? 'Remove from Library' : 'Save to Library'}
        </MenuItem>
      )}
      {signedIn && seed && (
        <PlaylistSubmenu videoId={seed.videoId} sourceId={isAlbum ? undefined : normalizedId} onDone={close}
          onPick={async (destination) => {
            const ids = [...new Set((await allTracks()).map((track) => track.videoId).filter((videoId) => /^[A-Za-z0-9_-]{11}$/.test(videoId)))];
            if (!ids.length) throw new Error('No tracks to add');
            try {
              await addTracksToPlaylist(destination, ids);
            } finally {
              void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', destination] });
              void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', 'VL' + destination.replace(/^VL/, '')] });
            }
          }}
        />
      )}
      {artistLink && (
        <MenuItem icon={<ArtistIcon size={17} />} onSelect={() => { close(); navigate(artistLink); }}>Go to Artist</MenuItem>
      )}
      <MenuItem icon={<ShareIcon size={17} />} onSelect={() => { close(); void copyText(url, 'Link copied'); }}>Share</MenuItem>
    </>
  );

  return (
    <>
      <MusicMenuHeader
        title={title}
        kind={isAlbum ? 'Album' : 'Playlist'}
        artwork={collection.artwork ?? info?.thumbnail}
        artists={collection.artists || info?.artists.map((artist) => artist.name).join(', ')}
      />
      {isAlbum ? collectionActions : playbackActions}
      <MenuSeparator />
      {isAlbum ? playbackActions : collectionActions}
      {owned && (
        <>
          <MenuSeparator />
          <MenuItem icon={<Trash2 size={17} />} destructive onSelect={confirmDelete}>Delete Playlist</MenuItem>
        </>
      )}
    </>
  );
}
