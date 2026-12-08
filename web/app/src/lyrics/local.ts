import { create } from 'zustand';
import { desktop, type LocalLyricsFile } from '@/desktop';
import { line, withBackgroundVocals, type LyricLine } from './model';
import { looksLikeSrt, parseDoc, serializeDoc } from './editor/doc';
import { parseProvider, type Parsed } from './parse';

/**
 * Lyrics from this computer (desktop app; web/desktop/src/lyricsFiles.ts), and
 * the listener's sync correction for each song.
 *
 *  - Imported: a file picked for this song (any song, streamed or local). It
 *    is what the listener chose, so it beats every provider.
 *  - From the file: a Local Music song's sidecar .lrc or its own tags. Timed
 *    lines end the lookup; plain words stand in unless a provider has timing.
 */
export type LocalSourceId = 'imported' | 'file';

export const LOCAL_SOURCE_LABELS: Record<LocalSourceId, string> = { imported: 'Imported', file: 'From the file' };

export const isLocalSource = (id: string | null | undefined): id is LocalSourceId => id === 'imported' || id === 'file';

/** A file's text as lines: TTML, enhanced or plain LRC (with its [offset:]), SRT captions, else plain words. */
export function parseLocal(text: string): Parsed | null {
  if (looksLikeSrt(text)) text = serializeDoc(parseDoc(text));
  const parsed = parseProvider(text);
  if (parsed) return parsed;
  // The providers' parser turns away text that reads like an error page; a file of the listener's is never that.
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\[[A-Za-z#]+:.*\]$/.test(l))
    .map((l) => line(0, l));
  return lines.length ? { lines, ttml: null } : null;
}

export interface LocalLyrics {
  source: LocalSourceId;
  lines: LyricLine[];
  ttml: string | null;
}

function toLocal(found: LocalLyricsFile | null | undefined): LocalLyrics | null {
  const parsed = found ? parseLocal(found.text) : null;
  if (!found || !parsed) return null;
  return { source: found.from === 'imported' ? 'imported' : 'file', lines: withBackgroundVocals(parsed.lines), ttml: parsed.ttml };
}

/** Imported lyrics for [videoId], then a Local Music song's own. Null in a browser. */
export async function localLyrics(videoId: string): Promise<LocalLyrics | null> {
  const api = desktop?.lyrics;
  if (!api) return null;
  const imported = toLocal(await api.imported(videoId).catch(() => null));
  if (imported) return imported;
  return videoId.startsWith('src:local::') ? toLocal(await api.file(videoId).catch(() => null)) : null;
}

// ---- Sync offset -------------------------------------------------------------------------------

/** Positive delays the lyrics (they were early); negative brings them sooner. The phone's lyricsOffsetMs. */
export const OFFSET_LIMIT_MS = 10_000;
const KEY = 'avyra:lyrics-offsets';
// ponytail: one offset per song, whichever provider answers; per provider if people switch a lot.
const KEPT = 500;

function load(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, number] => typeof e[1] === 'number'));
  } catch {
    return {};
  }
}

export const useLyricsOffsets = create<{ byTrack: Record<string, number> }>()(() => ({ byTrack: load() }));

export const clampOffset = (ms: number) => Math.max(-OFFSET_LIMIT_MS, Math.min(OFFSET_LIMIT_MS, Math.round(ms / 10) * 10));

export function setLyricsOffset(videoId: string, ms: number): void {
  const value = clampOffset(ms);
  useLyricsOffsets.setState((s) => {
    const byTrack = { ...s.byTrack };
    delete byTrack[videoId];
    if (value) byTrack[videoId] = value; // newest last, so the oldest go first when full
    const keys = Object.keys(byTrack);
    for (const old of keys.slice(0, Math.max(0, keys.length - KEPT))) delete byTrack[old];
    localStorage.setItem(KEY, JSON.stringify(byTrack));
    return { byTrack };
  });
}

export const useLyricsOffset = (videoId: string | null | undefined) => useLyricsOffsets((s) => (videoId ? (s.byTrack[videoId] ?? 0) : 0));

/** "+0.3 s", "−1.2 s", "0.0 s". */
export const formatOffset = (ms: number) => `${ms > 0 ? '+' : ms < 0 ? '−' : ''}${(Math.abs(ms) / 1000).toFixed(1)} s`;
