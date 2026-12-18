import { ArrowUpRight, Compass, Ellipsis, ListMusic, Plus, Settings } from 'lucide-react';
import type { MouseEvent } from 'react';
import { MdOutlineExtension } from 'react-icons/md';
import { useLocation, useNavigate } from 'react-router';
import { PrefetchLink, PrefetchNavLink } from '@/components/PrefetchLink';
import { openItemMenu } from '@/components/music/Lockups';
import { LogoMark } from '@/components/icons/LogoMark';
import {
  AlbumsIcon,
  AllPlaylistsIcon,
  ArtistsIcon,
  DownloadsNavIcon,
  HomeIcon,
  MadeForYouIcon,
  NewIcon,
  RecentlyAddedIcon,
  SearchIcon,
  SongsIcon,
  type NavIconProps,
} from '@/components/icons/NavIcons';
import { FolderClosed as FolderIcon } from 'lucide-react';
import { hrefFor } from '@/components/music/links';
import { isQueueSourceCurrent } from '@/components/music/nowPlayingMatch';
import { PlayingIndicator } from '@/components/music/PlayingIndicator';
import { config } from '@/config';
import { byMostPlayed, usePlaylistPlays } from '@/data/music/playlistPlays';
import { sizedArtwork } from '@/lib/artwork';
import { desktop } from '@/desktop';

import { LIBRARY_SECTIONS, type LibrarySection } from '@/data/music/library';
import { localPlaylistItems, useCollections, withLocalPlaylists } from '@/data/music/collections';
import { useLibraryPlaylists, useSignedIn } from '@/data/music/queries';
import { openCollectionDialog } from './CollectionDialogs';
import { useSpotifyPlaylists } from '@/data/spotify/queries';
import { useExtensionUpdate } from '@/extension/useExtensionUpdate';
import { useSpotifySignedIn } from '@/extension/useSpotifyAuth';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { AccountButton } from './AccountButton';
import {
  getLastNonSettingsHref,
  getLastSearchHref,
  isSettingsPath,
  scrollPageToTop,
} from './navigationMemory';

/** The Mac app's red/yellow/green buttons sit over the sidebar's top-left corner. */
const macWindowButtons = desktop?.platform === 'darwin';

interface NavItem {
  to: string;
  label: string;
  Icon: (props: NavIconProps) => React.ReactNode;
}

// A glyph from another set, in the same 24px box (and colour) as Apple's, so every row's label starts at one line.
const boxed =
  (Glyph: (props: { size?: number; strokeWidth?: number }) => React.ReactNode, scale: number, strokeWidth?: number) =>
  ({ size = 24, className }: NavIconProps) => (
    <span className={className}>
      <Glyph size={Math.round(size * scale)} strokeWidth={strokeWidth} />
    </span>
  );

// Apple's glyphs at a size that makes each one 16px across, as Home's is, so no row looks bigger or smaller.
const evened =
  (Glyph: NavItem['Icon'], size: number) =>
  ({ className }: NavIconProps) => (
    <span className={className}>
      {/* Centred on the 24px box even when drawn larger than it. */}
      <Glyph size={size} className="flex-none" style={{ margin: (24 - size) / 2 }} />
    </span>
  );

// The desktop app's own sidebar; the website keeps BitChord's.
const PRIMARY: NavItem[] = config.desktop
  ? [
      { to: '/home', label: 'Home', Icon: HomeIcon },
      { to: '/search', label: 'Explore', Icon: boxed(Compass, 0.8, 1.8) },
      { to: '/new', label: 'New Releases', Icon: evened(NewIcon, 27) },
    ]
  : [
      { to: '/search', label: 'Search', Icon: SearchIcon },
      { to: '/home', label: 'Home', Icon: HomeIcon },
      { to: '/new', label: 'New', Icon: NewIcon },
    ];

const section = (key: Exclude<LibrarySection, 'playlists'>, Icon: NavItem['Icon']): NavItem => ({
  to: `/library/${key}`,
  label: LIBRARY_SECTIONS[key].title,
  Icon,
});

const LIBRARY: NavItem[] = config.desktop
  ? [
      section('recent', RecentlyAddedIcon),
      // Artists, Albums and Songs, on one page.
      { to: '/collection', label: 'Collection', Icon: evened(AlbumsIcon, 23) },
      section('made-for-you', MadeForYouIcon),
      // Avyra: songs kept on this computer, offline.
      { to: '/local', label: 'Local Music', Icon: boxed(FolderIcon, 0.86, 1.9) },
      { to: '/downloads', label: 'Downloads', Icon: DownloadsNavIcon },
    ]
  : [
      section('recent', RecentlyAddedIcon),
      section('artists', ArtistsIcon),
      section('albums', AlbumsIcon),
      section('songs', SongsIcon),
      section('made-for-you', MadeForYouIcon),
    ];

/** Playlists in the desktop sidebar before "Show More"; the website lists them all. */
const SIDEBAR_PLAYLISTS = config.desktop ? 7 : Infinity;

// A sidebar row; NavLink sets aria-current on the page's own row.
const item =
  'group flex h-9 items-center gap-2.5 mb-0.5 px-2.5 py-1 rounded-[11px] type-body-reduced text-primary transition-[background-color] duration-150 hover:bg-quinary aria-[current=page]:bg-[color-mix(in_srgb,var(--systemPrimary)_10%,transparent)]';
// Apple's glyphs, drawn at 24px (their 24-unit box), which the user preferred to Apple's own 28px.
const icon =
  'inline-grid size-6 flex-none place-items-center transition-colors duration-200 [color:var(--artist-icon,var(--systemPrimary))] group-aria-[current=page]:[color:var(--artist-icon,var(--keyColor))]';
const navLabel = 'min-w-0 truncate';
// "Library", "Playlists" (report §1: 12px/15px 600, secondary, padding 4px 8px).
const sectionHeader = 'mt-4 px-2 py-1 type-callout-emphasized text-secondary';
const list = 'flex flex-col';

function SectionNavLink({
  to,
  end,
  className,
  onNavigate,
  children,
}: {
  to: string;
  end?: boolean;
  className: string;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  const location = useLocation();
  const target = to === '/search' && location.pathname !== '/search' ? getLastSearchHref() : to;
  const targetPath = target.split(/[?#]/)[0] ?? target;
  const sameHref = `${location.pathname}${location.search}` === target;

  return (
    <PrefetchNavLink
      to={target}
      end={end}
      state={{ restoreScroll: true }}
      className={className}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (sameHref) {
          e.preventDefault();
          scrollPageToTop();
          if (targetPath === '/search') {
            document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus();
          }
        }
        onNavigate();
      }}
    >
      {children}
    </PrefetchNavLink>
  );
}

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate: () => void }) {
  return (
    <ul className={list}>
      {items.map(({ to, label, Icon }) => (
        <li key={to}>
          <SectionNavLink to={to} className={item} onNavigate={onNavigate}>
            <Icon size={24} className={icon} />
            <span className={navLabel}>{label}</span>
          </SectionNavLink>
        </li>
      ))}
    </ul>
  );
}

/** Library and Playlists (report §1), once YouTube requests are made as the user. */
function LibraryNav({ onNavigate, signedIn }: { onNavigate: () => void; signedIn: boolean }) {
  const youtube = useLibraryPlaylists();
  const local = useCollections((s) => s.playlists);
  // One list: YouTube Music's playlists with this computer's after Liked Music.
  const plays = usePlaylistPlays((s) => s.plays);
  const listed = withLocalPlaylists(youtube.data ?? [], localPlaylistItems(local));
  const all = config.desktop ? byMostPlayed(listed, plays) : listed;
  const shown = all.slice(0, SIDEBAR_PLAYLISTS);
  const activeSource = usePlayer((s) => (s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null));
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  return (
    <>
      {signedIn && (
        <>
          <h2 className={sectionHeader}>Library</h2>
          <NavList items={LIBRARY} onNavigate={onNavigate} />
        </>
      )}
      <div className="flex items-center justify-between pr-1">
        <h2 className={sectionHeader}>Playlists</h2>
        <button
          type="button"
          className="mt-4 grid size-6 place-items-center rounded-full text-secondary transition-colors hover:bg-quinary hover:text-primary"
          aria-label="New Playlist"
          title="New Playlist"
          onClick={() => openCollectionDialog({ kind: 'new-playlist', tracks: [] })}
        >
          <Plus size={16} strokeWidth={2.2} />
        </button>
      </div>
      <ul className={list}>
        {signedIn && (
          <li>
            <SectionNavLink to="/library/playlists" className={item} onNavigate={onNavigate}>
              <AllPlaylistsIcon size={24} className={icon} />
              <span className={navLabel}>{LIBRARY_SECTIONS.playlists.title}</span>
            </SectionNavLink>
          </li>
        )}
        {shown.map((playlist) => {
          const isCurrent = isQueueSourceCurrent(activeSource, 'playlist', playlist.id);
          return (
            <li key={playlist.id} onContextMenu={openItemMenu(playlist)}>
              <SectionNavLink to={hrefFor(playlist) ?? '/library/playlists'} className={item} onNavigate={onNavigate}>
                {config.desktop ? (
                  <PlaylistCover url={playlist.thumbnail} />
                ) : (
                  <span className={icon}>
                    <ListMusic size={17} strokeWidth={1.8} />
                  </span>
                )}
                <span className={navLabel}>{playlist.title}</span>
                {isCurrent && (
                  <PlayingIndicator
                    playing={playing}
                    plate={false}
                    className="ml-auto shrink-0 [color:var(--artist-icon,var(--keyColor))]"
                  />
                )}
              </SectionNavLink>
            </li>
          );
        })}
        {all.length > SIDEBAR_PLAYLISTS && (
          <li>
            {/* A row like the playlists above: a cover-sized tile, then the label. */}
            <SectionNavLink to="/library/playlists" className={`${item} text-secondary! hover:text-primary! aria-[current=page]:bg-transparent! aria-[current=page]:hover:bg-quinary!`} onNavigate={onNavigate}>
              <span className="grid size-6 flex-none place-items-center rounded-[5px] bg-quinary transition-colors duration-150 group-hover:bg-quaternary">
                <Ellipsis size={15} strokeWidth={2.4} />
              </span>
              <span className={navLabel}>Show More</span>
            </SectionNavLink>
          </li>
        )}
      </ul>
    </>
  );
}

/** A playlist's own cover, or the list glyph while it has none. */
function PlaylistCover({ url }: { url: string | null }) {
  return url ? (
    <img
      src={sizedArtwork(url, 24)}
      alt=""
      loading="lazy"
      className="size-6 flex-none rounded-[5px] object-cover shadow-[0_0_0_0.5px_var(--systemQuaternary)]"
    />
  ) : (
    <span className={icon}>
      <ListMusic size={17} strokeWidth={1.8} />
    </span>
  );
}

/** Spotify's playlists, once the extension can read them as the user (prompt §7.1). */
function SpotifyNav({ onNavigate }: { onNavigate: () => void }) {
  const playlists = useSpotifyPlaylists();
  const activeSource = usePlayer((s) => (s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null));
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  return (
    <>
      <h2 className={sectionHeader}>Spotify</h2>
      <ul className={list}>
        <li>
          <SectionNavLink to="/spotify" end className={item} onNavigate={onNavigate}>
            <AllPlaylistsIcon size={24} className={icon} />
            <span className={navLabel}>All Spotify Playlists</span>
          </SectionNavLink>
        </li>
        {playlists.data?.map((playlist) => {
          const isCurrent = isQueueSourceCurrent(activeSource, 'spotify-playlist', playlist.id);
          return (
            <li key={playlist.id}>
              <SectionNavLink to={`/spotify/playlist/${encodeURIComponent(playlist.id)}`} className={item} onNavigate={onNavigate}>
                <span className={icon}>
                  <ListMusic size={17} strokeWidth={1.8} />
                </span>
                <span className={navLabel}>{playlist.name}</span>
                {isCurrent && (
                  <PlayingIndicator
                    playing={playing}
                    plate={false}
                    className="ml-auto shrink-0 [color:var(--artist-icon,var(--keyColor))]"
                  />
                )}
              </SectionNavLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The left glass sidebar (report §1). */
export function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const drawerOpen = useUi((s) => s.drawerOpen);
  const setDrawerOpen = useUi((s) => s.setDrawerOpen);
  const update = useExtensionUpdate();
  const signedIn = useSignedIn();
  const spotifySignedIn = useSpotifySignedIn();
  const close = () => setDrawerOpen(false);
  const inSettings = isSettingsPath(location.pathname);

  return (
    <>
      {/* Below 484px the sidebar is a drawer opened from the top bar's menu button. */}
      <nav
        className="glass-pill absolute inset-y-0 left-0 z-(--z-web-chrome) flex w-(--web-navigation-width) flex-col overflow-hidden rounded-none shadow-none! [contain:layout_style] after:shadow-[inset_-1px_0_0_var(--glassMaterialInnerStroke)]! max-sm:w-[min(280px,100vw)] max-sm:-translate-x-full max-sm:transition-transform max-sm:duration-(--duration-panel) max-sm:ease-panel max-sm:will-change-transform max-sm:data-[open=true]:translate-none"
        data-open={drawerOpen}
        aria-label="Main"
      >
        <div className={`relative z-1 ${macWindowButtons ? 'mt-9' : 'mt-1'} flex h-15 items-center px-4.5`}>
          <PrefetchLink
            to="/home"
            state={{ restoreScroll: true }}
            className="inline-flex items-center gap-2 rounded-[6px]"
            aria-label="Avyra, Home"
            onClick={(e) => {
              if (location.pathname === '/home') {
                e.preventDefault();
                scrollPageToTop();
              }
              close();
            }}
          >
            {/* White on dark, as Apple's own wordmark; tints to the artist's colour on artist pages while leaving the text primary. */}
            <LogoMark size={22} className="transition-colors duration-200 [color:var(--artist-icon,var(--systemPrimary))]" />
            <span className="type-[700_19px/24px] tracking-[-0.01em]">Avyra</span>
          </PrefetchLink>
        </div>
        <div className="relative z-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-1 [mask-image:linear-gradient(180deg,transparent_0%,#000_10px,#000_calc(100%-12px),transparent_100%)] [scrollbar-width:none]">
          <NavList items={PRIMARY} onNavigate={close} />
          <LibraryNav onNavigate={close} signedIn={signedIn} />
          {spotifySignedIn && <SpotifyNav onNavigate={close} />}
        </div>
        <div className={`relative z-1 flex flex-col gap-2 px-3 pt-2.5 ${config.desktop ? 'pb-2' : 'pb-4'}`}>
          {!config.desktop && (
            <SectionNavLink to="/extension" className={item} onNavigate={close}>
              {/* Chrome's own toolbar glyph for extensions (Material "extension"). */}
              <span className={icon}>
                <MdOutlineExtension size={18} />
              </span>
              <span className={navLabel}>Avyra Extension</span>
              {update.state === 'available' && (
                <span className="ml-auto rounded-[10px] bg-key px-[7px] py-0.5 type-subhead-emphasized text-white" title={`Version ${update.latest.version} is available`}>
                  Update
                </span>
              )}
            </SectionNavLink>
          )}
          {!config.desktop && <AccountButton />}
          <div className="flex items-center justify-between gap-2">
            {config.desktop ? (
              <div className="min-w-0 flex-1">
                <AccountButton />
              </div>
            ) : (
              <a className="inline-flex items-center gap-1 ps-1 type-callout text-primary hover:underline" href={config.androidAppUrl} target="_blank" rel="noreferrer">
                <span>Get the Android app</span>
                <ArrowUpRight size={14} strokeWidth={2} className="transition-colors duration-200 [color:var(--artist-icon,currentColor)]" />
              </a>
            )}
            <PrefetchNavLink
              to="/settings"
              className="grid size-7 flex-none place-items-center rounded-nav text-secondary hover:bg-quinary hover:text-primary aria-[current=page]:bg-quinary aria-[current=page]:text-primary"
              aria-label={inSettings ? 'Close Settings' : 'Settings'}
              title={inSettings ? 'Back to previous page' : 'Settings'}
              onClick={(e) => {
                if (inSettings) {
                  e.preventDefault();
                  navigate(getLastNonSettingsHref(), { state: { restoreScroll: true } });
                }
                close();
              }}
            >
              <Settings size={17} strokeWidth={1.9} className="transition-colors duration-200 [color:var(--artist-icon,currentColor)]" />
            </PrefetchNavLink>
          </div>
        </div>
      </nav>
      {drawerOpen && <div className="absolute inset-0 z-[calc(var(--z-web-chrome)-1)] hidden bg-scrim max-sm:block" onClick={close} aria-hidden="true" />}
    </>
  );
}
