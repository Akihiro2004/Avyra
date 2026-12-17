/**
 * TrackMasks.kt's lookup for the web: one track's vocal masks, a model window at a time.
 * Window k covers STEP_SEC * k for SCNet's ~7.8 s segment, so each overlaps the next by
 * ~0.5 s; a frame reads the earlier window until EDGE_SEC into the overlap (a window's padded
 * edges are its least trustworthy part). No imports beyond dsp.ts, for the worklet.
 */
import { HOP } from './dsp';

export const STEP_SEC = 7.3;
export const EDGE_SEC = 0.25;
export const MODEL_RATE = 44100;
export const MODEL_FPS = MODEL_RATE / HOP;
/** Samples in one model window at MODEL_RATE: SCNet's segment (models.ts STEM_SEGMENT). */
export const WINDOW_SAMPLES = 343_980;
const MODEL_BINS = 2049;

/** 8 bits a cell, [channel][bin][frame] over the window's frames; frame 0 at `start` seconds. */
export interface MaskWindow {
  start: number;
  values: Uint8Array;
  frames: number;
}

/** The window under `sec` and the one after it. */
export function neededWindows(sec: number): [number, number] {
  let first = Math.floor(sec / STEP_SEC);
  if (first > 0 && sec - first * STEP_SEC < EDGE_SEC) first--;
  return [first, first + 1];
}

/** Windows ahead of the playhead SCNet keeps in hand. */
export const AHEAD = 3;

/**
 * How this computer runs Karaoke, timed once on SCNet and kept: `strong` starts the playhead
 * on SCNet, the fast pass only covering the rest of the song (for seeks); `capable` starts on
 * the fast pass and lets SCNet replace it; `weak` keeps the fast pass alone; `unknown` is
 * capable until timed, with the fast pass held to the playhead so the timing is fair.
 */
export type KaraokeProfile = 'unknown' | 'capable' | 'strong' | 'weak';

/**
 * The window `pass` should work out next for a track `end` windows long (Infinity until its
 * audio is decoded), or null when it has nothing to do. `cleanSec` is how long SCNet's last
 * window took: SCNet works from where the playhead will be once one more is done.
 */
export function nextWindow(
  pass: 'fast' | 'clean',
  sec: number,
  end: number,
  windows: ReadonlyMap<number, { clean: boolean }>,
  cleanSec: number,
  profile: KaraokeProfile,
): number | null {
  const [first] = neededWindows(sec);
  const [cleanFrom] = neededWindows(sec + cleanSec);
  const live = (k: number) => k >= 0 && k < end;
  if (pass === 'clean') {
    if (profile === 'weak') return null;
    for (let k = cleanFrom; k < cleanFrom + AHEAD && live(k); k++) if (!windows.get(k)?.clean) return k;
    return null;
  }
  // A strong computer leaves the windows SCNet is about to do to SCNet.
  const free = (k: number) => live(k) && !windows.has(k) && !(profile === 'strong' && k >= cleanFrom && k < cleanFrom + AHEAD);
  for (let k = first; k < first + 2; k++) if (free(k)) return k;
  if (profile === 'unknown' || !Number.isFinite(end)) return null;
  for (let k = first + 2; k < end; k++) if (free(k)) return k;
  for (let k = 0; k < first; k++) if (free(k)) return k;
  return null;
}

/** A whole song's windows, kept so a seek back is cut at once: ~1.4 MB a window, ~50 MB a 4-minute song. */
export class MaskStore {
  private readonly windows = new Map<number, MaskWindow>();

  add(index: number, window: MaskWindow) {
    this.windows.set(index, window);
  }

  has(index: number) {
    return this.windows.has(index);
  }

  clear() {
    this.windows.clear();
  }

  windowFor(sec: number): MaskWindow | null {
    const k = Math.floor(sec / STEP_SEC);
    const covers = (w: MaskWindow | undefined, margin: number) =>
      w && sec >= w.start && sec < w.start + w.frames / MODEL_FPS - margin ? w : undefined;
    const own = covers(this.windows.get(k), 0);
    const earlier = covers(this.windows.get(k - 1), EDGE_SEC);
    return own && (sec - own.start >= EDGE_SEC || !earlier) ? own : earlier ?? own ?? null;
  }

  /** Fills `into` for one channel of the frame centred on `trackSample` of a `sampleRate` stream. */
  maskAt(trackSample: number, sampleRate: number, channel: number, into: Float32Array): boolean {
    const sec = trackSample / sampleRate;
    const window = this.windowFor(sec);
    if (!window) return false;
    const frame = Math.round((sec - window.start) * MODEL_FPS);
    if (frame < 0 || frame >= window.frames) return false;
    const scale = sampleRate / MODEL_RATE;
    const base = channel * MODEL_BINS;
    for (let bin = 0; bin < into.length; bin++) {
      const b = Math.min(MODEL_BINS - 1, Math.floor(bin * scale + 0.5));
      into[bin] = window.values[(base + b) * window.frames + frame]! / 255;
    }
    return true;
  }
}
