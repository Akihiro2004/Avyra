import { create } from 'zustand';
import { desktop } from '@/desktop';
import { queryClient } from '@/lib/queryClient';
import type { MusicItem, PlaylistPage, Track } from './types';

/**
 * The listener's own playlists and Local Music albums, kept on this computer
 * (web/desktop/src/collectionsStore.ts; localStorage on the web).
 *
 * A playlist here can hold anything that plays: YouTube songs, Local Music
 * files, addon tracks. It keeps each song as it was when added, so opening it
 * never asks YouTube for anything. YouTube Music's own playlists stay
 * YouTube's: they only ever take YouTube songs (BulkTrackMenu, PlaylistPicker).
 *
 * An album groups Local Music files under a name, artist, year and cover,
 * without touching the files themselves.
 */

/** A playlist on this computer: its id travels the same routes as YouTube's (/playlist/:id). */
export const LOCAL_PLAYLIST_PREFIX = 'AVYRAPL-';
export const isLocalPlaylistId = (id: string) => id.startsWith(LOCAL_PLAYLIST_PREFIX);

interface Entry {
  /** This row's own id, so a song added twice is two rows. */
  entryId: string;
  track: Track;
  addedAt: number;
}

export interface LocalPlaylist {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  entries: Entry[];
}

export interface LocalAlbum {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  /** A small JPEG data URL, or null to use the first song's artwork. */
  cover: string | null;
  /** Local Music ids, in album order. */
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

interface Collections {
  loaded: boolean;
  playlists: LocalPlaylist[];
  albums: LocalAlbum[];
}

export const useCollections = create<Collections>()(() => ({ loaded: false, playlists: [], albums: [] }));

const KEY = 'avyra:collections';
const newId = () => crypto.randomUUID();

/** Only the song itself: no row of YouTube's (removal, history) rides along. */
const snapshot = (t: Track): Track => ({
  videoId: t.videoId,
  title: t.title,
  artists: t.artists.map((a) => ({ name: a.name, id: a.id })),
  album: t.album ? { name: t.album.name, id: t.album.id } : null,
  durationSec: t.durationSec,
  explicit: t.explicit,
  thumbnail: t.thumbnail,
  index: null,
  plays: null,
});

function parse(raw: unknown): Pick<Collections, 'playlists' | 'albums'> {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Collections>;
  const playlists = Array.isArray(o.playlists)
    ? o.playlists.filter((p): p is LocalPlaylist => !!p && typeof p.id === 'string' && isLocalPlaylistId(p.id) && Array.isArray(p.entries))
    : [];
  const albums = Array.isArray(o.albums) ? o.albums.filter((a): a is LocalAlbum => !!a && typeof a.id === 'string' && Array.isArray(a.trackIds)) : [];
  return { playlists, albums };
}

let loading: Promise<void> | null = null;

/** Reads what's saved, once; every reader waits on this. */
export function loadCollections(): Promise<void> {
  loading ??= (async () => {
    let raw: unknown = null;
    try {
      raw = desktop?.collections ? await desktop.collections.get() : JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      raw = null;
    }
    useCollections.setState({ loaded: true, ...parse(raw) });
  })();
  return loading;
}

let writing: ReturnType<typeof setTimeout> | undefined;
function save(): void {
  clearTimeout(writing);
  writing = setTimeout(() => {
    const { playlists, albums } = useCollections.getState();
    const data = { version: 1, playlists, albums };
    if (desktop?.collections) void desktop.collections.set(data);
    else localStorage.setItem(KEY, JSON.stringify(data));
  }, 250);
}

function setPlaylists(change: (all: LocalPlaylist[]) => LocalPlaylist[], touched: string): void {
  useCollections.setState((s) => ({ playlists: change(s.playlists) }));
  save();
  void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', touched] });
}

// ---- Playlists ------------------------------------------------------------------

export function createLocalPlaylist(title: string, description = '', tracks: Track[] = []): string {
  const id = `${LOCAL_PLAYLIST_PREFIX}${newId()}`;
  const now = Date.now();
  const entries = dedupe([], tracks).map((track) => ({ entryId: newId(), track, addedAt: now }));
  setPlaylists((all) => [{ id, title: title.trim() || 'New Playlist', description: description.trim(), createdAt: now, updatedAt: now, entries }, ...all], id);
  return id;
}

export function editLocalPlaylist(id: string, change: { title: string; description: string }): void {
  setPlaylists(
    (all) => all.map((p) => (p.id === id ? { ...p, title: change.title.trim() || p.title, description: change.description.trim(), updatedAt: Date.now() } : p)),
    id,
  );
}

export function deleteLocalPlaylist(id: string): void {
  setPlaylists((all) => all.filter((p) => p.id !== id), id);
}

/** [tracks] not already in [entries], once each, as snapshots — YouTube's "skip duplicates". */
function dedupe(entries: Entry[], tracks: Track[]): Track[] {
  const have = new Set(entries.map((e) => e.track.videoId));
  return tracks.filter((t) => !t.unavailable && !have.has(t.videoId) && have.add(t.videoId)).map(snapshot);
}

/** Adds what isn't there yet; returns how many were added. */
export function addToLocalPlaylist(id: string, tracks: Track[]): number {
  let added = 0;
  setPlaylists(
    (all) =>
      all.map((p) => {
        if (p.id !== id) return p;
        const fresh = dedupe(p.entries, tracks);
        added = fresh.length;
        const now = Date.now();
        return { ...p, updatedAt: now, entries: [...p.entries, ...fresh.map((track) => ({ entryId: newId(), track, addedAt: now }))] };
      }),
    id,
  );
  return added;
}

export function removeFromLocalPlaylist(id: string, entryIds: string[]): void {
  const gone = new Set(entryIds);
  setPlaylists((all) => all.map((p) => (p.id === id ? { ...p, updatedAt: Date.now(), entries: p.entries.filter((e) => !gone.has(e.entryId)) } : p)), id);
}

const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

function duration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${m} min`;
}

/** The playlist as the playlist page shows one, its rows removable like an editable YouTube playlist's. */
export async function localPlaylistPage(id: string): Promise<PlaylistPage> {
  await loadCollections();
  const p = useCollections.getState().playlists.find((x) => x.id === id);
  if (!p) throw new Error('This playlist was deleted');
  const total = p.entries.reduce((sum, e) => sum + (e.track.durationSec ?? 0), 0);
  return {
    id,
    title: p.title,
    subtitle: 'Playlist • On this computer',
    meta: [songs(p.entries.length), total ? duration(total) : null].filter(Boolean).join(' • '),
    description: p.description || null,
    thumbnail: p.entries.find((e) => e.track.thumbnail)?.track.thumbnail ?? null,
    artists: [],
    explicit: false,
    library: null,
    tracks: p.entries.map((e) => ({ ...e.track, removal: { playlistId: id, setVideoId: e.entryId } })),
  };
}

/** The playlists as library cards, newest change first. */
export function localPlaylistItems(playlists: LocalPlaylist[]): MusicItem[] {
  return [...playlists]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((p) => ({
      kind: 'playlist',
      id: p.id,
      title: p.title,
      subtitle: `On this computer • ${songs(p.entries.length)}`,
      artists: [],
      album: null,
      thumbnail: p.entries.find((e) => e.track.thumbnail)?.track.thumbnail ?? null,
      wide: false,
      durationSec: null,
      explicit: false,
    }));
}

/** YouTube's playlist list with this computer's after Liked Music, so both read as one list. */
export function withLocalPlaylists(youtube: MusicItem[], local: MusicItem[]): MusicItem[] {
  const liked = youtube.findIndex((i) => /^(VL)?LM$/.test(i.id));
  return liked < 0 ? [...local, ...youtube] : [...youtube.slice(0, liked + 1), ...local, ...youtube.slice(liked + 1)];
}

// ---- Albums ---------------------------------------------------------------------

export interface AlbumDraft {
  title: string;
  artist: string;
  year: number | null;
  cover: string | null;
  trackIds: string[];
}

function setAlbums(change: (all: LocalAlbum[]) => LocalAlbum[]): void {
  useCollections.setState((s) => ({ albums: change(s.albums) }));
  save();
}

export function createLocalAlbum(draft: AlbumDraft): string {
  const id = newId();
  const now = Date.now();
  setAlbums((all) => [...all, { id, ...clean(draft), createdAt: now, updatedAt: now }]);
  return id;
}

export function editLocalAlbum(id: string, draft: AlbumDraft): void {
  setAlbums((all) => all.map((a) => (a.id === id ? { ...a, ...clean(draft), updatedAt: Date.now() } : a)));
}

export function deleteLocalAlbum(id: string): void {
  setAlbums((all) => all.filter((a) => a.id !== id));
}

const clean = (d: AlbumDraft): AlbumDraft => ({
  title: d.title.trim() || 'Untitled album',
  artist: d.artist.trim(),
  year: d.year && Number.isFinite(d.year) ? Math.round(d.year) : null,
  cover: d.cover,
  trackIds: [...new Set(d.trackIds)],
});

/** A picked image as a square JPEG small enough to keep with the album (600 px). */
export async function coverFromFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(600, side);
  canvas
    .getContext('2d')!
    .drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.86);
}

void loadCollections();
