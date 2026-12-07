import { create } from 'zustand';
import { proxied } from '@/addons/media';
import { addonStreamFor, streamForKey, type ResolvedAddonStream } from '@/addons/resolve';
import { isLossless } from '@/addons/format';
import { useAddons } from '@/addons/store';
import type { Track } from '@/data/music/types';
import { desktop } from '@/desktop';
import { fetchTrackAudio } from '@/playback/automix/fetchAudio';
import { premiumRouteActive } from '@/playback/youtube/premium';
import { isDownloaded, isLocalMusicKey, refreshLocalAudio, useLocalAudio } from '@/playback/localAudio';
import { trackLog } from '@/playback/trackLog';
import { toast } from '@/state/toast';

/**
 * Saving a song for offline (the phone's Download row). On the desktop app the
 * file goes to Music/Avyra/downloads; in a browser, to its own downloads.
 *
 * Quality, as on the phone's Downloads settings:
 *  - Lossless: an addon's lossless file, else YouTube's best.
 *  - Auto: an addon's file when one answers (whatever it serves), else YouTube.
 *  - High: YouTube's best audio (Opus ~160 kbps).
 */
export type DownloadQuality = 'auto' | 'high' | 'lossless';

interface DownloadSettings {
  quality: DownloadQuality;
  wifiOnly: boolean;
}

const PREFS_KEY = 'avyra:downloads';

function loadSettings(): DownloadSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<DownloadSettings>;
    const quality = saved.quality === 'high' || saved.quality === 'lossless' ? saved.quality : 'auto';
    return { quality, wifiOnly: saved.wifiOnly ?? true };
  } catch {
    return { quality: 'auto', wifiOnly: true };
  }
}

export const useDownloadSettings = create<DownloadSettings>()(() => loadSettings());

export function setDownloadSettings(change: Partial<DownloadSettings>): void {
  useDownloadSettings.setState(change);
  localStorage.setItem(PREFS_KEY, JSON.stringify(useDownloadSettings.getState()));
}

/** Tracks being saved, so a second click doesn't start a second copy. */
interface DownloadsState {
  active: Record<string, number>;
  /** A playlist or album being saved song by song (one at a time). */
  batch: { key: string; total: number; done: number } | null;
}

export const useDownloads = create<DownloadsState>()(() => ({ active: {}, batch: null }));

const setProgress = (videoId: string, fraction: number | null) =>
  useDownloads.setState((s) => {
    const active = { ...s.active };
    if (fraction === null) delete active[videoId];
    else active[videoId] = fraction;
    return { active };
  });

const ADDON_FILE_LIMIT = 1024 * 1024 * 1024;

/** On a metered connection (where the browser says so) with Wi-Fi only on. */
function onMeteredNetwork(): boolean {
  const connection = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection;
  return connection?.type === 'cellular';
}

function extensionFor(mime: string | null, codec: string | null): string {
  switch (codec) {
    case 'flac':
      return 'flac';
    case 'alac':
    case 'aac':
    case 'he-aac':
    case 'm4a':
    case 'mp4':
      return 'm4a';
    case 'mp3':
      return 'mp3';
    case 'opus':
      return mime?.includes('ogg') ? 'opus' : 'webm';
    case 'wav':
      return 'wav';
  }
  if (!mime) return 'm4a';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'opus';
  if (mime.includes('wav')) return 'wav';
  return 'm4a';
}

/** An addon's plain file (not HLS/DASH, which has no one file to save), read with progress. */
async function fetchAddonFile(stream: ResolvedAddonStream, onProgress: (f: number) => void) {
  if (stream.transport) return null;
  const response = await fetch(proxied(stream.url), { credentials: 'omit' });
  if (!response.ok || !response.body) throw new Error(`addon file HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    read += value.byteLength;
    if (read > ADDON_FILE_LIMIT) throw new Error('the addon file is too large');
    if (total) onProgress(read / total);
  }
  const bytes = new Uint8Array(read);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return { bytes, ext: extensionFor(response.headers.get('content-type'), stream.format.codec) };
}

async function addonCopy(track: Track, quality: DownloadQuality): Promise<ResolvedAddonStream | null> {
  if (track.videoId.startsWith('src:')) return streamForKey(track.videoId, { fresh: true });
  if (quality === 'high' || !useAddons.getState().playFromAddons) return null;
  const stream = await addonStreamFor({
    title: track.title,
    artist: track.artists.map((a) => a.name).join(', '),
    album: track.album?.name ?? null,
    durationSec: track.durationSec,
  });
  if (!stream || stream.transport) return null;
  return quality === 'lossless' && isLossless(stream.format) !== true ? null : stream;
}

async function save(track: Track, name: string, ext: string, bytes: Uint8Array, quiet: boolean): Promise<void> {
  if (desktop?.downloads) {
    const path = await desktop.downloads.save(name, ext, bytes, track.videoId, track);
    if (!path) throw new Error('the app refused the file');
    await refreshLocalAudio();
    if (quiet) return;
    toast(`Downloaded “${name}”`, { label: 'Show', run: () => void desktop!.downloads!.reveal(path) }, 5000);
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.${ext}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  toast(`Downloaded “${name}”`);
}

/** Saves [track]; true once it's on this computer. [quiet] leaves the toasts to a batch. */
export async function downloadTrack(track: Track, quiet = false): Promise<boolean> {
  const id = track.videoId;
  if (id in useDownloads.getState().active) {
    if (!quiet) toast('Already downloading');
    return false;
  }
  if (isDownloaded(id)) {
    if (!quiet) toast('Already downloaded');
    return true;
  }
  const { quality, wifiOnly } = useDownloadSettings.getState();
  if (wifiOnly && onMeteredNetwork()) {
    toast('Downloads are set to Wi-Fi only');
    return false;
  }
  const artists = track.artists.map((a) => a.name).join(', ');
  const name = artists ? `${artists} - ${track.title}` : track.title;
  setProgress(id, 0);
  if (!quiet) toast(`Downloading “${track.title}”…`);
  try {
    let file: { bytes: Uint8Array; ext: string } | null = null;
    // Already in the song cache (and no lossless copy wanted): saved from disk, nothing fetched.
    const cachedExt = quality !== 'lossless' ? useLocalAudio.getState().cached[id] : undefined;
    if (cachedExt) {
      const response = await fetch(`avyra-local://track/${encodeURIComponent(id)}`).catch(() => null);
      if (response?.ok) {
        file = { bytes: new Uint8Array(await response.arrayBuffer()), ext: cachedExt };
        trackLog.i('download: from the song cache', id);
      }
    }
    const stream = file ? null : await addonCopy(track, quality).catch((error: unknown) => {
      trackLog.w(`download: addon lookup failed: ${String(error)}`, id);
      return null;
    });
    if (stream) {
      trackLog.i(`download: from ${stream.sourceName}`, id);
      file = await fetchAddonFile(stream, (f) => setProgress(id, f));
    }
    if (!file) {
      if (id.startsWith('src:')) throw new Error('this addon only streams the track');
      if (quality === 'lossless') trackLog.i('download: no lossless copy; saving YouTube’s best audio', id);
      const audio = await fetchTrackAudio(id, undefined, {
        maxBytes: Number.POSITIVE_INFINITY,
        premium: premiumRouteActive(),
        onProgress: (read, total) => total && setProgress(id, read / total),
      });
      file = { bytes: new Uint8Array(audio.bytes), ext: extensionFor(audio.mime, null) };
    }
    await save(track, name, file.ext, file.bytes, quiet);
    trackLog.i(`download: saved ${(file.bytes.byteLength / 1048576).toFixed(1)} MB .${file.ext}`, id);
    return true;
  } catch (error) {
    trackLog.e(`download failed: ${String(error)}`, id);
    if (!quiet) toast('Couldn’t download this song');
    return false;
  } finally {
    setProgress(id, null);
  }
}

/** Deletes [track]'s download from this computer (desktop app). */
export async function removeDownload(track: Track): Promise<void> {
  const removed = await desktop?.downloads?.remove?.(track.videoId).catch(() => false);
  await refreshLocalAudio();
  toast(removed ? `Removed the download of “${track.title}”` : 'Couldn’t remove the download');
}

let stopBatch = false;

/**
 * Download all: saves every song of a playlist or album that isn't on this
 * computer yet, one after another (desktop app). [load] gives the whole list,
 * fetching any pages not loaded yet. Pressed again for the same list, it stops.
 * ponytail: one list at a time; a queue of lists if people ask for it.
 */
export async function downloadAll(key: string, load: () => Promise<Track[]>): Promise<void> {
  if (!desktop?.downloads) return;
  const running = useDownloads.getState().batch;
  if (running) {
    if (running.key === key) stopBatch = true;
    else toast('Another list is downloading');
    return;
  }
  stopBatch = false;
  useDownloads.setState({ batch: { key, total: 0, done: 0 } });
  let saved = 0;
  let failed = 0;
  try {
    const seen = new Set<string>();
    const todo = (await load()).filter(
      (t) => !t.unavailable && !isLocalMusicKey(t.videoId) && !isDownloaded(t.videoId) && !seen.has(t.videoId) && !!seen.add(t.videoId),
    );
    if (!todo.length) {
      toast('Everything here is downloaded');
      return;
    }
    toast(`Downloading ${todo.length} ${todo.length === 1 ? 'song' : 'songs'}…`);
    for (const [i, track] of todo.entries()) {
      if (stopBatch) break;
      useDownloads.setState({ batch: { key, total: todo.length, done: i } });
      if (await downloadTrack(track, true)) saved++;
      else failed++;
    }
    const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
    toast(
      stopBatch
        ? `Stopped after ${songs(saved)}`
        : failed
          ? `Downloaded ${songs(saved)}; ${failed} couldn’t be saved`
          : `Downloaded ${songs(saved)}`,
    );
  } catch (error) {
    trackLog.e(`download all failed: ${String(error)}`, key);
    toast('Couldn’t download this list');
  } finally {
    useDownloads.setState({ batch: null });
  }
}
