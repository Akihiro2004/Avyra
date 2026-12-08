import { butterworthQs, designBand, responseDb, SLOPES, type BandType, type Character } from './design';

/**
 * The parametric equaliser's settings: bands, preamp, and the Equalizer APO /
 * AutoEQ text format ("Filter 1: ON PK Fc 105 Hz Gain -3.2 dB Q 0.70"), so the
 * thousands of AutoEQ headphone corrections and any APO config paste straight in.
 */

export type { BandType, Character };
export type EqChannel = 'stereo' | 'left' | 'right' | 'mid' | 'side';

/** Downward dynamics on a band: above [threshold] its gain is pulled down at [ratio], by up to [range] dB. */
export interface EqDynamics {
  on: boolean;
  threshold: number;
  ratio: number;
  range: number;
  attack: number;
  release: number;
}

export interface EqBand {
  id: number;
  on: boolean;
  type: BandType;
  freq: number;
  gain: number;
  q: number;
  slope: number;
  channel: EqChannel;
  dyn: EqDynamics;
}

export const MAX_BANDS = 24;
export const GAIN_MAX = 24;
export const FREQ_MIN = 10;
export const FREQ_MAX = 22_000;
export const Q_MIN = 0.1;
export const Q_MAX = 40;
export const PREAMP_MIN = -30;
export const PREAMP_MAX = 12;

export const TYPE_LABELS: Record<BandType, string> = {
  peak: 'Bell',
  lowShelf: 'Low Shelf',
  highShelf: 'High Shelf',
  lowCut: 'Low Cut',
  highCut: 'High Cut',
  notch: 'Notch',
  bandPass: 'Band Pass',
};

export const CHANNEL_LABELS: Record<EqChannel, string> = { stereo: 'Stereo', left: 'Left', right: 'Right', mid: 'Mid', side: 'Side' };

/** Which types have a gain. */
export const hasGain = (t: BandType) => t === 'peak' || t === 'lowShelf' || t === 'highShelf';
/** Dynamics move a band's gain, so only gain bands get them. */
export const canBeDynamic = hasGain;

export const DEFAULT_DYN: EqDynamics = { on: false, threshold: -24, ratio: 3, range: 12, attack: 5, release: 80 };

let nextId = 1;
export const newId = () => nextId++;

export function band(type: BandType, freq: number, gain = 0, q = Math.SQRT1_2, extra: Partial<EqBand> = {}): EqBand {
  return { id: newId(), on: true, type, freq, gain, q, slope: 12, channel: 'stereo', dyn: { ...DEFAULT_DYN }, ...extra };
}

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

const TYPES = Object.keys(TYPE_LABELS) as BandType[];
const CHANNELS = Object.keys(CHANNEL_LABELS) as EqChannel[];

/** Anything stored or imported, made safe to feed the audio thread. */
export function sanitizeBands(raw: unknown): EqBand[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_BANDS).flatMap((r: Partial<EqBand> | null) => {
    if (!r || typeof r !== 'object') return [];
    const type = TYPES.includes(r.type as BandType) ? (r.type as BandType) : 'peak';
    const d = (r.dyn ?? {}) as Partial<EqDynamics>;
    return [
      {
        id: newId(),
        on: r.on !== false,
        type,
        freq: num(r.freq, FREQ_MIN, FREQ_MAX, 1000),
        gain: num(r.gain, -GAIN_MAX, GAIN_MAX, 0),
        q: num(r.q, Q_MIN, Q_MAX, Math.SQRT1_2),
        slope: SLOPES.includes(r.slope as (typeof SLOPES)[number]) ? (r.slope as number) : 12,
        channel: CHANNELS.includes(r.channel as EqChannel) ? (r.channel as EqChannel) : 'stereo',
        dyn: {
          on: d.on === true && canBeDynamic(type),
          threshold: num(d.threshold, -60, 0, DEFAULT_DYN.threshold),
          ratio: num(d.ratio, 1, 20, DEFAULT_DYN.ratio),
          range: num(d.range, 0, 24, DEFAULT_DYN.range),
          attack: num(d.attack, 0.5, 200, DEFAULT_DYN.attack),
          release: num(d.release, 5, 2000, DEFAULT_DYN.release),
        },
      },
    ];
  });
}

/** Bands compared by what they do (ids aside), for "is this still preset X". */
export function sameBands(a: EqBand[], b: EqBand[]): boolean {
  const key = (x: EqBand) =>
    [x.on, x.type, Math.round(x.freq), x.gain.toFixed(1), x.q.toFixed(2), x.slope, x.channel, x.dyn.on, x.dyn.threshold, x.dyn.ratio].join();
  return a.length === b.length && a.every((x, i) => key(x) === key(b[i]!));
}

export const cloneBands = (bands: EqBand[]) => bands.map((b) => ({ ...b, id: newId(), dyn: { ...b.dyn } }));

// ---- The old 10-band graphic EQ --------------------------------------------------------------

export const GRAPHIC_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

/** A 10-band graphic curve as parametric bands (zero bands left out): what the old Sound page saved. */
export function fromGraphic(levels: number[]): EqBand[] {
  return GRAPHIC_HZ.flatMap((hz, i) => {
    const gain = levels[i] ?? 0;
    if (!gain) return [];
    const type: BandType = i === 0 ? 'lowShelf' : i === GRAPHIC_HZ.length - 1 ? 'highShelf' : 'peak';
    return [band(type, hz, gain, type === 'peak' ? 1.2 : Math.SQRT1_2)];
  });
}

// ---- Response ---------------------------------------------------------------------------------

/** Total response in dB at [freqs] for the stereo picture (a left-only band counts too: it's what you'd see in Equalizer APO). */
export function totalResponse(bands: EqBand[], freqs: number[], fs = 48_000, character: Character = 'matched'): number[] {
  const out = freqs.map(() => 0);
  for (const b of bands) {
    if (!b.on) continue;
    const s = designBand(b, fs, character);
    freqs.forEach((f, i) => (out[i]! += responseDb(s, f, fs)));
  }
  return out;
}

const PROBE = Array.from({ length: 240 }, (_, i) => 20 * 1000 ** (i / 239));

/** The preamp that keeps the loudest point of the curve at 0 dB: what "Auto" sets. */
export function autoPreamp(bands: EqBand[], character: Character = 'matched'): number {
  const peak = Math.max(0, ...totalResponse(bands, PROBE, 48_000, character));
  return -Math.round(peak * 10) / 10;
}

// ---- Presets ---------------------------------------------------------------------------------

const G = (levels: number[]) => () => fromGraphic(levels);

/** Built-in curves: the phone's graphic presets, then a few tools. Functions, so each use gets fresh ids. */
export const EQ_PRESETS: Record<string, () => EqBand[]> = {
  Flat: () => [],
  Acoustic: G([2.5, 2.5, 2, 1, 0.5, 0.5, 1.5, 2, 2, 1.5]),
  'Bass Boost': G([6, 5.5, 4.5, 2.5, 0.5, 0, 0, 0, 0, 0]),
  'Bass Cut': G([-6, -5.5, -4.5, -2.5, -0.5, 0, 0, 0, 0, 0]),
  Vocal: G([-2.5, -2, -1, 0.5, 2, 3, 3, 2, 0.5, -0.5]),
  'Treble Boost': G([0, 0, 0, 0, 0, 0.5, 1.5, 3, 4.5, 5.5]),
  'Treble Cut': G([0, 0, 0, 0, 0, -0.5, -1.5, -3, -4.5, -5.5]),
  Loudness: G([5.5, 4.5, 2.5, 0, -1, -1, 0, 1.5, 3.5, 4.5]),
  'Spoken Word': G([-5, -4, -2, 0.5, 2.5, 3.5, 3.5, 2, 0, -2]),
  Pop: G([-1, 0.5, 2, 3, 2, 0, -0.5, 0, 1, 1.5]),
  Electronic: G([5, 4.5, 2, 0, -1, 0.5, 1, 2.5, 3.5, 4]),
  Rock: G([4.5, 3.5, 2, -0.5, -1.5, -1, 1, 2.5, 3.5, 3.5]),
  'Hip-Hop': G([6, 5, 3, 1, -0.5, -0.5, 0.5, 1, 2, 2.5]),
  Jazz: G([3, 2.5, 1.5, 1, -0.5, -0.5, 0.5, 1.5, 2, 2.5]),
  Classical: G([3, 2.5, 2, 1, 0, 0, 0.5, 1.5, 2.5, 3]),
  'Small Speakers': G([1, 3.5, 4.5, 3, 1, 0, -0.5, -1, -1.5, -2]),
  'Late Night': G([2.5, 2, 1, 0.5, 1, 1.5, 1, -0.5, -2, -3]),
  'Rumble Filter': () => [band('lowCut', 28, 0, Math.SQRT1_2, { slope: 24 })],
  'Mud Cleanup': () => [band('peak', 280, -3, 1.1), band('peak', 500, -1.5, 1.4)],
  Air: () => [band('highShelf', 11_000, 3, 0.6)],
  'Vocal Presence': () => [band('lowCut', 80, 0, Math.SQRT1_2), band('peak', 250, -2, 1), band('peak', 3200, 2.5, 1.2), band('highShelf', 10_000, 1.5, 0.7)],
  'Tame Sibilance': () => [band('peak', 7000, 0, 3, { dyn: { ...DEFAULT_DYN, on: true, threshold: -30, ratio: 4, range: 9 } })],
  'Tighten Bass': () => [band('peak', 90, 0, 1.4, { dyn: { ...DEFAULT_DYN, on: true, threshold: -18, ratio: 3, range: 6, attack: 10, release: 120 } })],
  'Wider Sides': () => [band('lowCut', 150, 0, Math.SQRT1_2, { channel: 'side' }), band('highShelf', 6000, 2.5, 0.7, { channel: 'side' })],
  Telephone: () => [band('lowCut', 300, 0, Math.SQRT1_2, { slope: 24 }), band('highCut', 3400, 0, Math.SQRT1_2, { slope: 24 }), band('peak', 1500, 4, 1)],
};

export function matchPreset(bands: EqBand[]): string | null {
  return Object.entries(EQ_PRESETS).find(([, make]) => sameBands(make(), bands))?.[0] ?? null;
}

// ---- Equalizer APO / AutoEQ text -------------------------------------------------------------

/** Q from an octave bandwidth. */
export const qFromOctaves = (bw: number) => Math.sqrt(2 ** bw) / (2 ** bw - 1);

/** Shelf Q from a slope in dB/oct (the Cookbook's S, where 12 dB/oct is S = 1). */
function qFromShelfSlope(slopeDb: number, gain: number): number {
  const S = Math.min(Math.max(slopeDb / 12, 0.05), 1);
  const A = 10 ** (gain / 40);
  const inv = Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
  return Number.isFinite(inv) && inv > 0 ? 1 / inv : Math.SQRT1_2;
}

export interface ImportResult {
  bands: EqBand[];
  preamp: number | null;
  skipped: number;
}

/**
 * Equalizer APO's config (and AutoEQ's ParametricEQ.txt, PipeWire's and
 * Wavelet's, which use it): Preamp, Filter lines (PK, LS/LSC, HS/HSC, LP/LPQ,
 * HP/HPQ, NO, BP, with Q or BW Oct) and Channel: L / R / all. Lines it can't
 * use are counted, not fatal.
 */
export function importApo(text: string): ImportResult {
  const bands: EqBand[] = [];
  let preamp: number | null = null;
  let channel: EqChannel = 'stereo';
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const pre = /^preamp\s*:\s*([+-]?[\d.]+)\s*db/i.exec(line);
    if (pre) {
      preamp = (preamp ?? 0) + Number(pre[1]);
      continue;
    }
    const ch = /^channel\s*:\s*(.+)$/i.exec(line);
    if (ch) {
      const v = ch[1]!.trim().toUpperCase();
      channel = v === 'L' || v === '1' ? 'left' : v === 'R' || v === '2' ? 'right' : 'stereo';
      continue;
    }
    const f = /^filter\s*\d*\s*:\s*(ON|OFF)\s+([A-Z]+)(?:\s+([\d.]+)\s*dB)?(.*)$/i.exec(line);
    if (!f) {
      skipped++;
      continue;
    }
    if (bands.length >= MAX_BANDS) {
      skipped++;
      continue;
    }
    const [, state, kind, slopeDb, rest] = f;
    const fc = /Fc\s+([\d.]+)\s*(k?)Hz/i.exec(rest!);
    const gain = Number(/Gain\s+([+-]?[\d.]+)\s*dB/i.exec(rest!)?.[1] ?? 0);
    const qv = /\bQ\s+([\d.]+)/i.exec(rest!)?.[1];
    const bw = /BW\s+Oct\s+([\d.]+)/i.exec(rest!)?.[1];
    if (!fc) {
      skipped++;
      continue;
    }
    const freq = Number(fc[1]) * (fc[2] ? 1000 : 1);
    const q = qv ? Number(qv) : bw ? qFromOctaves(Number(bw)) : null;
    const on = state!.toUpperCase() === 'ON';
    const k = kind!.toUpperCase();
    const make = (type: BandType, qq: number, extra: Partial<EqBand> = {}) => bands.push(band(type, freq, hasGain(type) ? gain : 0, qq, { on, channel, ...extra }));
    if (k === 'PK' || k === 'PEQ' || k === 'MODAL') make('peak', q ?? qFromOctaves(1));
    else if (k.startsWith('LS')) make('lowShelf', q ?? qFromShelfSlope(Number(slopeDb ?? 12), gain));
    else if (k.startsWith('HS')) make('highShelf', q ?? qFromShelfSlope(Number(slopeDb ?? 12), gain));
    else if (k === 'HP' || k === 'HPQ') make('lowCut', q ?? Math.SQRT1_2);
    else if (k === 'LP' || k === 'LPQ') make('highCut', q ?? Math.SQRT1_2);
    else if (k === 'NO') make('notch', q ?? 30);
    else if (k === 'BP') make('bandPass', q ?? qFromOctaves(1));
    else skipped++;
  }
  return { bands: sanitizeBands(bands), preamp: preamp === null ? null : Math.min(PREAMP_MAX, Math.max(PREAMP_MIN, preamp)), skipped };
}

const fixed = (v: number, d: number) => Number(v.toFixed(d)).toString();

/**
 * As Equalizer APO config. Cuts steeper than 12 dB/oct become cascaded HP/LP
 * sections; Mid/Side bands and dynamics have no APO equivalent and are written
 * as plain stereo bands with a comment.
 */
export function exportApo(bands: EqBand[], preamp: number): string {
  const out = [`Preamp: ${fixed(preamp, 1)} dB`];
  let channel: EqChannel = 'stereo';
  let n = 1;
  for (const b of bands) {
    const want = b.channel === 'left' || b.channel === 'right' ? b.channel : 'stereo';
    if (want !== channel) {
      out.push(`Channel: ${want === 'left' ? 'L' : want === 'right' ? 'R' : 'all'}`);
      channel = want;
    }
    if (b.channel === 'mid' || b.channel === 'side') out.push(`# ${CHANNEL_LABELS[b.channel]} only in Avyra`);
    if (b.dyn.on) out.push(`# Dynamic in Avyra: threshold ${b.dyn.threshold} dB, ratio ${b.dyn.ratio}:1`);
    const state = b.on ? 'ON' : 'OFF';
    const fc = `Fc ${fixed(b.freq, 1)} Hz`;
    if (b.type === 'lowCut' || b.type === 'highCut') {
      const order = Math.max(1, Math.round(b.slope / 6));
      const qs = butterworthQs(order);
      if (qs.length) qs[qs.length - 1] = qs[qs.length - 1]! * (b.q / Math.SQRT1_2);
      const kind = b.type === 'lowCut' ? 'HPQ' : 'LPQ';
      for (const q of qs) out.push(`Filter ${n++}: ${state} ${kind} ${fc} Q ${fixed(q, 3)}`);
      if (order % 2) out.push(`Filter ${n++}: ${state} ${b.type === 'lowCut' ? 'HP' : 'LP'} ${fc}`);
      continue;
    }
    const kind = { peak: 'PK', lowShelf: 'LSC', highShelf: 'HSC', notch: 'NO', bandPass: 'BP' }[b.type];
    const gain = hasGain(b.type) ? ` Gain ${fixed(b.gain, 1)} dB` : '';
    out.push(`Filter ${n++}: ${state} ${kind} ${fc}${gain} Q ${fixed(b.q, 3)}`);
  }
  return out.join('\n') + '\n';
}

/** Sanity for unit tests and the curve: responses at a few points, independent of the audio thread. */
export const responseAt = (bands: EqBand[], f: number, character: Character = 'matched') => totalResponse(bands, [f], 48_000, character)[0]!;
