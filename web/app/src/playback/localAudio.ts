import { create } from 'zustand';
import type { ResolvedAddonStream } from '@/addons/resolve';
import { desktop, type DownloadEntry } from '@/desktop';
import type { TrackAudio } from '@/playback/automix/fetchAudio';
import { trackLog } from '@/playback/trackLog';

/**
 * Songs kept on this computer (desktop app only; web/desktop/src/downloads.ts):
 * the listener's downloads and the song cache. The player looks here before
 * the network, so a kept song starts at once and plays offline.
 */
interface LocalAudioState {
  /** id → file extension. */
  downloads: Record<string, string>;
  cached: Record<string, string>;
  /** Local Music songs, id → extension. */
  library: Record<string, string>;
  /** Newest first, with the track each was saved from. */
  downloadList: DownloadEntry[];
  /** The song cache's size limit in bytes; 0 is off. */
  cacheLimit: number;
}

export const useLocalAudio = create<LocalAudioState>()(() => ({ downloads: {}, cached: {}, library: {}, downloadList: [], cacheLimit: 0 }));

let refreshing: Promise<void> | null = null;

/** Reads what's kept from the app; called at start and after any change. */
export function refreshLocalAudio(): Promise<void> {
  if (!desktop?.local) return Promise.resolve();
  refreshing ??= (async () => {
    try {
      const [ids, list, stats] = await Promise.all([
        desktop.local!.ids(),
        desktop.downloads?.list?.() ?? [],
        desktop.cache?.stats() ?? null,
      ]);
      if (ids) {
        useLocalAudio.setState({
          downloads: ids.downloads,
          cached: ids.cached,
          library: ids.library ?? {},
          downloadList: list,
          cacheLimit: stats?.limit ?? 0,
        });
      }
    } catch (error) {
      trackLog.w(`couldn't read the kept songs: ${String(error)}`);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

if (desktop?.local) void refreshLocalAudio();

export const isDownloaded = (videoId: string) => videoId in useLocalAudio.getState().downloads;
export const useIsDownloaded = (videoId: string | null | undefined) => useLocalAudio((s) => !!videoId && videoId in s.downloads);

const CODECS: Record<string, string> = { m4a: 'm4a', mp4: 'm4a', aac: 'aac', alac: 'm4a', ogg: 'ogg' };

/** The kept copy of [videoId] as a stream the player opens like an addon's plain file, or null. */
export function localStream(videoId: string, durationSec: number | null): ResolvedAddonStream | null {
  const { downloads, cached, library } = useLocalAudio.getState();
  const ext = library[videoId] ?? downloads[videoId] ?? cached[videoId];
  if (!ext) return null;
  return {
    url: `avyra-local://track/${encodeURIComponent(videoId)}`,
    transport: null,
    format: { codec: CODECS[ext] ?? ext, kbps: null, sampleRateHz: null, bitDepth: null },
    durationSec,
    configId: 'local',
    sourceName: videoId in library ? 'Local Music' : videoId in downloads ? 'Downloaded' : 'Song cache',
    trackId: videoId,
    belowRequest: false,
  };
}

/** A kept copy that wouldn't play (deleted by hand, damaged): forgotten, so the network is used. */
export function forgetLocal(videoId: string): void {
  useLocalAudio.setState((s) => {
    const downloads = { ...s.downloads };
    const cached = { ...s.cached };
    const library = { ...s.library };
    delete downloads[videoId];
    delete cached[videoId];
    delete library[videoId];
    return { downloads, cached, library };
  });
  void refreshLocalAudio();
}

const extensionOf = (mime: string) => (mime.includes('webm') ? 'webm' : mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'opus' : null);
const caching = new Set<string>();

/**
 * Keeps a whole track's audio, fetched for another reason (Automix's analysis,
 * or the song cache's own fetch), in the song cache. Nothing is fetched here.
 */
export function offerToCache(videoId: string, audio: TrackAudio): void {
  const ext = extensionOf(audio.mime);
  const { downloads, cached } = useLocalAudio.getState();
  if (!desktop?.cache || !audio.complete || !ext || videoId in downloads || videoId in cached || caching.has(videoId)) return;
  caching.add(videoId);
  void desktop.cache
    .put(videoId, ext, new Uint8Array(audio.bytes))
    .then((kept) => {
      if (kept) useLocalAudio.setState((s) => ({ cached: { ...s.cached, [videoId]: ext } }));
    })
    .catch((error: unknown) => trackLog.w(`song cache: couldn't keep it: ${String(error)}`, videoId))
    .finally(() => caching.delete(videoId));
}

/** A Local Music song (the listener's own file), not a YouTube or addon track. */
export const isLocalMusicKey = (videoId: string) => videoId.startsWith('src:local::');
