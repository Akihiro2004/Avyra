import { designBand, type Character } from './design';
import type { EqBand } from './model';

/*
 * Avyra's parametric equaliser on the audio thread (an AudioWorklet).
 *
 * Per 128-frame block:
 *   input → preamp → band 1 → … → band N → (solo: just the soloed band's region) → bypass blend → output
 *
 * - Double-precision transposed direct form II biquads.
 * - Frequency, gain and Q glide to new values over ~30 ms and the coefficients
 *   are recomputed per block while they move, so dragging a band never zips or clicks.
 * - Turning a band (or the whole EQ) on or off crossfades it.
 * - Each band filters Stereo, Left, Right, Mid or Side.
 * - Dynamic bands: a band-pass detector at the band's frequency drives an RMS
 *   envelope; above the threshold the band's gain is pulled down at the ratio,
 *   by up to the range (a de-esser, a boom tamer).
 * - A band that is off and faded out costs nothing.
 * - Peaks in and out, and each dynamic band's gain change, go to the page about 20 times a second.
 */

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: new () => unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface EqConfig {
  bands: EqBand[];
  preamp: number;
  bypass: boolean;
  solo: number | null;
  character: Character;
}

export interface EqMeter {
  inPeak: [number, number];
  outPeak: [number, number];
  /** Gain each dynamic band is pulling right now, dB (≤ 0), by band id. */
  dyn: Record<number, number>;
}

const BLOCK = 128;
const GLIDE_S = 0.03;

/** Coefficients and per-channel state for a cascade of biquads. */
class Cascade {
  c = new Float64Array(0);
  z = new Float64Array(0);
  n = 0;

  set(sections: { b0: number; b1: number; b2: number; a1: number; a2: number }[]) {
    if (sections.length !== this.n) {
      this.n = sections.length;
      this.c = new Float64Array(this.n * 5);
      this.z = new Float64Array(this.n * 4);
    }
    sections.forEach((s, k) => this.c.set([s.b0, s.b1, s.b2, s.a1, s.a2], k * 5));
  }

  run(buf: Float64Array, ch: number) {
    const { c, z } = this;
    for (let k = 0; k < this.n; k++) {
      const o = k * 5;
      const b0 = c[o]!, b1 = c[o + 1]!, b2 = c[o + 2]!, a1 = c[o + 3]!, a2 = c[o + 4]!;
      const zi = k * 4 + ch * 2;
      let z1 = z[zi]!, z2 = z[zi + 1]!;
      for (let i = 0; i < BLOCK; i++) {
        const x = buf[i]!;
        const y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        buf[i] = y;
      }
      // Flush denormals: a decaying tail in the 1e-300s is slow on x86.
      z[zi] = Math.abs(z1) < 1e-25 ? 0 : z1;
      z[zi + 1] = Math.abs(z2) < 1e-25 ? 0 : z2;
    }
  }
}

class BandRunner {
  target: EqBand;
  freq: number;
  gain: number;
  q: number;
  mix = 0;
  dynDb = 0;
  env = 0;
  filter = new Cascade();
  detector = new Cascade();
  private designed = '';
  private detectorFor = '';

  constructor(b: EqBand) {
    this.target = b;
    this.freq = b.freq;
    this.gain = b.gain;
    this.q = b.q;
  }

  /** Glide one block toward the target, then redesign if anything moved. */
  update(k: number, character: Character) {
    const t = this.target;
    this.freq = settle(this.freq * (t.freq / this.freq) ** k, t.freq);
    this.q = settle(this.q * (t.q / this.q) ** k, t.q);
    this.gain = settle(this.gain + (t.gain - this.gain) * k, t.gain);
    const gain = this.gain + this.dynDb;
    const key = `${t.type}|${t.slope}|${character}|${this.freq.toPrecision(7)}|${this.q.toPrecision(6)}|${gain.toFixed(3)}`;
    if (key !== this.designed) {
      this.designed = key;
      this.filter.set(designBand({ type: t.type, freq: this.freq, gain, q: this.q, slope: t.slope }, sampleRate, character));
    }
    if (t.dyn.on) {
      const dkey = `${this.freq.toPrecision(5)}|${this.q.toPrecision(4)}`;
      if (dkey !== this.detectorFor) {
        this.detectorFor = dkey;
        this.detector.set(designBand({ type: 'bandPass', freq: this.freq, gain: 0, q: Math.max(this.q, 0.5), slope: 12 }, sampleRate, 'classic'));
      }
    }
  }
}

/** Snap to the target once within a hair, so a settled band stops redesigning. */
const settle = (v: number, target: number) => (Math.abs(v - target) <= Math.abs(target) * 1e-5 + 1e-6 ? target : v);

class AvyraEq extends AudioWorkletProcessor {
  private bands: BandRunner[] = [];
  private character: Character = 'matched';
  private preamp = 1;
  private preTarget = 1;
  private wet = 1;
  private wetTarget = 1;
  private solo: number | null = null;
  private soloFilter = new Cascade();
  private soloKey = '';
  private L = new Float64Array(BLOCK);
  private R = new Float64Array(BLOCK);
  private dryL = new Float64Array(BLOCK);
  private dryR = new Float64Array(BLOCK);
  private tA = new Float64Array(BLOCK);
  private tB = new Float64Array(BLOCK);
  private dA = new Float64Array(BLOCK);
  private dB = new Float64Array(BLOCK);
  private glide = 1 - Math.exp(-BLOCK / (sampleRate * GLIDE_S));
  private peaks: [number, number, number, number] = [0, 0, 0, 0];
  private sinceMeter = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<EqConfig>) => this.configure(e.data);
  }

  private configure(cfg: EqConfig) {
    this.character = cfg.character;
    this.preTarget = 10 ** (cfg.preamp / 20);
    this.wetTarget = cfg.bypass ? 0 : 1;
    this.solo = cfg.solo;
    const old = new Map(this.bands.map((b) => [b.target.id, b]));
    this.bands = cfg.bands.map((b) => {
      const runner = old.get(b.id);
      if (!runner) return new BandRunner(b);
      // A new type or slope is a new filter: start its state fresh rather than glide between unrelated shapes.
      if (runner.target.type !== b.type || runner.target.slope !== b.slope) {
        runner.filter = new Cascade();
        runner.freq = b.freq;
        runner.q = b.q;
        runner.gain = b.gain;
      }
      if (!b.dyn.on) runner.dynDb = 0;
      runner.target = b;
      return runner;
    });
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0] ?? [];
    const output = outputs[0]!;
    const inL = input[0];
    const inR = input[1] ?? inL;
    const { L, R, dryL, dryR } = this;
    const peaks = this.peaks;
    for (let i = 0; i < BLOCK; i++) {
      const l = inL ? inL[i]! : 0;
      const r = inR ? inR[i]! : 0;
      dryL[i] = l;
      dryR[i] = r;
      peaks[0] = Math.max(peaks[0], Math.abs(l));
      peaks[1] = Math.max(peaks[1], Math.abs(r));
    }

    // Preamp, ramped across the block.
    const p0 = this.preamp;
    const p1 = (this.preamp = settle(p0 + (this.preTarget - p0) * this.glide * 2, this.preTarget));
    for (let i = 0; i < BLOCK; i++) {
      const g = p0 + ((p1 - p0) * i) / BLOCK;
      L[i] = dryL[i]! * g;
      R[i] = dryR[i]! * g;
    }

    for (const band of this.bands) this.runBand(band);

    if (this.solo !== null) this.runSolo();

    // Bypass, crossfaded.
    const w0 = this.wet;
    const w1 = (this.wet = settle(w0 + (this.wetTarget - w0) * this.glide * 2, this.wetTarget));
    const outL = output[0]!;
    const outR = output[1] ?? output[0]!;
    for (let i = 0; i < BLOCK; i++) {
      const w = w0 + ((w1 - w0) * i) / BLOCK;
      const l = dryL[i]! + (L[i]! - dryL[i]!) * w;
      const r = dryR[i]! + (R[i]! - dryR[i]!) * w;
      outL[i] = l;
      if (outR !== outL) outR[i] = r;
      peaks[2] = Math.max(peaks[2], Math.abs(l));
      peaks[3] = Math.max(peaks[3], Math.abs(r));
    }

    this.sinceMeter += BLOCK;
    if (this.sinceMeter >= 2048) {
      this.sinceMeter = 0;
      const dyn: Record<number, number> = {};
      for (const b of this.bands) if (b.target.dyn.on) dyn[b.target.id] = b.dynDb;
      const meter: EqMeter = { inPeak: [peaks[0], peaks[1]], outPeak: [peaks[2], peaks[3]], dyn };
      this.port.postMessage(meter);
      this.peaks = [0, 0, 0, 0];
    }
    return true;
  }

  private runBand(band: BandRunner) {
    const t = band.target;
    const mixTarget = t.on ? 1 : 0;
    if (band.mix === 0 && mixTarget === 0) return;
    band.update(this.glide, this.character);
    const { L, R, tA, tB } = this;

    // The channel this band works on, as one or two buffers.
    const mid = t.channel === 'mid';
    const side = t.channel === 'side';
    if (mid || side) {
      for (let i = 0; i < BLOCK; i++) {
        tA[i] = (L[i]! + R[i]!) * 0.5;
        tB[i] = (L[i]! - R[i]!) * 0.5;
      }
    }
    const work = mid ? tA : side ? tB : null;

    if (t.dyn.on) this.detect(band, work ?? (t.channel === 'right' ? R : L), t.channel === 'stereo' ? R : null);

    // Keep the band's input for a crossfade while it turns on or off.
    const m0 = band.mix;
    const m1 = (band.mix = settle(m0 + (mixTarget - m0) * this.glide * 2, mixTarget));
    const fading = m0 !== 1 || m1 !== 1;
    const before = fading ? [Float64Array.from(work ?? L), Float64Array.from(work ? L : R)] : null;

    if (work) band.filter.run(work, 0);
    else {
      if (t.channel !== 'right') band.filter.run(L, 0);
      if (t.channel !== 'left') band.filter.run(R, 1);
    }

    if (before) {
      const a = work ?? L;
      const b = work ? null : R;
      for (let i = 0; i < BLOCK; i++) {
        const m = m0 + ((m1 - m0) * i) / BLOCK;
        a[i] = before[0]![i]! + (a[i]! - before[0]![i]!) * m;
        if (b) b[i] = before[1]![i]! + (b[i]! - before[1]![i]!) * m;
      }
    }
    if (work) {
      for (let i = 0; i < BLOCK; i++) {
        L[i] = tA[i]! + tB[i]!;
        R[i] = tA[i]! - tB[i]!;
      }
    }
  }

  /** RMS of the band's region (linked across both channels for a stereo band) → gain reduction. */
  private detect(band: BandRunner, a: Float64Array, b: Float64Array | null) {
    const d = band.target.dyn;
    const s1 = this.dA;
    s1.set(a);
    band.detector.run(s1, 0);
    let s2: Float64Array | null = null;
    if (b) {
      s2 = this.dB;
      s2.set(b);
      band.detector.run(s2, 1);
    }
    const att = Math.exp(-1 / (sampleRate * d.attack * 0.001));
    const rel = Math.exp(-1 / (sampleRate * d.release * 0.001));
    let env = band.env;
    for (let i = 0; i < BLOCK; i++) {
      const x = s2 ? Math.max(s1[i]! * s1[i]!, s2[i]! * s2[i]!) : s1[i]! * s1[i]!;
      env = x + (env - x) * (x > env ? att : rel);
    }
    band.env = env < 1e-20 ? 0 : env;
    // RMS in dBFS; ×2 turns mean square into a sine's peak-referenced level.
    const level = 10 * Math.log10(band.env * 2 + 1e-20);
    const over = level - d.threshold;
    band.dynDb = over > 0 ? -Math.min(d.range, over * (1 - 1 / d.ratio)) : 0;
  }

  /** Solo: only the soloed band's region, so you can hear what it's working on. */
  private runSolo() {
    const b = this.bands.find((x) => x.target.id === this.solo);
    if (!b) return;
    const t = b.target;
    const center = t.type === 'lowCut' || t.type === 'highShelf' ? t.freq * 2 : t.type === 'highCut' || t.type === 'lowShelf' ? t.freq / 2 : t.freq;
    const key = `${center.toPrecision(5)}|${t.q.toPrecision(4)}`;
    if (key !== this.soloKey) {
      this.soloKey = key;
      this.soloFilter.set(designBand({ type: 'bandPass', freq: center, gain: 0, q: Math.max(t.q, 0.7), slope: 12 }, sampleRate, 'matched'));
    }
    this.soloFilter.run(this.L, 0);
    this.soloFilter.run(this.R, 1);
  }
}

registerProcessor('avyra-eq', AvyraEq);
