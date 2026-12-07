import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, FolderPlus, RefreshCw, Search } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import type { LocalTrack } from '@/desktop';
import { addMusicFolder, loadLocalMusic, rescanLocalMusic, useLocalMusic } from '@/playback/localMusic';
import { seeAllTracks } from './pageStyles';

type Tab = 'songs' | 'albums' | 'artists';
type Filter = { kind: 'album' | 'artist'; name: string } | null;

const albumArtist = (t: LocalTrack) => t.local.albumArtist ?? t.artists[0]?.name ?? 'Unknown artist';
const byAlbumOrder = (a: LocalTrack, b: LocalTrack) => (a.index ?? 999) - (b.index ?? 999) || a.title.localeCompare(b.title);

interface Group {
  name: string;
  subtitle: string;
  art: string | null;
  tracks: LocalTrack[];
}

function groupBy(tracks: LocalTrack[], key: (t: LocalTrack) => string[], subtitle: (ts: LocalTrack[]) => string): Group[] {
  const groups = new Map<string, LocalTrack[]>();
  for (const t of tracks) for (const k of key(t)) groups.set(k, [...(groups.get(k) ?? []), t]);
  return [...groups.entries()]
    .map(([name, ts]) => ({ name, subtitle: subtitle(ts), art: ts.find((t) => t.thumbnail)?.thumbnail ?? null, tracks: ts }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

// The app's own controls: the Search page's segmented picker and field, and the round grey icon button.
const segment =
  'rounded-[7px] px-3 py-[3px] type-callout-emphasized text-secondary aria-pressed:bg-segmented-selected aria-pressed:text-primary aria-pressed:shadow-[0_1px_3px_rgb(0_0_0/0.12)]';
const iconButton =
  'inline-grid size-9 flex-none place-items-center rounded-full bg-quinary text-primary transition-colors duration-150 hover:bg-quaternary disabled:opacity-50';
const textButton =
  'inline-flex h-9 items-center gap-1.5 rounded-pill bg-quinary px-3.5 type-callout-emphasized text-primary transition-colors duration-150 hover:bg-quaternary';

function Cover({ art, name, round = false }: { art: string | null; name: string; round?: boolean }) {
  return art ? (
    <img src={art} alt="" loading="lazy" className={`aspect-square w-full object-cover shadow-[0_4px_14px_rgb(0_0_0/0.25)] ${round ? 'rounded-full' : 'rounded-[10px]'}`} />
  ) : (
    <div
      className={`grid aspect-square w-full place-items-center bg-[linear-gradient(135deg,#5B173F,#C93672_55%,#FF7A45)] type-title-1-emphasized text-white/90 ${round ? 'rounded-full' : 'rounded-[10px]'}`}
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

/** Local Music: the listener's own files, by song, album and artist (desktop app). */
export default function LocalMusicPage() {
  const library = useLocalMusic((s) => s.library);
  const busy = useLocalMusic((s) => s.busy);
  const [tab, setTab] = useState<Tab>('songs');
  const [filter, setFilter] = useState<Filter>(null);
  const [query, setQuery] = useState('');
  useEffect(loadLocalMusic, []);

  const tracks = library?.tracks ?? [];
  const q = query.trim().toLowerCase();
  const matching = useMemo(
    () =>
      !q
        ? tracks
        : tracks.filter((t) =>
            [t.title, t.album?.name, ...t.artists.map((a) => a.name)].some((s) => s?.toLowerCase().includes(q)),
          ),
    [tracks, q],
  );
  const albums = useMemo(
    () => groupBy(matching, (t) => (t.album ? [t.album.name] : []), (ts) => albumArtist(ts[0]!)),
    [matching],
  );
  const artists = useMemo(
    () =>
      groupBy(
        matching,
        (t) => (t.artists.length ? t.artists.map((a) => a.name) : ['Unknown artist']),
        (ts) => `${ts.length} ${ts.length === 1 ? 'song' : 'songs'}`,
      ),
    [matching],
  );
  const shown = useMemo(() => {
    if (!filter) return matching;
    const list = matching.filter((t) =>
      filter.kind === 'album' ? t.album?.name === filter.name : t.artists.some((a) => a.name === filter.name) || (!t.artists.length && filter.name === 'Unknown artist'),
    );
    return filter.kind === 'album' ? [...list].sort(byAlbumOrder) : list;
  }, [matching, filter]);

  const empty = library && !tracks.length;
  const pick = (next: Tab) => {
    setTab(next);
    setFilter(null);
  };

  return (
    <>
      <PageHeader title={filter ? filter.name : 'Local Music'} />
      <div className="mx-(--body-gutter) mt-2 flex flex-wrap items-center gap-3">
        {filter ? (
          <button type="button" className={textButton} onClick={() => setFilter(null)}>
            <ChevronLeft size={16} strokeWidth={2.2} /> {filter.kind === 'album' ? 'Albums' : 'Artists'}
          </button>
        ) : (
          <div className="inline-flex gap-0.5 rounded-[9px] bg-segmented p-0.5" role="group" aria-label="Show">
            {(['songs', 'albums', 'artists'] as const).map((t) => (
              <button key={t} type="button" className={segment} aria-pressed={tab === t} onClick={() => pick(t)}>
                {t === 'songs' ? 'Songs' : t === 'albums' ? 'Albums' : 'Artists'}
                <span className="ms-1.5 font-normal text-tertiary">{t === 'songs' ? matching.length : t === 'albums' ? albums.length : artists.length}</span>
              </button>
            ))}
          </div>
        )}
        <div className="relative ms-auto flex w-[min(260px,100%)] items-center">
          <Search size={15} strokeWidth={2.4} className="pointer-events-none absolute left-2.5 text-secondary" aria-hidden="true" />
          <input
            type="search"
            className="h-9 w-full rounded-pill border border-search-border bg-page pt-1.5 pr-3 pb-[5px] pl-7 type-body text-primary outline-none placeholder:text-tertiary focus-visible:border-key [&::-webkit-search-cancel-button]:hidden"
            placeholder="Search your music"
            aria-label="Search your music"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <button type="button" className={iconButton} disabled={busy} aria-label="Rescan folders" title={busy ? 'Scanning…' : 'Rescan folders'} onClick={() => void rescanLocalMusic()}>
          <RefreshCw size={17} strokeWidth={2.1} className={busy ? 'animate-spin' : ''} />
        </button>
        <Link to="/settings/local-music" className={iconButton} aria-label="Music folders" title="Music folders">
          <FolderPlus size={17} strokeWidth={2.1} />
        </Link>
      </div>

      {!library ? (
        <EmptyState title="Reading your music…" />
      ) : empty ? (
        <div className="flex flex-col items-center">
          <EmptyState
            title="No music found"
            detail={`Avyra looks in ${library.folders.length ? library.folders.join(', ') : 'no folders yet'}. Add the folders that hold your music.`}
          />
          <button type="button" className={textButton} onClick={() => void addMusicFolder()}>
            <FolderPlus size={16} /> Add a folder
          </button>
        </div>
      ) : filter || tab === 'songs' ? (
        shown.length ? (
          <div className={seeAllTracks}>
            <TrackList
              tracks={shown}
              variant={filter?.kind === 'album' ? 'album' : 'playlist'}
              source={{ title: filter?.name ?? 'Local Music', type: 'library', id: 'local' }}
            />
          </div>
        ) : (
          <EmptyState title="No songs match" />
        )
      ) : (
        <ul className="mx-(--body-gutter) mt-6 grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-x-5 gap-y-6">
          {(tab === 'albums' ? albums : artists).map((g) => (
            <li key={g.name}>
              <button type="button" className="group w-full text-left" onClick={() => setFilter({ kind: tab === 'albums' ? 'album' : 'artist', name: g.name })}>
                <div className="transition-transform duration-200 group-hover:scale-[1.02]">
                  <Cover art={g.art} name={g.name} round={tab === 'artists'} />
                </div>
                <div className={`mt-2 truncate type-body-emphasized ${tab === 'artists' ? 'text-center' : ''}`}>{g.name}</div>
                <div className={`truncate type-callout text-secondary ${tab === 'artists' ? 'text-center' : ''}`}>{g.subtitle}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
