/**
 * Karaoke while it is on: the cut in the front deck's graph, and its masks worked out a
 * window at a time just ahead of the playhead (KaraokeMasks.kt's job on the phone).
 *
 * The track's audio is fetched and decoded on its own, as Automix's analysis does, then
 * sliced into model windows for the worker. The page keeps the playing track's samples
 * and masks and, from its last 40 s, the next one's, so it starts already cut.
 *
 * As on the phone (TrackMasks.kt), the worker has one window at a time, always the one most
 * wanted: the window under the playhead and the two after it, then the next track's start.
 * One that has fallen behind starts from where the playhead will be once a window is done.
 * The masks come from SCNet; a computer too slow for it to keep up switches, for good, to
 * open-unmix, which is weaker but a fraction of the work.
 */
import workletUrl from './karaoke.worklet.ts?worker&url';
import { fetchTrackAudio } from '@/playback/automix/fetchAudio';
import { karaokeRoute, usePlayer } from '@/state/player';
import { LATENCY } from './dsp';
import type { KaraokeMessage } from './karaoke.worklet';
import type { MaskModel, MaskRequest, MaskResponse } from './karaoke.worker';
import { MODEL_RATE, type MaskWindow, neededWindows, STEP_SEC, WINDOW_SAMPLES } from './masks';
import { useKaraoke } from './store';

const TICK_MS = 250;
const NEXT_FROM_END_SEC = 40;
/** Windows ahead of the playhead kept in hand, the one under it included. */
const AHEAD = 3;
/** SCNet is too slow here once this many windows in a row take longer than this share of their step. */
const SLOW_WINDOWS = 2;
const SLOW_SHARE = 0.8;
const MODEL_KEY = 'avyra:karaoke-model';

interface TrackAudio {
  id: string;
  samples: Promise<{ left: Float32Array; right: Float32Array } | null>;
  windows: Map<number, MaskWindow>;
  /** The first window past the track's end, once one was asked for. */
  end: number;
  failed: boolean;
}

const loadedContexts = new WeakSet<AudioContext>();

/** Starts Karaoke on the front deck; returns what stops it. */
export function startKaraoke(): () => void {
  let stopped = false;
  let node: AudioWorkletNode | null = null;
  let deck: { setInsert(node: AudioNode | null): void } | null = null;
  let ctx: AudioContext | null = null;
  let deckGeneration = -1;
  const tracks = new Map<string, TrackAudio>();
  const aborts = new AbortController();
  const worker = new Worker(new URL('./karaoke.worker.ts', import.meta.url), { type: 'module' });
  let current = '';
  let model: MaskModel = localStorage.getItem(MODEL_KEY) === 'vocals' ? 'vocals' : 'stems';
  let slowWindows = 0;
  let busy = false;
  /** How long the last window took, so one that has fallen behind can aim past it. */
  let lastSec = 0;

  const post = (m: KaraokeMessage, transfer: Transferable[] = []) => node?.port.postMessage(m, transfer);
  const fail = () => useKaraoke.setState({ status: 'failed' });

  function load(id: string): TrackAudio {
    let track = tracks.get(id);
    if (track) return track;
    const created: TrackAudio = { id, windows: new Map(), end: Infinity, failed: false, samples: Promise.resolve(null) };
    created.samples = fetchTrackAudio(id, aborts.signal)
      .then(({ bytes }) => new OfflineAudioContext(2, 1, MODEL_RATE).decodeAudioData(bytes))
      .then((buffer) => ({
        left: buffer.getChannelData(0),
        right: buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)),
      }))
      .catch((error: unknown) => {
        if (!stopped) console.warn('[karaoke] could not read', id, error);
        created.failed = true;
        return null;
      });
    tracks.set(id, created);
    return created;
  }

  /** The window the worker should do next, or null when every wanted one is in hand. */
  function wanted(): { track: TrackAudio; index: number } | null {
    if (!current) return null;
    const track = load(current);
    if (track.failed) return null;
    const sec = route?.audio.currentTime ?? 0;
    let [first] = neededWindows(sec);
    if (!track.windows.has(first)) [first] = neededWindows(sec + lastSec);
    for (let k = first; k < first + AHEAD && k < track.end; k++) if (!track.windows.has(k)) return { track, index: k };
    const { queue, index } = usePlayer.getState();
    const next = queue[index + 1]?.track.videoId;
    const duration = route?.audio.duration ?? NaN;
    if (next && next !== current && Number.isFinite(duration) && duration - sec < NEXT_FROM_END_SEC) {
      const upcoming = load(next);
      for (let k = 0; k < 2 && k < upcoming.end && !upcoming.failed; k++) {
        if (!upcoming.windows.has(k)) return { track: upcoming, index: k };
      }
    }
    return null;
  }

  async function pump() {
    if (busy || stopped) return;
    const next = wanted();
    if (!next) return;
    busy = true;
    const { track, index } = next;
    const samples = await track.samples;
    if (stopped) return;
    const from = Math.round(index * STEP_SEC * MODEL_RATE);
    if (!samples || from >= samples.left.length) {
      if (samples) track.end = index;
      busy = false;
      return void pump();
    }
    const left = samples.left.slice(from, from + WINDOW_SAMPLES);
    const right = samples.right.slice(from, from + WINDOW_SAMPLES);
    worker.postMessage({ id: track.id, index, model, left, right } satisfies MaskRequest, [left.buffer, right.buffer]);
  }

  worker.onmessage = (e: MessageEvent<MaskResponse>) => {
    busy = false;
    const m = e.data;
    const track = tracks.get(m.id);
    if ('error' in m) {
      console.warn('[karaoke] mask failed', m.id, m.index, m.model, m.error);
      // SCNet that won't run here (no memory for it, say): open-unmix for this visit.
      if (m.model === 'stems') useVocalsModel(false);
      else if (track) track.failed = true;
      return void pump();
    }
    if (m.model === 'stems') {
      slowWindows = m.ms > STEP_SEC * 1000 * SLOW_SHARE ? slowWindows + 1 : 0;
      if (slowWindows >= SLOW_WINDOWS) useVocalsModel(true);
    }
    lastSec = m.ms / 1000;
    if (track) {
      const window: MaskWindow = { start: m.index * STEP_SEC, values: m.values, frames: m.frames };
      track.windows.set(m.index, window);
      if (m.id === current) post({ type: 'window', id: m.id, index: m.index, ...window });
    }
    void pump();
  };

  // The worker itself gone (an abort in the runtime): nothing more will come from it.
  worker.onerror = (e) => {
    console.warn('[karaoke] worker died', e.message);
    if (current) load(current).failed = true;
  };

  function useVocalsModel(forGood: boolean) {
    if (model === 'vocals') return;
    console.warn(`[karaoke] SCNet ${forGood ? 'is too slow' : 'failed'} here; using open-unmix`);
    model = 'vocals';
    if (forGood) localStorage.setItem(MODEL_KEY, model);
  }

  function anchor() {
    const audio = route?.audio;
    if (!audio || !ctx) return;
    post({ type: 'anchor', trackSec: audio.currentTime, ctxSec: ctx.currentTime });
  }

  let route: Awaited<ReturnType<typeof karaokeRoute>> = null;

  async function attach() {
    route = await karaokeRoute();
    if (stopped) return;
    if (!route) return fail();
    ctx = route.ctx;
    try {
      if (!loadedContexts.has(ctx)) {
        await ctx.audioWorklet.addModule(workletUrl);
        loadedContexts.add(ctx);
      }
    } catch (error) {
      console.warn('[karaoke] worklet failed to load', error);
      return fail();
    }
    if (stopped) return;
    node?.disconnect();
    deck?.setInsert(null);
    node = new AudioWorkletNode(ctx, 'karaoke', { outputChannelCount: [2] });
    deck = route.deck;
    deck.setInsert(node);
    deckGeneration = usePlayer.getState().deck;
    current = '';
    useKaraoke.setState({ latencySec: LATENCY / ctx.sampleRate });
    for (const event of ['play', 'seeked', 'ratechange'] as const) route.audio.addEventListener(event, anchor, { signal: aborts.signal });
  }

  function tick() {
    if (stopped || !node) return;
    // A crossfade or a mix moved the front deck (only possible if one was already running).
    if (usePlayer.getState().deck !== deckGeneration) {
      node = null;
      void attach();
      return;
    }
    const { nowPlaying, queue, index } = usePlayer.getState();
    const id = nowPlaying?.videoId ?? '';
    const { level, singable } = useKaraoke.getState();
    post({ type: 'level', value: id && id === singable ? level : 1 });
    anchor();
    if (!id) return;
    if (id !== current) {
      current = id;
      post({ type: 'track', id });
      for (const [k, w] of load(id).windows) post({ type: 'window', id, index: k, ...w });
      for (const held of tracks.keys()) if (held !== id && held !== queue[index + 1]?.track.videoId) tracks.delete(held);
    }
    const track = load(id);
    const [first] = neededWindows(route?.audio.currentTime ?? 0);
    for (const k of track.windows.keys()) if (k < first) track.windows.delete(k);
    void pump();
    useKaraoke.setState({
      status: track.failed ? 'failed' : track.windows.has(first) ? 'singing' : 'preparing',
    });
  }

  useKaraoke.setState({ status: 'preparing' });
  void attach().then(() => tick());
  const timer = setInterval(tick, TICK_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    aborts.abort();
    worker.terminate();
    deck?.setInsert(null);
    node?.disconnect();
    useKaraoke.setState({ status: 'off', latencySec: 0 });
  };
}
