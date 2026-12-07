import { app, dialog, shell, type BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, normalize, relative, sep } from 'node:path';
import { appRoot, ensureAppFolders, systemPath } from './appPaths';

/**
 * Local Music (the phone's LocalMediaRepository): the listener's own audio
 * files, from the folders they choose (their Music folder to begin with).
 * Tags and embedded cover art are read with music-metadata; the index keeps
 * each file's size and time, so a rescan only reads what changed. Songs play
 * through avyra-local://track/<id> and covers come from avyra-local://art/<file>.
 *
 * A song's id is an addon-style key (src:local::<hash>), so the page treats
 * it like an addon row: no YouTube likes, radio or links for a file.
 */
const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.webm', '.alac', '.mp4', '.wma', '.aiff', '.aif']);
// Chromium decodes these; the rest are listed and refused rather than failing silently.
const PLAYABLE = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.webm', '.alac', '.mp4']);
/** Shorter than this is a ringtone or a sound effect (the phone's isEligibleLocalMusic). */
const MIN_SECONDS = 20;
const PARSE_AT_ONCE = 4;

export interface LocalTrack {
  videoId: string;
  title: string;
  artists: { name: string; id: null }[];
  album: { name: string; id: null } | null;
  durationSec: number | null;
  explicit: false;
  thumbnail: string | null;
  index: number | null;
  plays: null;
  /** Extra, for the Local Music page. */
  local: { path: string; ext: string; year: number | null; albumArtist: string | null; addedAt: number };
}

interface Entry {
  size: number;
  mtimeMs: number;
  track: LocalTrack | null;
}

interface Settings {
  folders: string[];
}

interface Index {
  entries: Record<string, Entry>;
  scannedAt: number;
}

const configPath = () => join(ensureAppFolders(), 'config', 'local-music.json');
const indexPath = () => join(appRoot(), 'cache', 'local-library.json');
const artDir = () => join(ensureAppFolders(), 'thumbnails');

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}
function writeJson(path: string, value: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(value));
  renameSync(`${path}.tmp`, path);
}

let settings: Settings | null = null;
function settingsNow(): Settings {
  settings ??= readJson<Settings>(configPath(), { folders: [systemPath('music')].filter((f): f is string => !!f) });
  if (!Array.isArray(settings.folders)) settings.folders = [];
  return settings;
}

let index: Index | null = null;
function indexNow(): Index {
  index ??= readJson<Index>(indexPath(), { entries: {}, scannedAt: 0 });
  return index;
}

/** path → id, and back. The id survives a rescan, so queues and history keep working. */
export const localKey = (path: string) => `src:local::${createHash('sha1').update(normalize(path).toLowerCase()).digest('hex').slice(0, 20)}`;
let byId: Map<string, string> | null = null;
function pathsById(): Map<string, string> {
  if (!byId) {
    byId = new Map();
    for (const [path, entry] of Object.entries(indexNow().entries)) if (entry.track) byId.set(entry.track.videoId, path);
  }
  return byId;
}

/** A Local Music song's file, for avyra-local://track/<id>. */
export function libraryFile(videoId: string): string | null {
  const path = pathsById().get(videoId);
  return path && existsSync(path) ? path : null;
}

/** A cover written by the scan, for avyra-local://art/<file>. */
export function artFile(name: string): string | null {
  if (!/^[0-9a-f]{20}\.(jpg|png|webp)$/.test(name)) return null;
  const path = join(artDir(), name);
  return existsSync(path) ? path : null;
}

/** Every audio file under [folder], skipping hidden folders and Avyra's own (downloads, cache). */
async function walk(folder: string, out: string[], own: string): Promise<void> {
  let items;
  try {
    items = await readdir(folder, { withFileTypes: true });
  } catch {
    return;
  }
  for (const item of items) {
    if (item.name.startsWith('.') || item.name.startsWith('$')) continue;
    const path = join(folder, item.name);
    if (item.isDirectory()) {
      const rel = relative(own, path);
      if (rel === '' || (!rel.startsWith('..') && !rel.includes(`..${sep}`) && !rel.startsWith(sep))) continue;
      await walk(path, out, own);
    } else if (item.isFile() && AUDIO.has(extname(item.name).toLowerCase())) {
      out.push(path);
    }
  }
}

const clean = (s: string | undefined | null) => (s ?? '').replace(/\u0000/g, '').trim() || null;

/** "01 - Artist - Title" → its parts, for files without tags. */
export function guessFromName(file: string): { title: string; artist: string | null } {
  const name = basename(file, extname(file))
    .replace(/^\d{1,3}[\s.\-_]+/, '')
    .replace(/_/g, ' ')
    .trim();
  const dash = name.indexOf(' - ');
  return dash > 0 ? { artist: name.slice(0, dash).trim(), title: name.slice(dash + 3).trim() || name } : { artist: null, title: name };
}

async function readTrack(path: string, mtimeMs: number): Promise<LocalTrack | null> {
  const ext = extname(path).toLowerCase();
  if (!PLAYABLE.has(ext)) return null;
  const { parseFile } = await import('music-metadata');
  let meta: Awaited<ReturnType<typeof parseFile>> | null = null;
  try {
    meta = await parseFile(path, { duration: true });
  } catch {
    meta = null; // an untagged or odd file still plays; it's named from its file name
  }
  const durationSec = meta?.format.duration ? Math.round(meta.format.duration) : null;
  if (durationSec !== null && durationSec < MIN_SECONDS) return null;
  const common = meta?.common;
  const guess = guessFromName(path);
  const artistNames = (common?.artists?.length ? common.artists : [common?.artist ?? guess.artist])
    .flatMap((a) => (a ? a.split(/\s*;\s*/) : []))
    .map(clean)
    .filter((a): a is string => !!a);
  let thumbnail: string | null = null;
  const picture = common?.picture?.[0];
  if (picture?.data?.length) {
    const ext = picture.format.includes('png') ? 'png' : picture.format.includes('webp') ? 'webp' : 'jpg';
    const name = `${createHash('sha1').update(picture.data).digest('hex').slice(0, 20)}.${ext}`;
    const file = join(artDir(), name);
    if (!existsSync(file)) await writeFile(file, picture.data).catch(() => {});
    thumbnail = `avyra-local://art/${name}`;
  }
  const album = clean(common?.album);
  return {
    videoId: localKey(path),
    title: clean(common?.title) ?? guess.title,
    artists: artistNames.map((name) => ({ name, id: null })),
    album: album ? { name: album, id: null } : null,
    durationSec,
    explicit: false,
    thumbnail,
    index: common?.track?.no ?? null,
    plays: null,
    local: { path, ext: ext.slice(1), year: common?.year ?? null, albumArtist: clean(common?.albumartist), addedAt: Math.round(mtimeMs) },
  };
}

let scanning: Promise<LibraryState> | null = null;

export interface LibraryState {
  folders: string[];
  tracks: LocalTrack[];
  scannedAt: number;
  scanning: boolean;
}

function stateNow(): LibraryState {
  const tracks = Object.values(indexNow().entries)
    .map((e) => e.track)
    .filter((t): t is LocalTrack => !!t)
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return { folders: settingsNow().folders, tracks, scannedAt: indexNow().scannedAt, scanning: scanning !== null };
}

export function libraryGet(): LibraryState {
  return stateNow();
}

/** Walks the folders: new and changed files are read, removed ones dropped. One scan at a time. */
export function libraryScan(): Promise<LibraryState> {
  scanning ??= (async () => {
    try {
      const own = appRoot();
      const files: string[] = [];
      for (const folder of settingsNow().folders) await walk(folder, files, own);
      const old = indexNow().entries;
      const entries: Record<string, Entry> = {};
      let at = 0;
      const work = async () => {
        while (at < files.length) {
          const path = files[at++]!;
          const info = await stat(path).catch(() => null);
          if (!info) continue;
          const known = old[path];
          entries[path] =
            known && known.size === info.size && known.mtimeMs === info.mtimeMs
              ? known
              : { size: info.size, mtimeMs: info.mtimeMs, track: await readTrack(path, info.mtimeMs).catch(() => null) };
        }
      };
      await Promise.all(Array.from({ length: PARSE_AT_ONCE }, work));
      index = { entries, scannedAt: Date.now() };
      byId = null;
      writeJson(indexPath(), index);
    } finally {
      scanning = null;
    }
    return stateNow();
  })();
  return scanning;
}

function saveSettings(): void {
  writeJson(configPath(), settingsNow());
}

/** Asks for a folder with the system's own picker; adds it and rescans. */
export async function libraryAddFolder(window: BrowserWindow | null): Promise<LibraryState> {
  const options = { title: 'Add a music folder', properties: ['openDirectory' as const] };
  const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  const folder = picked.canceled ? null : picked.filePaths[0];
  if (folder && !settingsNow().folders.some((f) => normalize(f).toLowerCase() === normalize(folder).toLowerCase())) {
    settingsNow().folders.push(folder);
    saveSettings();
    return libraryScan();
  }
  return stateNow();
}

export function libraryRemoveFolder(folder: unknown): Promise<LibraryState> {
  if (typeof folder !== 'string') return Promise.resolve(stateNow());
  settingsNow().folders = settingsNow().folders.filter((f) => f !== folder);
  saveSettings();
  return libraryScan();
}

/** Shows a Local Music song's file in the file manager. */
export function libraryReveal(videoId: unknown): boolean {
  const path = typeof videoId === 'string' ? libraryFile(videoId) : null;
  if (path) shell.showItemInFolder(path);
  return !!path;
}

/** id → extension, for the player's "is it on this computer" check. */
export function libraryIds(): Record<string, string> {
  return Object.fromEntries(stateNow().tracks.map((t) => [t.videoId, t.local.ext]));
}
