import { useCallback, useState, type ReactNode } from 'react';
import { NOT_ALLOWED, partyLabels, startPartyWith, usePartyMenu } from '@/party/partyMenu';
import { useNavigate } from 'react-router';
import {
  Link2,
  ListMusic,
  Play,
  Shuffle,
  SkipBack,
  SkipForward,
  Pause,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import { AlbumIcon, ArtistIcon, DownloadIcon, PlayLastIcon, PlayNextIcon, RadioIcon } from '@/components/icons/MenuIcons';
import { Menu, MenuHeader, MenuItem, MenuSeparator, type MenuPlacement } from '@/components/Menu';
import { hrefFor } from '@/components/music/links';
import { playList, shuffleList, type ListContext } from '@/components/music/play';
import { TracksMenuItems } from '@/components/music/BulkTrackMenu';
import { TrackMenuItems } from '@/components/music/TrackMenu';
import { fetchPlaylist } from '@/data/music/api';
import { isLocalPlaylistId } from '@/data/music/collections';
import { openCollectionDialog } from './CollectionDialogs';
import { albumQuery, artistQuery } from '@/data/music/queries';
import type { MusicItem, Track } from '@/data/music/types';
import { desktop } from '@/desktop';
import { queryClient } from '@/lib/queryClient';
import { downloadAll } from '@/playback/download';
import { closeContextMenu, useContextMenu } from '@/state/contextMenu';
import { usePlayer } from '@/state/player';
import { copyText, toast } from '@/state/toast';
import { useUi } from '@/state/ui';

const MENU_WIDTH = 252;
const PLAYLIST_CAP = 1000;

/** Which way the menu opens from the pointer: away from the window's nearer edges. */
function placementAt(x: number, y: number): MenuPlacement {
  const up = y > window.innerHeight * 0.55;
  const left = x + MENU_WIDTH + 8 > window.innerWidth;
  return `${up ? 'above' : 'below'}-${left ? 'end' : 'start'}`;
}

/** The songs behind a card, and how the queue should name them. */
async function tracksOf(item: MusicItem): Promise<{ tracks: Track[]; context: ListContext }> {
  if (item.kind === 'album') {
    const album = await queryClient.fetchQuery(albumQuery(item.id));
    return {
      tracks: album.tracks,
      context: { source: { title: album.title, type: 'album', id: album.id }, fallbackArtwork: album.thumbnail, fallbackArtists: album.artists },
    };
  }
  if (item.kind === 'playlist') {
    const { page, more } = await fetchPlaylist(item.id);
    const tracks = [...page.tracks];
    for (let next = more; next && tracks.length < PLAYLIST_CAP; ) {
      const chunk = await next();
      tracks.push(...chunk.data);
      next = chunk.next;
    }
    return { tracks, context: { source: { title: page.title, type: 'playlist', id: item.id } } };
  }
  const artist = await queryClient.fetchQuery(artistQuery(item.id));
  return { tracks: artist.topSongs, context: { source: { title: artist.name, type: 'other', id: artist.id } } };
}

/** YouTube Music's own address for a card, for Copy Link. */
function linkFor(item: MusicItem): string | null {
  if (item.kind === 'album') return `https://music.youtube.com/browse/${item.id}`;
  if (item.kind === 'playlist' && isLocalPlaylistId(item.id)) return null;
  if (item.kind === 'playlist') return `https://music.youtube.com/playlist?list=${item.id.replace(/^VL/, '')}`;
  if (item.kind === 'artist') return `https://music.youtube.com/channel/${item.id}`;
  return null;
}

/** An album, playlist or artist: play it, queue it, open it, keep it. */
function ItemMenuItems({ item, onClose }: { item: MusicItem; onClose: () => void }) {
  const navigate = useNavigate();
  const href = hrefFor(item);
  const playable = item.kind === 'album' || item.kind === 'playlist' || item.kind === 'artist';
  const link = linkFor(item);
  const noun = item.kind === 'artist' ? 'top songs' : item.kind;
  const party = usePartyMenu();
  const labels = partyLabels(party.inParty);
  const playGate = { disabled: !party.canPlayNow, description: party.canPlayNow ? null : NOT_ALLOWED };
  const queueGate = { disabled: !party.canQueue, description: party.canQueue ? null : NOT_ALLOWED };

  const withTracks = (run: (tracks: Track[], context: ListContext) => void, failed: string) => {
    onClose();
    tracksOf(item)
      .then(({ tracks, context }) => (tracks.length ? run(tracks, context) : toast('Nothing to play here')))
      .catch(() => toast(failed));
  };

  return (
    <>
      <MenuHeader>{item.title}</MenuHeader>
      {playable && (
        <>
          <MenuItem icon={<Play size={16} />} {...playGate} onSelect={() => withTracks((t, c) => playList(t, 0, c), `Couldn’t play this ${noun}`)}>
            {labels.play}
          </MenuItem>
          <MenuItem icon={<Shuffle size={16} />} {...playGate} onSelect={() => withTracks((t, c) => shuffleList(t, c), `Couldn’t play this ${noun}`)}>
            {labels.shuffle}
          </MenuItem>
          <MenuItem
            icon={<PlayNextIcon size={17} />}
            {...queueGate}
            onSelect={() =>
              withTracks((t) => (usePlayer.getState().playNext(t), toast(`${t.length} songs ${party.inParty ? 'playing next in the party' : 'playing next'}`)), 'Couldn’t queue it')
            }
          >
            {labels.playNext}
          </MenuItem>
          <MenuItem
            icon={<PlayLastIcon size={17} />}
            {...queueGate}
            onSelect={() =>
              withTracks((t) => (usePlayer.getState().addToQueue(t), toast(`Added ${t.length} songs to the ${party.inParty ? 'party queue' : 'queue'}`)), 'Couldn’t queue it')
            }
          >
            {labels.addToQueue}
          </MenuItem>
          {!party.inParty && (
            <MenuItem
              icon={<Users size={17} />}
              description="Play it with friends, in sync"
              onSelect={() => withTracks((t, c) => void startPartyWith(() => playList(t, 0, c), navigate), `Couldn’t play this ${noun}`)}
            >
              Start Listen Together
            </MenuItem>
          )}
          {item.kind === 'artist' && (
            <MenuItem
              icon={<RadioIcon size={17} />}
              onSelect={() =>
                withTracks((t) => void usePlayer.getState().startRadio(t[0]!).catch(() => toast('Couldn’t start a radio')), 'Couldn’t start a radio')
              }
            >
              Start radio
            </MenuItem>
          )}
          {desktop?.downloads && item.kind !== 'artist' && (
            <MenuItem
              icon={<DownloadIcon size={17} />}
              onSelect={() => {
                onClose();
                void downloadAll(`${item.kind}:${item.id}`, async () => (await tracksOf(item)).tracks);
              }}
            >
              Download all
            </MenuItem>
          )}
          <MenuSeparator />
        </>
      )}
      {href && (
        <MenuItem
          icon={item.kind === 'artist' ? <ArtistIcon size={17} /> : item.kind === 'album' ? <AlbumIcon size={17} /> : <ListMusic size={16} />}
          onSelect={() => (onClose(), useUi.getState().setFullScreen(false), navigate(href))}
        >
          {item.kind === 'artist' ? 'Open artist' : item.kind === 'album' ? 'Open album' : 'Open'}
        </MenuItem>
      )}
      {link && (
        <MenuItem icon={<Link2 size={16} />} onSelect={() => (onClose(), void copyText(link, 'Link copied'))}>
          Copy link
        </MenuItem>
      )}
      {item.kind === 'playlist' && isLocalPlaylistId(item.id) && (
        <>
          <MenuItem icon={<Pencil size={15} />} onSelect={() => (onClose(), openCollectionDialog({ kind: 'edit-playlist', id: item.id }))}>
            Rename…
          </MenuItem>
          <MenuItem icon={<Trash2 size={15} />} onSelect={() => (onClose(), openCollectionDialog({ kind: 'delete-playlist', id: item.id }))}>
            Delete playlist…
          </MenuItem>
        </>
      )}
    </>
  );
}

/** Play/Pause, Previous, Next: the app menu's top, and the player bar's. */
function TransportItems() {
  const hasTrack = usePlayer((s) => s.nowPlaying !== null);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const hasNext = usePlayer((s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0));
  const player = usePlayer.getState();
  const run = (fn: () => void) => () => (closeContextMenu(), fn());
  return (
    <>
      <MenuItem icon={playing ? <Pause size={16} /> : <Play size={16} />} disabled={!hasTrack} onSelect={run(player.togglePlay)}>
        {playing ? 'Pause' : 'Play'}
      </MenuItem>
      <MenuItem icon={<SkipBack size={16} />} disabled={!hasTrack} onSelect={run(player.previous)}>
        Previous
      </MenuItem>
      <MenuItem icon={<SkipForward size={16} />} disabled={!hasTrack || !hasNext} onSelect={run(player.next)}>
        Next
      </MenuItem>
    </>
  );
}

/**
 * The right-click menu, opened at the pointer by whatever was clicked
 * (state/contextMenu.ts). Mounted once in AppShell. Only items with a menu of their
 * own open one; empty space keeps no menu.
 */
export function ContextMenuHost() {
  const at = useContextMenu((s) => s.at);
  const target = useContextMenu((s) => s.target);
  const id = useContextMenu((s) => s.id);
  // The anchor remembers which open it was placed for. A second right-click while a menu is open
  // renders once with the previous anchor still in state; the Menu measures its anchor as it
  // mounts, so it would open at the first click. It waits for its own anchor instead.
  const [anchor, setAnchor] = useState<{ el: HTMLDivElement; id: number } | null>(null);
  const anchorRef = useCallback((el: HTMLDivElement | null) => setAnchor(el ? { el, id } : null), [id]);

  if (!at || !target) return null;
  const placement = placementAt(at.x, at.y);
  let body: ReactNode;
  let label = 'Menu';
  if (target.kind === 'track') {
    label = target.track.title;
    body = (
      <TrackMenuItems
        track={target.track}
        variant={target.nowPlaying ? 'now-playing' : 'outside'}
        source={target.source ?? null}
        onClose={closeContextMenu}
        lead={
          target.lead ??
          (target.nowPlaying ? (
            <TransportItems />
          ) : target.play && (
            <MenuItem icon={<Play size={16} />} onSelect={() => (closeContextMenu(), target.play!())}>
              Play
            </MenuItem>
          ))
        }
      />
    );
  } else if (target.kind === 'tracks') {
    label = `${target.tracks.length} songs`;
    body = <TracksMenuItems tracks={target.tracks} source={target.source} onClose={closeContextMenu} />;
  } else {
    label = target.item.title;
    body = <ItemMenuItems item={target.item} onClose={closeContextMenu} />;
  }

  return (
    <>
      {/* The point the menu grows from. */}
      <div key={`a${id}`} ref={anchorRef} aria-hidden="true" className="pointer-events-none fixed size-px" style={{ left: at.x, top: at.y }} />
      {anchor?.id === id && (
        <Menu key={id} anchor={anchor.el} placement={placement} onClose={closeContextMenu} label={label} panelClassName="w-[252px]">
          {body}
        </Menu>
      )}
    </>
  );
}
