import { describe, expect, it } from 'vitest';
import { BINS, HOP } from './dsp';
import { EDGE_SEC, MaskStore, type MaskWindow, MODEL_RATE, neededWindows, nextWindow, STEP_SEC, WINDOW_SAMPLES } from './masks';

// The same cases as TrackMasksTest.kt: SCNet's segments, the phone's and the desktop's.
const FRAMES = 336;
const window = (index: number, value = index + 1, start = index * STEP_SEC): MaskWindow => ({
  start,
  values: new Uint8Array(2 * BINS * FRAMES).fill(value),
  frames: FRAMES,
});

function answer(store: MaskStore, sec: number, rate = 44100): number | null {
  const into = new Float32Array(BINS);
  return store.maskAt(Math.round(sec * rate), rate, 0, into) ? Math.round(into[0]! * 255) : null;
}

describe('masks', () => {
  it('needs the window under the playhead and the next, the earlier one just past a step', () => {
    expect(neededWindows(5)).toEqual([0, 1]);
    expect(neededWindows(10)).toEqual([1, 2]);
    expect(neededWindows(STEP_SEC + EDGE_SEC / 2)).toEqual([0, 1]);
  });

  it('reads a window and hands over a second into the overlap', () => {
    const store = new MaskStore();
    store.add(0, window(0));
    store.add(1, window(1));
    expect(answer(store, 5)).toBe(1);
    expect(answer(store, STEP_SEC + EDGE_SEC - 0.1)).toBe(1);
    expect(answer(store, STEP_SEC + EDGE_SEC + 0.1)).toBe(2);
    expect(answer(store, 2 * STEP_SEC + 1)).toBeNull();
  });

  it('takes a newer window for an index over an older one', () => {
    const store = new MaskStore();
    store.add(0, window(0));
    store.add(0, { ...window(0), values: window(4).values });
    expect(answer(store, 5)).toBe(5);
  });

  it('steps by less than a segment, so the windows overlap', () => {
    // A frame reads the earlier window until EDGE_SEC in, and no window past EDGE_SEC from its end.
    expect(WINDOW_SAMPLES / MODEL_RATE - STEP_SEC).toBeGreaterThanOrEqual(2 * EDGE_SEC - 1e-9);
    expect(Math.floor((WINDOW_SAMPLES - 1) / HOP) + 1).toBe(FRAMES);
  });

  it('follows a window start and maps bins across sample rates', () => {
    const values = new Uint8Array(2 * BINS * FRAMES);
    for (let b = 0; b < BINS; b++) values[b * FRAMES] = b % 200;
    const store = new MaskStore();
    store.add(0, { start: 0.5, values, frames: FRAMES });
    const into = new Float32Array(BINS);
    expect(store.maskAt(24000, 48000, 0, into)).toBe(true);
    // Bin 1000 at 48 kHz is model bin round(1000 * 48000 / 44100) = 1088.
    expect(into[1000]).toBeCloseTo((1088 % 200) / 255, 6);
  });

  describe('which window each pass does next', () => {
    const held = (fast: number[], clean: number[] = []) =>
      new Map<number, { clean: boolean }>([
        ...fast.map((k) => [k, { clean: false }] as const),
        ...clean.map((k) => [k, { clean: true }] as const),
      ]);
    const END = 10;

    it('capable: the fast pass covers the playhead and then the whole song; SCNet works just ahead', () => {
      expect(nextWindow('fast', 0, END, held([]), 0, 'capable')).toBe(0);
      expect(nextWindow('fast', 0, END, held([0, 1]), 0, 'capable')).toBe(2);
      expect(nextWindow('fast', 0, END, held([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 0, 'capable')).toBeNull();
      expect(nextWindow('clean', 0, END, held([0, 1, 2]), 0, 'capable')).toBe(0);
      expect(nextWindow('clean', 0, END, held([], [0, 1, 2]), 0, 'capable')).toBeNull();
    });

    it('strong: SCNet has the playhead from the start; the fast pass covers the rest', () => {
      expect(nextWindow('fast', 0, END, held([]), 0, 'strong')).toBe(3);
      expect(nextWindow('clean', 0, END, held([]), 0, 'strong')).toBe(0);
      // A seek to 50 s with SCNet ~3 s a window: it aims at 53 s, so the fast pass takes the window under 50 s.
      expect(nextWindow('clean', 50, END, held([]), 3, 'strong')).toBe(7);
      expect(nextWindow('fast', 50, END, held([]), 3, 'strong')).toBe(6);
    });

    it('unknown: the fast pass stays at the playhead until SCNet is timed', () => {
      expect(nextWindow('fast', 0, END, held([]), 0, 'unknown')).toBe(0);
      expect(nextWindow('fast', 0, END, held([0, 1]), 0, 'unknown')).toBeNull();
      expect(nextWindow('clean', 0, END, held([0, 1]), 0, 'unknown')).toBe(0);
    });

    it('weak: the fast pass alone, the whole song', () => {
      expect(nextWindow('clean', 0, END, held([]), 0, 'weak')).toBeNull();
      expect(nextWindow('fast', 0, END, held([0, 1]), 0, 'weak')).toBe(2);
    });

    it('a seek lands on windows already done, and fills behind it last', () => {
      expect(nextWindow('fast', 50, END, held([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 0, 'capable')).toBeNull();
      expect(nextWindow('fast', 50, END, held([6, 7, 8, 9]), 0, 'capable')).toBe(0);
      // Its length unknown until decoded: only the playhead's windows.
      expect(nextWindow('fast', 0, Infinity, held([0, 1]), 0, 'capable')).toBeNull();
    });
  });
});
