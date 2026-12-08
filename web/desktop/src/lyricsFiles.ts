import { app, dialog, type BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { ensureAppFolders } from './appPaths';
import { libraryFile } from './localLibrary';

/**
 * Lyrics that live on this computer, as foobar2000 (ESLyric, OpenLyrics) finds them:
 *
 *  - a sidecar file beside a Local Music song, with its name: song.mp3 → song.lrc
 *    (or song.txt), the way every LRC download tool saves them;
 *  - the song's own tags: MP3 USLT/SYLT and the TXXX:LYRICS / UNSYNCEDLYRICS /
 *    SYNCEDLYRICS fields foobar2000 and Mp3tag write, Vorbis LYRICS (FLAC,
 *    Ogg, Opus), MP4 ©lyr, APE and WMA lyrics;
 *  - a file the listener imported for any song, kept in Music/Avyra/lyrics.
 *
 * Each comes back as text (LRC, plain, TTML…) for the page's parsers.
 */

export interface LocalLyrics {
  text: string;
  from: 'imported' | 'sidecar' | 'tags';
}

const MAX_BYTES = 2 * 1024 * 1024;
const SIDECAR_EXTENSIONS = ['.lrc', '.txt'];
// foobar2000's TXXX:LYRICS, Mp3tag's UNSYNCEDLYRICS, SYNCEDLYRICS, and ffmpeg's TXXX:USLT (yt-dlp and friends).
const TIMED = /\[\d{1,2}:\d{2}[.:]\d{2,3}\]/;
const LYRIC_TAG = /^(?:TXXX:)?(?:(?:UN)?(?:SYNCED)?LYRICS(?:-\w+)?|USLT)$/i;

/** Text from a lyrics file: UTF-8 (with or without a BOM), UTF-16 with a BOM, else Windows-1252. */
export function decodeLyrics(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    // ponytail: an old LRC saved in a local code page; GBK/Shift-JIS read as Windows-1252, re-save as UTF-8 to fix.
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const stampOf = (ms: number) => {
  const cs = Math.max(0, Math.round(ms / 10));
  return `[${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}]`;
};

/** An ID3 SYLT frame (millisecond stamps) as LRC. */
export function syltToLrc(lines: { text: string; timestamp?: number }[]): string | null {
  const timed = lines.filter((l) => typeof l.timestamp === 'number' && l.text.trim());
  return timed.length ? timed.map((l) => `${stampOf(l.timestamp!)}${l.text.replace(/[\r\n]+/g, ' ').trim()}`).join('\n') : null;
}

/** The name the song is filed under, any case: "Song.MP3" pairs with "song.lrc". */
async function sidecar(audio: string): Promise<string | null> {
  const folder = dirname(audio);
  const name = basename(audio, extname(audio)).toLowerCase();
  const items = await readdir(folder).catch(() => [] as string[]);
  for (const ext of SIDECAR_EXTENSIONS) {
    const found = items.find((item) => item.toLowerCase() === name + ext);
    if (!found) continue;
    const path = join(folder, found);
    const info = await stat(path).catch(() => null);
    if (!info || info.size === 0 || info.size > MAX_BYTES) continue;
    const text = decodeLyrics(await readFile(path)).trim();
    if (text) return text;
  }
  return null;
}

async function fromTags(audio: string): Promise<string | null> {
  const { parseFile, TimestampFormat } = await import('music-metadata');
  const meta = await parseFile(audio, { skipCovers: true }).catch(() => null);
  if (!meta) return null;
  // Taggers often leave several copies (a real one carried TXXX:LYRICS, SYLT and two USLTs). First
  // timed text in a lyrics field: what foobar2000 shows as <LYRICS>, and what Mp3tag writes.
  let plain: string | null = null;
  for (const tags of Object.values(meta.native)) {
    for (const { id, value } of tags) {
      if (!LYRIC_TAG.test(id)) continue;
      const text = typeof value === 'string' ? value : typeof (value as { text?: unknown })?.text === 'string' ? (value as { text: string }).text : null;
      if (!text?.trim()) continue;
      if (TIMED.test(text)) return text;
      plain ??= text;
    }
  }
  // Then SYLT stamped in milliseconds, the standard synced frame (MPEG-frame stamps are left to the words).
  for (const tag of meta.common.lyrics ?? []) {
    const synced = tag.timeStampFormat === TimestampFormat.milliseconds ? syltToLrc(tag.syncText ?? []) : null;
    if (synced) return synced;
    if (tag.text?.trim()) plain ??= tag.text;
  }
  // Plain words last: they stand in until a provider has timing.
  return plain;
}

const importedPath = (videoId: string) =>
  join(ensureAppFolders(), 'lyrics', `${createHash('sha1').update(videoId).digest('hex').slice(0, 24)}.lyrics`);

/** A Local Music song's own lyrics: the sidecar first (what the listener put there), then the tags. */
export async function fileLyrics(videoId: unknown): Promise<LocalLyrics | null> {
  if (typeof videoId !== 'string') return null;
  const audio = libraryFile(videoId);
  if (!audio) return null;
  const side = await sidecar(audio);
  if (side) return { text: side, from: 'sidecar' };
  const tagged = await fromTags(audio).catch(() => null);
  return tagged?.trim() ? { text: tagged, from: 'tags' } : null;
}

export function importedLyrics(videoId: unknown): LocalLyrics | null {
  if (typeof videoId !== 'string' || !videoId) return null;
  const path = importedPath(videoId);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  return text.trim() ? { text, from: 'imported' } : null;
}

/** Asks for a lyrics file and keeps a copy for [videoId]. Null when cancelled or unreadable. */
export async function importLyrics(window: BrowserWindow | null, videoId: unknown): Promise<LocalLyrics | null> {
  if (typeof videoId !== 'string' || !videoId) return null;
  const options = {
    title: 'Import lyrics',
    properties: ['openFile' as const],
    filters: [
      { name: 'Lyrics', extensions: ['lrc', 'txt', 'srt', 'ttml', 'xml'] },
      { name: 'All files', extensions: ['*'] },
    ],
  };
  const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  const file = picked.canceled ? null : picked.filePaths[0];
  if (!file) return null;
  const info = await stat(file).catch(() => null);
  if (!info || info.size === 0 || info.size > MAX_BYTES) return null;
  const text = decodeLyrics(await readFile(file)).trim();
  if (!text) return null;
  writeFileSync(importedPath(videoId), text, 'utf8');
  return { text, from: 'imported' };
}

const isText = (text: unknown): text is string => typeof text === 'string' && !!text.trim() && Buffer.byteLength(text) <= MAX_BYTES;

/** The lyrics editor's Save: these lyrics become [videoId]'s imported ones. */
export function saveImportedLyrics(videoId: unknown, text: unknown): boolean {
  if (typeof videoId !== 'string' || !videoId || !isText(text)) return false;
  writeFileSync(importedPath(videoId), text, 'utf8');
  return true;
}

/**
 * The lyrics editor's Export: an .lrc wherever the listener picks. A Local Music
 * song offers its sidecar (song.mp3 → song.lrc), which is what foobar2000 reads.
 */
export async function exportLyrics(window: BrowserWindow | null, videoId: unknown, text: unknown, name: unknown): Promise<boolean> {
  if (!isText(text)) return false;
  const audio = typeof videoId === 'string' ? libraryFile(videoId) : null;
  const safe = (typeof name === 'string' ? name : '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 120) || 'lyrics';
  const defaultPath = audio ? join(dirname(audio), `${basename(audio, extname(audio))}.lrc`) : join(app.getPath('documents'), `${safe}.lrc`);
  const options = { title: 'Export lyrics', defaultPath, filters: [{ name: 'LRC lyrics', extensions: ['lrc'] }, { name: 'Text', extensions: ['txt'] }] };
  const picked = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (picked.canceled || !picked.filePath) return false;
  writeFileSync(picked.filePath, text, 'utf8');
  return true;
}

export function removeImportedLyrics(videoId: unknown): boolean {
  if (typeof videoId !== 'string' || !videoId) return false;
  const path = importedPath(videoId);
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  return true;
}
