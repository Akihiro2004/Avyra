import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { autoPreamp, band, exportApo, fromGraphic, importApo, matchPreset, qFromOctaves, responseAt, sanitizeBands, EQ_PRESETS, type EqBand } from './model';

describe('eq model', () => {
  it('imports an AutoEQ ParametricEQ.txt', () => {
    const text = [
      'Preamp: -6.4 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 5.6 dB Q 0.70',
      'Filter 2: ON PK Fc 2785 Hz Gain -3.2 dB Q 2.01',
      'Filter 3: ON HSC Fc 10000 Hz Gain -2.0 dB Q 0.70',
      'Filter 4: OFF PK Fc 6.2 kHz Gain 1 dB BW Oct 1',
      'nonsense line',
    ].join('\n');
    const { bands, preamp, skipped } = importApo(text);
    expect(preamp).toBe(-6.4);
    expect(skipped).toBe(1);
    expect(bands.map((b) => [b.type, b.freq, b.gain, +b.q.toFixed(3), b.on])).toEqual([
      ['lowShelf', 105, 5.6, 0.7, true],
      ['peak', 2785, -3.2, 2.01, true],
      ['highShelf', 10000, -2, 0.7, true],
      ['peak', 6200, 1, +qFromOctaves(1).toFixed(3), false],
    ]);
  });

  it('reads APO channels, cuts and shelf slopes', () => {
    const { bands } = importApo('Channel: L\nFilter: ON HP Fc 30 Hz\nChannel: all\nFilter: ON NO Fc 60 Hz Q 30\nFilter: ON LSC 12 dB Fc 200 Hz Gain 6 dB');
    expect(bands.map((b) => [b.type, b.channel])).toEqual([
      ['lowCut', 'left'],
      ['notch', 'stereo'],
      ['lowShelf', 'stereo'],
    ]);
    expect(bands[2]!.q).toBeCloseTo(Math.SQRT1_2, 3);
  });

  it('round-trips through APO text with the same response', () => {
    const bands: EqBand[] = [band('lowCut', 25, 0, Math.SQRT1_2, { slope: 24 }), band('peak', 300, -3, 1.4), band('highShelf', 9000, 2.5, 0.7)];
    const again = importApo(exportApo(bands, -2.5));
    expect(again.preamp).toBe(-2.5);
    for (const f of [20, 40, 300, 1000, 12_000]) expect(responseAt(again.bands, f)).toBeCloseTo(responseAt(bands, f), 1);
  });

  it('opens the old 10-band graphic settings and keeps presets recognisable', () => {
    const bands = fromGraphic([6, 5.5, 4.5, 2.5, 0.5, 0, 0, 0, 0, 0]);
    expect(bands).toHaveLength(5);
    expect(bands[0]!.type).toBe('lowShelf');
    expect(matchPreset(bands)).toBe('Bass Boost');
    expect(matchPreset(EQ_PRESETS.Telephone!())).toBe('Telephone');
    expect(matchPreset([])).toBe('Flat');
  });

  it('auto preamp takes back the curve’s highest point', () => {
    expect(autoPreamp([])).toBe(-0);
    expect(autoPreamp([band('peak', 1000, 6, 1)])).toBeCloseTo(-6, 1);
    expect(autoPreamp([band('peak', 1000, -6, 1)])).toBe(-0);
  });

  it('sanitises anything stored', () => {
    const [b] = sanitizeBands([{ type: 'bogus', freq: 1e9, gain: -99, q: 0, slope: 7, channel: 'x', dyn: { on: true } }]);
    expect(b).toMatchObject({ type: 'peak', freq: 22_000, gain: -24, q: 0.1, slope: 12, channel: 'stereo' });
    expect(b!.dyn.on).toBe(true);
    expect(sanitizeBands([{ type: 'notch', dyn: { on: true } }])[0]!.dyn.on).toBe(false);
    expect(sanitizeBands('nope')).toEqual([]);
  });
});

// ---- The audio thread, run here on a sine ------------------------------------------------------

type Processor = { port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void }; process: (i: Float32Array[][], o: Float32Array[][]) => boolean };
let Ctor: new () => Processor;
const globals = globalThis as Record<string, unknown>;

beforeAll(async () => {
  globals.sampleRate = 48_000;
  globals.AudioWorkletProcessor = class {
    port = { onmessage: null, postMessage: () => undefined };
  };
  globals.registerProcessor = (_: string, ctor: new () => Processor) => (Ctor = ctor);
  await import('./eq.worklet');
});
afterAll(() => {
  delete globals.sampleRate;
  delete globals.AudioWorkletProcessor;
  delete globals.registerProcessor;
});

/** RMS of the last 0.2 s after feeding [hz] through [bands] for 1 s. */
function run(bands: EqBand[], hz: number, extra: Record<string, unknown> = {}, right = false): [number, number] {
  const p = new Ctor();
  p.port.onmessage!({ data: { bands, preamp: 0, bypass: false, solo: null, character: 'matched', ...extra } });
  let sumL = 0;
  let sumR = 0;
  let n = 0;
  for (let block = 0; block < 375; block++) {
    const l = new Float32Array(128);
    const r = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const v = 0.25 * Math.sin((2 * Math.PI * hz * (block * 128 + i)) / 48_000);
      l[i] = v;
      r[i] = right ? -v : v;
    }
    const out = [new Float32Array(128), new Float32Array(128)];
    p.process([[l, r]], [out]);
    if (block >= 300) {
      for (let i = 0; i < 128; i++) {
        sumL += out[0]![i]! ** 2;
        sumR += out[1]![i]! ** 2;
        n++;
      }
    }
  }
  const ref = 0.25 / Math.SQRT2;
  return [20 * Math.log10(Math.sqrt(sumL / n) / ref), 20 * Math.log10(Math.sqrt(sumR / n) / ref)];
}

describe('eq audio thread', () => {
  it('applies a bell to the music', () => {
    const [l, r] = run([band('peak', 1000, 6, 1)], 1000);
    expect(l).toBeCloseTo(6, 0);
    expect(r).toBeCloseTo(6, 0);
    expect(run([band('peak', 1000, 6, 4)], 100)[0]).toBeCloseTo(0, 0);
  });

  it('works per channel and on mid/side', () => {
    const [l, r] = run([band('peak', 1000, -12, 1, { channel: 'left' })], 1000);
    expect(l).toBeCloseTo(-12, 0);
    expect(r).toBeCloseTo(0, 1);
    // An out-of-phase tone is all side: a mid cut leaves it alone, a side cut takes it down.
    expect(run([band('peak', 1000, -12, 1, { channel: 'mid' })], 1000, {}, true)[0]).toBeCloseTo(0, 1);
    expect(run([band('peak', 1000, -12, 1, { channel: 'side' })], 1000, {}, true)[0]).toBeCloseTo(-12, 0);
  });

  it('preamp, bypass, cuts and dynamics', () => {
    expect(run([], 1000, { preamp: -6 })[0]).toBeCloseTo(-6, 1);
    expect(run([band('peak', 1000, 12, 1)], 1000, { bypass: true })[0]).toBeCloseTo(0, 1);
    expect(run([band('lowCut', 200, 0, Math.SQRT1_2, { slope: 48 })], 50)[0]).toBeLessThan(-40);
    // A loud tone over the threshold pulls the dynamic band down: -12 dBFS sine, threshold -30, 4:1 → about 13.5 dB, capped at the 9 dB range.
    const dyn = run([band('peak', 1000, 0, 2, { dyn: { on: true, threshold: -30, ratio: 4, range: 9, attack: 5, release: 80 } })], 1000)[0];
    expect(dyn).toBeLessThan(-7);
    expect(dyn).toBeGreaterThan(-9.5);
  });
});
