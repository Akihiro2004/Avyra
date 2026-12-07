import { protocol, session, shell, type CustomScheme } from 'electron';
import { createReadStream, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { appRoot, ensureAppFolders } from './appPaths';
import { artFile, libraryFile, libraryIds } from './localLibrary';

/**
 * Songs kept on this computer, as on the phone:
 *  - Downloads: the listener's own files, Music/Avyra/downloads/"Artist - Title.ext",
 *    kept until they remove them.
 *  - Song cache: Music/Avyra/cache/songs/<id>.<ext>, filled as songs play and
 *    trimmed oldest-played first to the listener's limit.
 * Each has an index.json beside the files. The player reads either through
 * avyra-local://track/<id> (a download first), with ranges, so a kept song
 * starts at once and plays offline.
 */
const MAX_BYTES = 1024 * 1024 * 1024;
const AUDIO_EXTENSIONS = new Set(['.flac', '.m4a', '.mp3', '.opus', '.ogg', '.webm', '.wav', '.aac', '.alac', '.mp4']);
const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.alac': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.wav': 'audio/wav',
};
export const DEFAULT_CACHE_LIMIT = 1024 * 1024 * 1024;

/** What the page shows for a download without the network: the queue's own track. */
type TrackMeta = Record<string, unknown>;

export interface DownloadEntry {
  videoId: string;
  file: string;
  bytes: number;
  savedAt: number;
  track: TrackMeta | null;
}

interface CacheEntry {
  file: string;
  bytes: number;
  lastPlayed: number;
}

interface CacheIndex {
  limit: number;
  entries: Record<string, CacheEntry>;
}

const downloadsDir = () => join(ensureAppFolders(), 'downloads');
const cacheDir = () => join(appRoot(), 'cache', 'songs');
const videoIdOk = (id: unknown): id is string => typeof id === 'string' && /^[\w:.-]{1,200}$/.test(id);
const extOf = (extension: unknown) =>
  typeof extension === 'string' ? `.${extension.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Written to a temporary file and renamed over, so a crash never leaves half an index. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(value));
  renameSync(`${path}.tmp`, path);
}

// ---- downloads ----

let downloads: Record<string, DownloadEntry> | null = null;
const downloadsIndex = () => join(downloadsDir(), 'index.json');

/** The index, without entries whose file the listener deleted by hand. */
function downloadsNow(): Record<string, DownloadEntry> {
  if (!downloads) {
    downloads = readJson<Record<string, DownloadEntry>>(downloadsIndex(), {});
    const dir = downloadsDir();
    let changed = false;
    for (const [id, entry] of Object.entries(downloads)) {
      if (!entry?.file || !existsSync(join(dir, entry.file))) {
        delete downloads[id];
        changed = true;
      }
    }
    if (changed) writeJson(downloadsIndex(), downloads);
  }
  return downloads;
}

/** "AC/DC: Back in Black?" → "AC-DC- Back in Black", trimmed of what Windows refuses. */
function cleanName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 150);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) || !cleaned ? 'Track' : cleaned;
}

/**
 * Writes [bytes] as [name].[extension] (numbered when taken) and returns the
 * full path, or null if refused. With a [videoId] it's indexed as a download
 * of that track (replacing an earlier copy), so it plays offline.
 */
export async function saveDownload(
  name: unknown,
  extension: unknown,
  bytes: unknown,
  videoId?: unknown,
  track?: unknown,
): Promise<string | null> {
  if (typeof name !== 'string' || !(bytes instanceof Uint8Array)) return null;
  const ext = extOf(extension);
  if (!AUDIO_EXTENSIONS.has(ext) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return null;
  const dir = downloadsDir();
  const index = downloadsNow();
  const id = videoIdOk(videoId) ? videoId : null;
  const earlier = id ? index[id] : undefined;
  if (earlier) rmSync(join(dir, earlier.file), { force: true });
  const base = cleanName(name);
  let file = base + ext;
  for (let n = 2; existsSync(join(dir, file)); n++) file = `${base} (${n})${ext}`;
  await writeFile(join(dir, file), bytes);
  if (id) {
    index[id] = {
      videoId: id,
      file,
      bytes: bytes.byteLength,
      savedAt: Date.now(),
      track: track && typeof track === 'object' && !Array.isArray(track) ? (track as TrackMeta) : null,
    };
    writeJson(downloadsIndex(), index);
    // A download makes the cached copy redundant.
    removeCached(id);
  }
  return join(dir, file);
}

export function listDownloads(): DownloadEntry[] {
  return Object.values(downloadsNow()).sort((a, b) => b.savedAt - a.savedAt);
}

/** Deletes a download's file and its entry. */
export function removeDownload(videoId: unknown): boolean {
  const index = downloadsNow();
  if (!videoIdOk(videoId) || !index[videoId]) return false;
  rmSync(join(downloadsDir(), index[videoId].file), { force: true });
  delete index[videoId];
  writeJson(downloadsIndex(), index);
  return true;
}

/** Shows [path] in the file manager, if it's a download; otherwise opens the downloads folder. */
export function revealDownload(path: unknown): boolean {
  const dir = downloadsDir();
  if (typeof path === 'string') {
    const target = normalize(path);
    const rel = relative(dir, target);
    if (rel && !rel.startsWith('..') && !rel.includes(`..${sep}`) && AUDIO_EXTENSIONS.has(extname(target).toLowerCase()) && existsSync(target)) {
      shell.showItemInFolder(target);
      return true;
    }
  }
  void shell.openPath(dir);
  return false;
}

// ---- song cache ----

let cache: CacheIndex | null = null;
let cacheWrite: NodeJS.Timeout | null = null;
const cacheIndexPath = () => join(cacheDir(), 'index.json');

function cacheNow(): CacheIndex {
  if (!cache) {
    const stored = readJson<Partial<CacheIndex>>(cacheIndexPath(), {});
    cache = {
      limit: typeof stored.limit === 'number' && stored.limit >= 0 ? stored.limit : DEFAULT_CACHE_LIMIT,
      entries: stored.entries && typeof stored.entries === 'object' ? stored.entries : {},
    };
    for (const [id, entry] of Object.entries(cache.entries)) {
      if (!entry?.file || !existsSync(join(cacheDir(), entry.file))) delete cache.entries[id];
    }
  }
  return cache;
}

/** The index is written a moment after the last change: playing a song touches it. */
function saveCacheIndex(now = false): void {
  if (cacheWrite) clearTimeout(cacheWrite);
  cacheWrite = null;
  const write = () => {
    cacheWrite = null;
    if (cache) writeJson(cacheIndexPath(), cache);
  };
  if (now) write();
  else cacheWrite = setTimeout(write, 2000);
}

/** Drops the longest-unplayed songs until the cache fits its limit. */
function trimCache(): void {
  const index = cacheNow();
  let total = Object.values(index.entries).reduce((sum, e) => sum + e.bytes, 0);
  if (total <= index.limit) return;
  for (const [id, entry] of Object.entries(index.entries).sort((a, b) => a[1].lastPlayed - b[1].lastPlayed)) {
    if (total <= index.limit) break;
    rmSync(join(cacheDir(), entry.file), { force: true });
    delete index.entries[id];
    total -= entry.bytes;
  }
}

function removeCached(videoId: string): void {
  const index = cacheNow();
  const entry = index.entries[videoId];
  if (!entry) return;
  rmSync(join(cacheDir(), entry.file), { force: true });
  delete index.entries[videoId];
  saveCacheIndex();
}

/** Keeps a played song's audio; refused when caching is off, it's downloaded, or it's too big. */
export async function putCached(videoId: unknown, extension: unknown, bytes: unknown): Promise<boolean> {
  const index = cacheNow();
  const ext = extOf(extension);
  if (!videoIdOk(videoId) || !(bytes instanceof Uint8Array) || !AUDIO_EXTENSIONS.has(ext)) return false;
  if (index.limit === 0 || bytes.byteLength === 0 || bytes.byteLength > index.limit || downloadsNow()[videoId]) return false;
  await mkdir(cacheDir(), { recursive: true });
  const file = `${videoId.replace(/[^\w-]/g, '_')}${ext}`;
  await writeFile(join(cacheDir(), file), bytes);
  index.entries[videoId] = { file, bytes: bytes.byteLength, lastPlayed: Date.now() };
  trimCache();
  saveCacheIndex();
  return true;
}

export function cacheStats(): { bytes: number; count: number; limit: number } {
  const index = cacheNow();
  const entries = Object.values(index.entries);
  return { bytes: entries.reduce((sum, e) => sum + e.bytes, 0), count: entries.length, limit: index.limit };
}

export function setCacheLimit(limit: unknown): ReturnType<typeof cacheStats> {
  if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
    cacheNow().limit = Math.round(limit);
    trimCache();
    saveCacheIndex(true);
  }
  return cacheStats();
}

export function clearCache(): ReturnType<typeof cacheStats> {
  const index = cacheNow();
  for (const entry of Object.values(index.entries)) rmSync(join(cacheDir(), entry.file), { force: true });
  index.entries = {};
  saveCacheIndex(true);
  return cacheStats();
}

/** The app's Chromium HTTP cache: artwork and pages. */
export async function imageCacheSize(): Promise<number> {
  return session.defaultSession.getCacheSize();
}

export async function clearImageCache(): Promise<number> {
  await session.defaultSession.clearCache();
  return session.defaultSession.getCacheSize();
}

/** Every song kept here, id → file extension: downloads and cached, for the page to know what plays offline. */
export function localIds(): { downloads: Record<string, string>; cached: Record<string, string>; library: Record<string, string> } {
  const exts = (entries: Record<string, { file: string }>) =>
    Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, extname(e.file).slice(1).toLowerCase()]));
  return { downloads: exts(downloadsNow()), cached: exts(cacheNow().entries), library: libraryIds() };
}

export function flushLocalAudio(): void {
  if (cacheWrite) saveCacheIndex(true);
}

/** A kept song's file: Local Music, a download, then the cache (marking it played). */
function localFile(videoId: string): string | null {
  const own = libraryFile(videoId);
  if (own) return own;
  const download = downloadsNow()[videoId];
  if (download) return join(downloadsDir(), download.file);
  const cached = cacheNow().entries[videoId];
  if (!cached) return null;
  cached.lastPlayed = Date.now();
  saveCacheIndex();
  return join(cacheDir(), cached.file);
}

// ---- avyra-local:// ----

export const LOCAL_SCHEME = 'avyra-local';

export const localScheme: CustomScheme = {
  scheme: LOCAL_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
};

/** "bytes=100-" / "bytes=100-199" / "bytes=-500" → [start, end], or null when it can't be served. */
export function parseRange(header: string | null, size: number): [number, number] | null | 'whole' {
  if (!header) return 'whole';
  const m = header.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return 'whole';
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start <= end && start < size ? [start, end] : null;
}

/** avyra-local://track/<id>: a kept song's bytes, for the player page only. */
export function serveLocalAudio(pageOrigin: string): void {
  protocol.handle(LOCAL_SCHEME, (request) => {
    const origin = request.headers.get('origin');
    if (origin && origin !== pageOrigin) return new Response(null, { status: 403 });
    const cors = {
      'Access-Control-Allow-Origin': origin ?? pageOrigin,
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type, Accept-Ranges',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'Range' },
      });
    }
    const url = new URL(request.url);
    const id = decodeURIComponent(url.pathname.slice(1));
    const path = url.host === 'track' && videoIdOk(id) ? localFile(id) : url.host === 'art' ? artFile(id) : null;
    if (!path || !existsSync(path)) return new Response(null, { status: 404, headers: cors });
    const size = statSync(path).size;
    const headers = { ...cors, 'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes' };
    const range = parseRange(request.headers.get('range'), size);
    if (range === null) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    const [start, end] = range === 'whole' ? [0, size - 1] : range;
    const body =
      request.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream);
    return new Response(body, {
      status: range === 'whole' ? 200 : 206,
      headers: {
        ...headers,
        'Content-Length': String(end - start + 1),
        ...(range === 'whole' ? {} : { 'Content-Range': `bytes ${start}-${end}/${size}` }),
      },
    });
  });
}
