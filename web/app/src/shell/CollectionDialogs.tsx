import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Search } from 'lucide-react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { createPlaylist } from '@/data/music/api';
import {
  coverFromFile,
  createLocalAlbum,
  createLocalPlaylist,
  deleteLocalAlbum,
  deleteLocalPlaylist,
  editLocalAlbum,
  editLocalPlaylist,
  useCollections,
} from '@/data/music/collections';
import { useSignedIn } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { queryClient } from '@/lib/queryClient';
import { isLocalMusicKey } from '@/playback/localAudio';
import { useLocalMusic } from '@/playback/localMusic';
import { toast } from '@/state/toast';

/**
 * Making and changing the listener's playlists and albums
 * (data/music/collections.ts). Menus close before a dialog opens, so the
 * dialogs live here, mounted once in AppShell, and anything opens one with
 * openCollectionDialog().
 */
type DialogRequest =
  | { kind: 'new-playlist'; tracks: Track[] }
  | { kind: 'edit-playlist'; id: string }
  | { kind: 'delete-playlist'; id: string }
  | { kind: 'album'; id: string | null; trackIds: string[] }
  | { kind: 'delete-album'; id: string };

const useCollectionDialog = create<{ open: DialogRequest | null }>()(() => ({ open: null }));
export const openCollectionDialog = (open: DialogRequest) => useCollectionDialog.setState({ open });
const close = () => useCollectionDialog.setState({ open: null });

const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
/** Songs YouTube Music can hold: not Local Music files, not addon tracks. */
const youtubeSongs = (tracks: Track[]) => tracks.filter((t) => !t.videoId.startsWith('src:') && !t.unavailable);

export function CollectionDialogs() {
  const open = useCollectionDialog((s) => s.open);
  if (!open) return null;
  switch (open.kind) {
    case 'new-playlist':
      return <NewPlaylistDialog tracks={open.tracks} />;
    case 'edit-playlist':
      return <EditPlaylistDialog id={open.id} />;
    case 'delete-playlist':
      return <DeletePlaylistDialog id={open.id} />;
    case 'album':
      return <AlbumDialog id={open.id} trackIds={open.trackIds} />;
    case 'delete-album':
      return <DeleteAlbumDialog id={open.id} />;
  }
}

const segment =
  'flex-1 rounded-[7px] px-3 py-[5px] type-callout-emphasized text-secondary aria-pressed:bg-segmented-selected aria-pressed:text-primary aria-pressed:shadow-[0_1px_3px_rgb(0_0_0/0.12)] disabled:opacity-40';
const label = 'flex flex-col gap-1.5 type-callout-emphasized text-secondary';

function NewPlaylistDialog({ tracks }: { tracks: Track[] }) {
  const signedIn = useSignedIn();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  // Anything YouTube can't hold (a Local Music file) means this computer by default.
  const forYouTube = youtubeSongs(tracks);
  const [where, setWhere] = useState<'computer' | 'youtube'>(signedIn && forYouTube.length === tracks.length && tracks.length > 0 ? 'youtube' : 'computer');
  const [busy, setBusy] = useState(false);
  const left = tracks.length - forYouTube.length;

  const create = async () => {
    const name = title.trim() || 'New Playlist';
    if (where === 'computer') {
      const id = createLocalPlaylist(name, description, tracks);
      toast(tracks.length ? `Made “${name}” with ${songs(tracks.length)}` : `Made “${name}”`);
      close();
      navigate(`/playlist/${encodeURIComponent(id)}`);
      return;
    }
    setBusy(true);
    try {
      // One request, as YouTube Music's own "New playlist" makes it.
      const id = await createPlaylist(name, forYouTube.map((t) => t.videoId), description.trim());
      void queryClient.invalidateQueries({ queryKey: ['music', 'library'] });
      toast(`Made “${name}” on YouTube Music`);
      close();
      navigate(`/playlist/${encodeURIComponent(`VL${id}`)}`);
    } catch {
      toast('YouTube Music couldn’t make the playlist');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="New Playlist"
      description={tracks.length ? `With ${songs(tracks.length)}.` : undefined}
      onClose={close}
      onSubmit={() => void create()}
      actions={
        <>
          <DialogButton onClick={close}>Cancel</DialogButton>
          <DialogButton tone="primary" type="submit" disabled={busy}>
            {busy ? 'Making…' : 'Create'}
          </DialogButton>
        </>
      }
    >
      <label className={label}>
        Name
        <input autoFocus className={dialogField} placeholder="New Playlist" maxLength={150} value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
      </label>
      <label className={label}>
        Description
        <input className={dialogField} placeholder="Optional" maxLength={300} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
      </label>
      <div className={label}>
        Save to
        <div className="flex gap-0.5 rounded-[9px] bg-segmented p-0.5" role="group" aria-label="Save to">
          <button type="button" className={segment} aria-pressed={where === 'computer'} onClick={() => setWhere('computer')}>
            This computer
          </button>
          <button type="button" className={segment} aria-pressed={where === 'youtube'} disabled={!signedIn} onClick={() => setWhere('youtube')}>
            YouTube Music
          </button>
        </div>
        <p className="type-footnote font-normal text-tertiary">
          {where === 'computer'
            ? 'Holds anything: YouTube songs and your Local Music files. Kept on this computer.'
            : left
              ? `YouTube Music playlists hold YouTube songs only: ${songs(left)} from your computer will be left out.`
              : 'Saved to your YouTube Music account, on every device.'}
        </p>
      </div>
    </Dialog>
  );
}

function EditPlaylistDialog({ id }: { id: string }) {
  const playlist = useCollections((s) => s.playlists.find((p) => p.id === id));
  const [title, setTitle] = useState(playlist?.title ?? '');
  const [description, setDescription] = useState(playlist?.description ?? '');
  if (!playlist) return null;
  const done = () => (editLocalPlaylist(id, { title, description }), close());
  return (
    <Dialog
      title="Edit Playlist"
      onClose={close}
      onSubmit={done}
      actions={
        <>
          <DialogButton onClick={close}>Cancel</DialogButton>
          <DialogButton tone="primary" type="submit" disabled={!title.trim()}>
            Save
          </DialogButton>
        </>
      }
    >
      <label className={label}>
        Name
        <input autoFocus className={dialogField} maxLength={150} value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
      </label>
      <label className={label}>
        Description
        <input className={dialogField} placeholder="Optional" maxLength={300} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
      </label>
    </Dialog>
  );
}

function DeletePlaylistDialog({ id }: { id: string }) {
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const playlist = useCollections((s) => s.playlists.find((p) => p.id === id));
  if (!playlist) return null;
  return (
    <ConfirmDialog
      title={`Delete “${playlist.title}”?`}
      confirmLabel="Delete"
      onCancel={close}
      onConfirm={() => {
        deleteLocalPlaylist(id);
        close();
        if (location.pathname.includes(encodeURIComponent(id))) navigate(signedIn ? '/library/playlists' : '/home');
        toast('Playlist deleted');
      }}
    >
      The playlist goes; its songs and your files stay where they are.
    </ConfirmDialog>
  );
}

function AlbumDialog({ id, trackIds }: { id: string | null; trackIds: string[] }) {
  const album = useCollections((s) => (id ? s.albums.find((a) => a.id === id) : undefined));
  const library = useLocalMusic((s) => s.library);
  const [title, setTitle] = useState(album?.title ?? '');
  const [artist, setArtist] = useState(album?.artist ?? '');
  const [year, setYear] = useState(album?.year ? String(album.year) : '');
  const [cover, setCover] = useState<string | null>(album?.cover ?? null);
  const [picked, setPicked] = useState<string[]>(album?.trackIds ?? trackIds.filter(isLocalMusicKey));
  const [query, setQuery] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const all = library?.tracks ?? [];
  const byId = useMemo(() => new Map(all.map((t) => [t.videoId, t])), [all]);
  const q = query.trim().toLowerCase();
  const listed = q ? all.filter((t) => [t.title, ...t.artists.map((a) => a.name)].some((s) => s.toLowerCase().includes(q))) : all;
  const art = cover ?? byId.get(picked[0] ?? '')?.thumbnail ?? null;
  const toggle = (videoId: string) => setPicked((p) => (p.includes(videoId) ? p.filter((x) => x !== videoId) : [...p, videoId]));

  const save = () => {
    const draft = { title, artist: artist || (byId.get(picked[0] ?? '')?.artists[0]?.name ?? ''), year: year ? Number(year) : null, cover, trackIds: picked };
    if (id) editLocalAlbum(id, draft);
    else createLocalAlbum(draft);
    toast(id ? 'Album saved' : `Made the album “${title.trim() || 'Untitled album'}”`);
    close();
  };

  return (
    <Dialog
      title={id ? 'Edit Album' : 'New Album'}
      description="An album of your own files, kept in Avyra. The files themselves aren’t changed."
      onClose={close}
      onSubmit={save}
      actions={
        <>
          {id && (
            <DialogButton tone="destructive" className="me-auto" onClick={() => openCollectionDialog({ kind: 'delete-album', id })}>
              Delete
            </DialogButton>
          )}
          <DialogButton onClick={close}>Cancel</DialogButton>
          <DialogButton tone="primary" type="submit" disabled={!title.trim() || !picked.length}>
            {id ? 'Save' : 'Create'}
          </DialogButton>
        </>
      }
    >
      <div className="flex gap-3">
        <button
          type="button"
          className="group relative size-[104px] flex-none overflow-hidden rounded-[10px] bg-quinary"
          aria-label="Choose cover image"
          title="Choose cover image"
          onClick={() => file.current?.click()}
        >
          {art ? <img src={art} alt="" className="size-full object-cover" /> : null}
          <span className={`absolute inset-0 grid place-items-center text-white transition-opacity ${art ? 'bg-black/40 opacity-0 group-hover:opacity-100' : 'text-secondary'}`}>
            <ImagePlus size={22} />
          </span>
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) coverFromFile(f).then(setCover, () => toast('Couldn’t read that image'));
          }}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <input autoFocus className={dialogField} placeholder="Album name" maxLength={150} value={title} onChange={(e) => setTitle(e.currentTarget.value)} aria-label="Album name" />
          <input className={dialogField} placeholder="Artist" maxLength={150} value={artist} onChange={(e) => setArtist(e.currentTarget.value)} aria-label="Artist" />
          <input
            className={dialogField}
            placeholder="Year"
            inputMode="numeric"
            maxLength={4}
            value={year}
            onChange={(e) => setYear(e.currentTarget.value.replace(/\D/g, ''))}
            aria-label="Year"
          />
        </div>
      </div>
      {cover && (
        <button type="button" className="self-start type-footnote text-key hover:underline" onClick={() => setCover(null)}>
          Use the first song’s artwork
        </button>
      )}
      <div className="flex items-center justify-between type-callout-emphasized text-secondary">
        <span>
          Songs <span className="font-normal text-tertiary">· {picked.length} chosen, in this order</span>
        </span>
      </div>
      <div className="relative flex items-center">
        <Search size={14} className="pointer-events-none absolute left-2.5 text-tertiary" aria-hidden="true" />
        <input className={`${dialogField} pl-8`} placeholder="Find a song" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Find a song" />
      </div>
      <ul className="-mx-1 max-h-[240px] overflow-y-auto" role="listbox" aria-multiselectable="true" aria-label="Songs">
        {!all.length && <li className="px-2 py-3 type-callout text-tertiary">No Local Music yet. Add a folder in Local Music first.</li>}
        {listed.map((t) => {
          const at = picked.indexOf(t.videoId);
          return (
            <li key={t.videoId}>
              <button
                type="button"
                role="option"
                aria-selected={at >= 0}
                className="flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left hover:bg-quinary"
                onClick={() => toggle(t.videoId)}
              >
                <span
                  className={`grid size-5 flex-none place-items-center rounded-full type-caption-2 font-semibold tabular-nums ${at >= 0 ? 'bg-key text-white' : 'ring-1 ring-tertiary'}`}
                >
                  {at >= 0 ? at + 1 : ''}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate type-callout text-primary">{t.title}</span>
                  <span className="block truncate type-footnote text-secondary">{t.artists.map((a) => a.name).join(', ') || 'Unknown artist'}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

function DeleteAlbumDialog({ id }: { id: string }) {
  const album = useCollections((s) => s.albums.find((a) => a.id === id));
  if (!album) return null;
  return (
    <ConfirmDialog
      title={`Delete “${album.title}”?`}
      confirmLabel="Delete"
      onCancel={close}
      onConfirm={() => {
        deleteLocalAlbum(id);
        close();
        toast('Album deleted');
      }}
    >
      Only the album goes; your files stay as they are.
    </ConfirmDialog>
  );
}
