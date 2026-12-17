/**
 * Karaoke while it is on: the cut in the front deck's graph, and its masks worked out a
 * window at a time just ahead of the playhead (KaraokeMasks.kt's job on the phone).
 *
 * The track's audio is fetched and decoded on its own, as Automix's analysis does, then
 * sliced into model windows for the worker. The page keeps the playing track's samples
 * and masks and, from its last 40 s, the next one's, so it starts already cut.
 *
 * Two workers, a window at a time each, always the one most wanted (masks.ts nextWindow).
 * The fast one runs open-unmix, weaker but a fraction of the work, over the whole song, so a
 * seek anywhere lands on something already cut. The clean one runs SCNet over the window the
 * playhead will be in once one is done and the two after it, each replacing the fast pass's.
 * Every window is kept until the track changes, so a seek back is clean at once. Then the
 * next track's start, from its last 40 s.
 *
 * SCNet's second window (the first carries the model's loading) sorts this computer into a
 * profile that is kept (KaraokeProfile): a strong one has SCNet on the playhead from the start,
 * a capable one starts on the fast pass, and one too slow for SCNet to keep up stops it, for
 * good, and keeps the fast pass.
 */
import workletUrl from './karaoke.worklet.ts?worker&url';
import { fetchTrackAudio } from '@/playback/automix/fetchAudio';
import { karaokeRoute, usePlayer } from '@/state/player';
import { LATENCY } from './dsp';
import type { KaraokeMessage } from './karaoke.worklet';
import type { MaskRequest, MaskResponse } from './karaoke.worker';
import {
  type KaraokeProfile,
  MODEL_RATE,
  type MaskWindow,
  neededWindows,
  nextWindow,
  STEP_SEC,
  WINDOW_SAMPLES,
} from './masks';
import { useKaraoke } from './store';

const TICK_MS = 250;
const NEXT_FROM_END_SEC = 40;
/** SCNet is too slow here once this many windows in a row take longer than this share of their step. */
const SLOW_WINDOWS = 2;
const SLOW_SHARE = 0.8;
/** SCNet this many times faster than playback starts the playhead on it (the phone's KaraokeDevice.STRONG_SPEED). */
const STRONG_SPEED = 2.5;
/** The kept profile; `vocals` is what versions before 1.1.16 kept for a weak computer. */
const PROFILE_KEY = 'avyra:karaoke-model';

function storedProfile(): KaraokeProfile {
  const kept = localStorage.getItem(PROFILE_KEY);
  if (kept === 'vocals' || kept === 'weak') return 'weak';
  return kept === 'strong' || kept === 'capable' ? kept : 'unknown';
}

interface TrackAudio {
  id: string;
  samples: Promise<{ left: Float32Array; right: Float32Array } | null>;
  /** `clean` when SCNet's, else the fast pass's. */
  windows: Map<number, MaskWindow & { clean: boolean }>;
  /** The first window past the track's end, once its audio is decoded. */
  end: number;
  failed: boolean;
}

type Pass = 'fast' | 'clean';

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
  const spawn = (pass: Pass) => {
    const worker = new Worker(new URL('./karaoke.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<MaskResponse>) => received(pass, e.data);
    // The worker itself gone (an abort in the runtime): nothing more will come from it.
    worker.onerror = (e) => {
      console.warn(`[karaoke] ${pass} worker died`, e.message);
      if (pass === 'clean') useVocalsModel(false);
      else if (current) load(current).failed = true;
    };
    return worker;
  };
  const workers: Record<Pass, Worker> = { fast: spawn('fast'), clean: spawn('clean') };
  const busy: Record<Pass, boolean> = { fast: false, clean: false };
  let current = '';
  let profile = storedProfile();
  let slowWindows = 0;
  /** SCNet windows worked out this visit: the first carries the model's one-off loading, so it isn't timed. */
  let cleanWindows = 0;
  /** How long the last SCNet window took, so the clean pass aims where the playhead will be. */
  let cleanSec = 0;

  const post = (m: KaraokeMessage, transfer: Transferable[] = []) => node?.port.postMessage(m, transfer);
  const fail = () => useKaraoke.setState({ status: 'failed' });

  function load(id: string): TrackAudio {
    let track = tracks.get(id);
    if (track) return track;
    const created: TrackAudio = { id, windows: new Map(), end: Infinity, failed: false, samples: Promise.resolve(null) };
    created.samples = fetchTrackAudio(id, aborts.signal)
      .then(({ bytes }) => new OfflineAudioContext(2, 1, MODEL_RATE).decodeAudioData(bytes))
      .then((buffer) => {
        created.end = Math.ceil(buffer.length / (STEP_SEC * MODEL_RATE));
        return {
          left: buffer.getChannelData(0),
          right: buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)),
        };
      })
      .catch((error: unknown) => {
        if (!stopped) console.warn('[karaoke] could not read', id, error);
        created.failed = true;
        return null;
      });
    tracks.set(id, created);
    return created;
  }

  /** The window [pass]'s worker should do next, or null when it has nothing to do. */
  function wanted(pass: Pass): { track: TrackAudio; index: number } | null {
    if (!current) return null;
    const track = load(current);
    if (track.failed) return null;
    const sec = route?.audio.currentTime ?? 0;
    const k = nextWindow(pass, sec, track.end, track.windows, cleanSec, profile);
    if (k !== null) return { track, index: k };
    // The next track's start: SCNet's on a strong computer, the fast pass's on a weak one, either otherwise.
    if ((pass === 'clean' && profile === 'weak') || (pass === 'fast' && profile === 'strong')) return null;
    const { queue, index } = usePlayer.getState();
    const next = queue[index + 1]?.track.videoId;
    const duration = route?.audio.duration ?? NaN;
    if (next && next !== current && Number.isFinite(duration) && duration - sec < NEXT_FROM_END_SEC) {
      const upcoming = load(next);
      for (let k = 0; k < 2 && k < upcoming.end && !upcoming.failed; k++) {
        const held = upcoming.windows.get(k);
        if (!held || (pass === 'clean' && !held.clean)) return { track: upcoming, index: k };
      }
    }
    return null;
  }

  function pump() {
    void send('fast');
    void send('clean');
  }

  async function send(pass: Pass) {
    if (busy[pass] || stopped) return;
    const next = wanted(pass);
    if (!next) return;
    busy[pass] = true;
    const { track, index } = next;
    const samples = await track.samples;
    if (stopped) return;
    const from = Math.round(index * STEP_SEC * MODEL_RATE);
    if (!samples || from >= samples.left.length) {
      busy[pass] = false;
      return;
    }
    const left = samples.left.slice(from, from + WINDOW_SAMPLES);
    const right = samples.right.slice(from, from + WINDOW_SAMPLES);
    const request = { id: track.id, index, model: pass === 'clean' ? 'stems' : 'vocals', left, right } satisfies MaskRequest;
    workers[pass].postMessage(request, [left.buffer, right.buffer]);
  }

  function received(pass: Pass, m: MaskResponse) {
    busy[pass] = false;
    const track = tracks.get(m.id);
    if ('error' in m) {
      console.warn('[karaoke] mask failed', m.id, m.index, m.model, m.error);
      // SCNet that won't run here (no memory for it, say): the fast pass alone for this visit.
      if (m.model === 'stems') useVocalsModel(false);
      else if (track) track.failed = true;
      return pump();
    }
    const clean = m.model === 'stems';
    if (clean) {
      cleanSec = m.ms / 1000;
      if (++cleanWindows > 1) {
        slowWindows = m.ms > STEP_SEC * 1000 * SLOW_SHARE ? slowWindows + 1 : 0;
        if (slowWindows >= SLOW_WINDOWS) useVocalsModel(true);
        else if (profile === 'unknown') {
          profile = (STEP_SEC * 1000) / m.ms >= STRONG_SPEED ? 'strong' : 'capable';
          localStorage.setItem(PROFILE_KEY, profile);
          console.info(`[karaoke] SCNet at ${((STEP_SEC * 1000) / m.ms).toFixed(2)}x here: ${profile}`);
        }
      }
    }
    // A late fast window never covers a clean one.
    if (track && (clean || !track.windows.get(m.index)?.clean)) {
      const window: MaskWindow = { start: m.index * STEP_SEC, values: m.values, frames: m.frames };
      track.windows.set(m.index, { ...window, clean });
      if (m.id === current) post({ type: 'window', id: m.id, index: m.index, ...window });
    }
    pump();
  }

  function useVocalsModel(forGood: boolean) {
    if (profile === 'weak') return;
    console.warn(`[karaoke] SCNet ${forGood ? 'is too slow' : 'failed'} here; using open-unmix`);
    profile = 'weak';
    if (forGood) localStorage.setItem(PROFILE_KEY, profile);
    // Its session holds ~1 GB; the fast pass carries on alone.
    workers.clean.terminate();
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
    pump();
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
    workers.fast.terminate();
    workers.clean.terminate();
    deck?.setInsert(null);
    node?.disconnect();
    useKaraoke.setState({ status: 'off', latencySec: 0 });
  };
}
