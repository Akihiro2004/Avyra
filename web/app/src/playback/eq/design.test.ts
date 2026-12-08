import { describe, expect, it } from 'vitest';
import { butterworthQs, designBand, responseDb, type BandShape } from './design';

const FS = 48_000;
const band = (shape: Partial<BandShape>): BandShape => ({ type: 'peak', freq: 1000, gain: 0, q: 1, slope: 12, ...shape });

/** The analog prototypes the matched designs aim for. */
const analogPeakDb = (f: number, f0: number, gain: number, q: number) => {
  const G = 10 ** (gain / 20);
  const x = f / f0;
  const num = (1 - x * x) ** 2 + (x * Math.sqrt(G)) ** 2 / (q * q);
  const den = (1 - x * x) ** 2 + x ** 2 / (G * q * q);
  return 10 * Math.log10(num / den);
};

describe('eq filter design', () => {
  it('matched bells hit their gain at the centre and are flat at DC', () => {
    for (const freq of [40, 1000, 8000, 16_000, 20_000]) {
      for (const gain of [-12, 6, 18]) {
        const s = designBand(band({ freq, gain, q: 2 }), FS);
        expect(responseDb(s, freq, FS)).toBeCloseTo(gain, 1);
        expect(responseDb(s, 0.01, FS)).toBeCloseTo(0, 2);
      }
    }
  });

  it('a 16 kHz bell keeps its analog shape where the cookbook one cramps', () => {
    const shape = band({ freq: 16_000, gain: 9, q: 1 });
    const matched = designBand(shape, FS, 'matched');
    const classic = designBand(shape, FS, 'classic');
    for (const f of [8000, 12_000, 20_000]) {
      const want = analogPeakDb(f, 16_000, 9, 1);
      expect(Math.abs(responseDb(matched, f, FS) - want)).toBeLessThan(0.6);
    }
    // The bilinear bell is noticeably narrower above the centre.
    expect(Math.abs(responseDb(classic, 20_000, FS) - analogPeakDb(20_000, 16_000, 9, 1))).toBeGreaterThan(1);
  });

  it('cuts fall at their slope and sit at -3 dB (Butterworth) at the corner', () => {
    for (const slope of [6, 12, 24, 48]) {
      const hp = designBand(band({ type: 'lowCut', freq: 100, q: Math.SQRT1_2, slope }), FS);
      expect(responseDb(hp, 100, FS)).toBeCloseTo(-3.01, 0);
      expect(responseDb(hp, 10_000, FS)).toBeCloseTo(0, 1);
      // An octave and a half under the corner, close to the nominal slope.
      expect(responseDb(hp, 25, FS)).toBeLessThan(-slope * 2 * 0.85);
      const lp = designBand(band({ type: 'highCut', freq: 5000, q: Math.SQRT1_2, slope }), FS);
      expect(responseDb(lp, 5000, FS)).toBeCloseTo(-3.01, 0);
      expect(responseDb(lp, 50, FS)).toBeCloseTo(0, 1);
    }
  });

  it('shelves reach their gain, band-pass peaks at unity, notch nulls', () => {
    const low = designBand(band({ type: 'lowShelf', freq: 200, gain: 6, q: Math.SQRT1_2 }), FS);
    expect(responseDb(low, 20, FS)).toBeCloseTo(6, 1);
    expect(responseDb(low, 200, FS)).toBeCloseTo(3, 0);
    expect(responseDb(low, 10_000, FS)).toBeCloseTo(0, 1);
    const high = designBand(band({ type: 'highShelf', freq: 8000, gain: -6, q: Math.SQRT1_2 }), FS);
    expect(responseDb(high, 22_000, FS)).toBeCloseTo(-6, 0);
    expect(responseDb(high, 100, FS)).toBeCloseTo(0, 1);
    expect(responseDb(designBand(band({ type: 'bandPass', freq: 3000, q: 4 }), FS), 3000, FS)).toBeCloseTo(0, 1);
    expect(responseDb(designBand(band({ type: 'notch', freq: 60, q: 10 }), FS), 60, FS)).toBeLessThan(-60);
  });

  it('every design is stable', () => {
    for (const type of ['peak', 'lowShelf', 'highShelf', 'lowCut', 'highCut', 'notch', 'bandPass'] as const) {
      for (const freq of [10, 100, 1000, 10_000, 23_900]) {
        for (const q of [0.1, 0.707, 5, 40]) {
          for (const s of designBand(band({ type, freq, q, gain: 12, slope: 48 }), FS)) {
            // Inside the stability triangle: |a2| < 1, |a1| < 1 + a2.
            expect(Math.abs(s.a2)).toBeLessThan(1);
            expect(Math.abs(s.a1)).toBeLessThan(1 + s.a2 + 1e-12);
          }
        }
      }
    }
  });

  it('gives Butterworth section Qs', () => {
    expect(butterworthQs(2)[0]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(butterworthQs(4).map((q) => +q.toFixed(4))).toEqual([0.5412, 1.3066]);
  });
});
