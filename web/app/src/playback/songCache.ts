import { desktop } from '@/desktop';
import { fetchTrackAudio } from '@/playback/automix/fetchAudio';
import { offerToCache, useLocalAudio } from '@/playback/localAudio';
import { trackLog } from '@/playback/trackLog';
import { usePlayer } from '@/state/player';

/**
 * The song cache's own fill (desktop app): a YouTube song that has played for
 * a while is fetched once more, whole, in the background and kept, so the
 * next play is instant and offline. Automix's analysis usually fetched it
 * already (offerToCache), and then nothing is fetched here.
 */
const LISTENED_MS = 30_000;
const MAX_FILE_BYTES = 200 * 1024 * 1024;

let timer: ReturnType<typeof setTimeout> | null = null;
let watching: string | null = null;

function consider(): void {
  const { nowPlaying } = usePlayer.getState();
  const id = nowPlaying?.videoId ?? null;
  if (id === watching) return;
  watching = id;
  if (timer) clearTimeout(timer);
  timer = null;
  if (!id || !desktop?.cache) return;
  timer = setTimeout(() => {
    timer = null;
    const { nowPlaying: now, status } = usePlayer.getState();
    const { cacheLimit, downloads, cached } = useLocalAudio.getState();
    // Addon audio (and a kept copy, which plays like one) isn't YouTube's file to fetch.
    if (now?.videoId !== id || status !== 'playing' || !cacheLimit || id in downloads || id in cached) return;
    if (now.stream?.mode === 'addon' || id.startsWith('src:')) return;
    fetchTrackAudio(id, undefined, { maxBytes: MAX_FILE_BYTES })
      .then((audio) => offerToCache(id, audio))
      .catch((error: unknown) => trackLog.d(`song cache: not kept (${String(error)})`, id));
  }, LISTENED_MS);
}

if (desktop?.cache) usePlayer.subscribe(consider);
