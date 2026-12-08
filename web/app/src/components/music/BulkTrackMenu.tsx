import { ChevronLeft, ChevronRight, MoreHorizontal, Play, Shuffle, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { isAddonKey } from '@/addons/resolve';
import {
  AddToPlaylistIcon,
  DownloadIcon,
  LikeIcon,
  PlayLastIcon,
  PlayNextIcon,
  RemoveFromPlaylistIcon,
} from '@/components/icons/MenuIcons';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { useAddToPlaylist, usePlaylistOptions, useRemoveFromPlaylist, useSetLiked, useSignedIn } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { desktop } from '@/desktop';
import { downloadAll } from '@/playback/download';
import { isLocalMusicKey } from '@/playback/localAudio';
import type { QueueSource } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { clearTrackSelection, selectedTracks, useTrackSelection } from '@/state/trackSelection';
import { playList, shuffleList } from './play';

const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/** Songs YouTube Music knows: the only ones a playlist or a like can hold. */
const accountSongs = (tracks: Track[]) => tracks.filter((t) => !isAddonKey(t.videoId) && !isLocalMusicKey(t.videoId));

/** The one playlist every selected row can be taken out of, or null. */
function commonRemoval(tracks: Track[]): string | null {
  const id = tracks[0]?.removal?.playlistId;
  return id && tracks.every((t) => t.removal?.playlistId === id) ? id : null;
}

function PlaylistChoices({ tracks, onDone, onBack }: { tracks: Track[]; onDone: () => void; onBack: () => void }) {
  const ids = accountSongs(tracks).map((t) => t.videoId);
  const options = usePlaylistOptions(ids[0] ?? '', ids.length > 0);
  const add = useAddToPlaylist();
  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <MenuHeader>Add {songs(ids.length)} to Playlist</MenuHeader>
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
            add.mutate(
              { playlistId: option.playlistId, videoIds: ids },
              {
                onSuccess: () => toast(`Added ${songs(ids.length)} to ${option.title}`),
                onError: () => toast(`Couldn’t add them to ${option.title}`),
              },
            );
            onDone();
          }}
        >
          {option.title}
        </MenuItem>
      ))}
    </>
  );
}

/**
 * What can be done to several songs at once: right-clicking a selection, or
 * the selection bar's ⋯. Each action takes the selection with it and clears it.
 */
export function TracksMenuItems({ tracks, source, onClose }: { tracks: Track[]; source: QueueSource | null; onClose: () => void }) {
  const [view, setView] = useState<'main' | 'playlists'>('main');
  const signedIn = useSignedIn();
  const setLiked = useSetLiked();
  const remove = useRemoveFromPlaylist();
  const done = () => (onClose(), clearTrackSelection());

  if (view === 'playlists') return <PlaylistChoices tracks={tracks} onBack={() => setView('main')} onDone={done} />;

  const { playNext, addToQueue } = usePlayer.getState();
  const context = { source: source ?? { title: songs(tracks.length), type: 'other' as const } };
  const account = accountSongs(tracks);
  const removable = signedIn ? commonRemoval(tracks) : null;
  const downloadable = tracks.some((t) => !isLocalMusicKey(t.videoId));

  return (
    <>
      <MenuHeader>{songs(tracks.length)} selected</MenuHeader>
      <MenuItem icon={<Play size={16} />} onSelect={() => (done(), playList(tracks, 0, context))}>
        Play
      </MenuItem>
      <MenuItem icon={<Shuffle size={16} />} onSelect={() => (done(), shuffleList(tracks, context))}>
        Shuffle
      </MenuItem>
      <MenuItem icon={<PlayNextIcon size={17} />} onSelect={() => (done(), playNext(tracks), toast(`${songs(tracks.length)} playing next`))}>
        Play next
      </MenuItem>
      <MenuItem icon={<PlayLastIcon size={17} />} onSelect={() => (done(), addToQueue(tracks), toast(`Added ${songs(tracks.length)} to the queue`))}>
        Add to queue
      </MenuItem>
      {(signedIn && account.length > 0) || removable ? <MenuSeparator /> : null}
      {signedIn && account.length > 0 && (
        <MenuItem icon={<AddToPlaylistIcon size={17} />} trailing={<ChevronRight size={14} />} onSelect={() => setView('playlists')}>
          Add to playlist
        </MenuItem>
      )}
      {signedIn && account.length > 0 && (
        <MenuItem
          icon={<LikeIcon size={17} />}
          onSelect={() => {
            done();
            void (async () => {
              let failed = 0;
              // One at a time: a burst of likes is what YouTube rate-limits.
              for (const t of account) await setLiked.mutateAsync({ videoId: t.videoId, liked: true }).catch(() => failed++);
              toast(failed ? `Liked ${songs(account.length - failed)}; ${failed} couldn’t be liked` : `Liked ${songs(account.length)}`);
            })();
          }}
        >
          Like all
        </MenuItem>
      )}
      {removable && (
        <MenuItem
          icon={<RemoveFromPlaylistIcon size={17} />}
          onSelect={() => {
            done();
            remove.mutate(
              { playlistId: removable, entries: tracks.map((t) => ({ videoId: t.videoId, setVideoId: t.removal!.setVideoId })) },
              {
                onSuccess: () => toast(`Removed ${songs(tracks.length)} from the playlist`),
                onError: () => toast('Couldn’t remove them from the playlist'),
              },
            );
          }}
        >
          Remove from this playlist
        </MenuItem>
      )}
      {desktop?.downloads && downloadable && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<DownloadIcon size={17} />}
            onSelect={() => {
              done();
              void downloadAll(`selection:${tracks.map((t) => t.videoId).join(',')}`, async () => tracks);
            }}
          >
            Download
          </MenuItem>
        </>
      )}
      <MenuSeparator />
      <MenuItem icon={<X size={16} />} onSelect={done}>
        Clear selection
      </MenuItem>
    </>
  );
}

const barButton =
  'flex h-9 items-center gap-1.5 rounded-pill px-3 type-callout-emphasized text-primary transition-colors hover:bg-quaternary disabled:opacity-40';

/**
 * Floats above the player while two or more songs are selected: the count, the
 * actions people reach for most, and the rest under ⋯. Esc, or ×, lets go.
 */
export function SelectionBar() {
  const count = useTrackSelection((s) => s.rows.size);
  const list = useTrackSelection((s) => s.list);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  if (count < 2 || !list) return null;
  const tracks = selectedTracks();
  const context = { source: list.source ?? { title: songs(tracks.length), type: 'other' as const } };

  return (
    <div
      data-selection-bar
      className="pointer-events-none fixed right-0 bottom-[calc(var(--player-bottom-offset)+var(--player-pill-height)+12px)] left-(--web-navigation-width) z-(--z-web-chrome) flex justify-center px-5 max-sm:left-0"
    >
      <div
        role="toolbar"
        aria-label={`${songs(count)} selected`}
        className="glass-pill pointer-events-auto flex h-12 items-center gap-1 rounded-pill px-2 shadow-lg"
      >
        <span className="px-3 type-callout-emphasized whitespace-nowrap text-primary tabular-nums">{songs(count)} selected</span>
        <button type="button" className={barButton} onClick={() => (clearTrackSelection(), playList(tracks, 0, context))}>
          <Play size={15} /> Play
        </button>
        <button
          type="button"
          className={barButton}
          onClick={() => (clearTrackSelection(), usePlayer.getState().addToQueue(tracks), toast(`Added ${songs(tracks.length)} to the queue`))}
        >
          <PlayLastIcon size={16} /> Add to queue
        </button>
        {desktop?.downloads && (
          <button
            type="button"
            className={barButton}
            onClick={() => (clearTrackSelection(), void downloadAll(`selection:${tracks.map((t) => t.videoId).join(',')}`, async () => tracks))}
          >
            <DownloadIcon size={16} /> Download
          </button>
        )}
        <button ref={more} type="button" aria-label="More actions" className={`${barButton} px-2`} onClick={() => setMenu(more.current)}>
          <MoreHorizontal size={18} />
        </button>
        <button type="button" aria-label="Clear selection" title="Clear selection (Esc)" className={`${barButton} px-2 text-secondary`} onClick={clearTrackSelection}>
          <X size={17} />
        </button>
      </div>
      {menu && (
        <Menu anchor={menu} placement="above-end" onClose={() => setMenu(null)} label="Selected songs" panelClassName="w-[252px]">
          <TracksMenuItems tracks={tracks} source={list.source} onClose={() => setMenu(null)} />
        </Menu>
      )}
    </div>
  );
}
