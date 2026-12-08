import { ChevronLeft, Plus } from 'lucide-react';
import { MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { addToLocalPlaylist, useCollections } from '@/data/music/collections';
import { useAddToPlaylist, usePlaylistOptions, useSignedIn } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { openCollectionDialog } from '@/shell/CollectionDialogs';
import { toast } from '@/state/toast';

const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/**
 * "Add to playlist", for one song or a selection: a new playlist, the
 * playlists on this computer (which take anything), then YouTube Music's
 * (which take only YouTube songs; a Local Music file is never offered to them).
 */
export function PlaylistPicker({ tracks, onDone, onBack }: { tracks: Track[]; onDone: () => void; onBack: () => void }) {
  const signedIn = useSignedIn();
  const local = useCollections((s) => s.playlists);
  const youtube = tracks.filter((t) => !t.videoId.startsWith('src:') && !t.unavailable);
  // Asked only when the list is opened, as before: one request for the account's playlists.
  const options = usePlaylistOptions(youtube[0]?.videoId ?? '', signedIn && youtube.length > 0);
  const add = useAddToPlaylist();
  const what = tracks.length === 1 ? 'it' : songs(tracks.length);

  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<Plus size={16} />} onSelect={() => (onDone(), openCollectionDialog({ kind: 'new-playlist', tracks }))}>
        New Playlist…
      </MenuItem>
      {local.length > 0 && <MenuHeader>On This Computer</MenuHeader>}
      {local.map((p) => (
        <MenuItem
          key={p.id}
          onSelect={() => {
            onDone();
            const added = addToLocalPlaylist(p.id, tracks);
            toast(added ? `Added ${tracks.length === 1 ? '' : `${songs(added)} `}to ${p.title}` : `Already in ${p.title}`);
          }}
        >
          {p.title}
        </MenuItem>
      ))}
      {signedIn && youtube.length > 0 && (
        <>
          <MenuHeader>YouTube Music</MenuHeader>
          {options.isPending && (
            <MenuItem disabled onSelect={() => {}}>
              Loading…
            </MenuItem>
          )}
          {options.isError && (
            <MenuItem disabled onSelect={() => {}}>
              Couldn’t load your playlists
            </MenuItem>
          )}
          {options.data?.length === 0 && (
            <MenuItem disabled onSelect={() => {}}>
              No playlists yet
            </MenuItem>
          )}
          {options.data?.map((option) => (
            <MenuItem
              key={option.playlistId}
              onSelect={() => {
                onDone();
                const skipped = tracks.length - youtube.length;
                add.mutate(
                  { playlistId: option.playlistId, videoIds: youtube.map((t) => t.videoId) },
                  {
                    onSuccess: () =>
                      toast(
                        skipped
                          ? `Added ${songs(youtube.length)} to ${option.title}; ${songs(skipped)} from your computer can only go in playlists on this computer`
                          : `Added ${tracks.length === 1 ? '' : `${what} `}to ${option.title}`,
                      ),
                    onError: () => toast(`Couldn’t add ${what} to ${option.title}`),
                  },
                );
              }}
            >
              {option.title}
            </MenuItem>
          ))}
        </>
      )}
    </>
  );
}
