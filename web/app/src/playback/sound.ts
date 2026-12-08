import { create } from 'zustand';

/*
 * Avyra Sound, the phone's Sound page on the desktop: a 10-band equaliser,
 * Sound Profiles and the Clarity, Bass, Ambience, Surround and Dynamic Boost
 * effects, with the phone's numbers (playback/SoundEffectsProcessor.kt,
 * SpatialAudioProcessor.kt, EqualizerPreset.kt, SoundProfile.kt). Here it is
 * native Web Audio nodes between the player's master gain and the speakers,
 * so it runs on the audio thread; switched off, the master goes straight out.
 */

import {
  autoPreamp,
  cloneBands,
  EQ_PRESETS,
  fromGraphic,
  matchPreset,
  PREAMP_MAX,
  PREAMP_MIN,
  sameBands,
  sanitizeBands,
  type Character,
  type EqBand,
} from './eq/model';
import type { EqConfig, EqMeter } from './eq/eq.worklet';
import eqWorkletUrl from './eq/eq.worklet.ts?worker&url';

export { EQ_PRESETS, matchPreset };

/** Effect sliders run 0..10, as on the phone (AppSettings.SOUND_MAX). */
export const EFFECT_MAX = 10;
const SURROUND_DEFAULT = 6;

export interface SoundTuning {
  /** The parametric equaliser's bands (playback/eq). */
  bands: EqBand[];
  clarity: number;
  bass: number;
  ambience: number;
  surround: number;
  boost: number;
}

/** Profiles are the phone's: its 10-band graphic curves, now as parametric bands. */
const profile = (levels: number[], clarity: number, bass: number, ambience: number, surround: number, boost: number) => () => ({
  bands: fromGraphic(levels),
  clarity,
  bass,
  ambience,
  surround,
  boost,
});

export const SOUND_PROFILES: Record<string, () => SoundTuning> = {
  Natural: profile([], 0, 0, 0, 0, 0),
  Signature: profile([2, 1.5, 0.5, 0, 0, 0, 0.5, 1, 1.5, 1.5], 3, 3, 1, 4, 2),
  'Bass Boost': profile([6, 5.5, 4.5, 2.5, 0.5, 0, 0, 0, 0, 0], 1, 6, 0, 3, 3),
  Vocal: profile([-2.5, -2, -1, 0.5, 2, 3, 3, 2, 0.5, -0.5], 4, 0, 1, 2, 2),
  Party: profile([5, 4.5, 2, 0, -1, 0.5, 1, 2.5, 3.5, 4], 3, 5, 0, 6, 4),
  Rock: profile([4.5, 3.5, 2, -0.5, -1.5, -1, 1, 2.5, 3.5, 3.5], 3, 2, 1, 4, 3),
  'Hip-Hop': profile([6, 5, 3, 1, -0.5, -0.5, 0.5, 1, 2, 2.5], 2, 6, 0, 3, 3),
  Pop: profile([-1, 0.5, 2, 3, 2, 0, -0.5, 0, 1, 1.5], 3, 2, 1, 4, 2),
  Acoustic: profile([2.5, 2.5, 2, 1, 0.5, 0.5, 1.5, 2, 2, 1.5], 3, 1, 3, 3, 1),
  Classical: profile([3, 2.5, 2, 1, 0, 0, 0.5, 1.5, 2.5, 3], 2, 0, 4, 5, 0),
  Podcast: profile([-5, -4, -2, 0.5, 2.5, 3.5, 3.5, 2, 0, -2], 4, 0, 0, 0, 5),
  'Late Night': profile([2.5, 2, 1, 0.5, 1, 1.5, 1, -0.5, -2, -3], 1, 2, 0, 2, 6),
  'Small Speakers': profile([1, 3.5, 4.5, 3, 1, 0, -0.5, -1, -1.5, -2], 2, 7, 0, 2, 5),
};

/** The profile [t] is exactly, or null once anything was moved off it. */
export function matchProfile(t: SoundTuning): string | null {
  for (const [name, make] of Object.entries(SOUND_PROFILES)) {
    const p = make();
    if (
      sameBands(p.bands, t.bands) &&
      p.clarity === t.clarity &&
      p.bass === t.bass &&
      p.ambience === t.ambience &&
      p.surround === t.surround &&
      p.boost === t.boost
    ) {
      return name;
    }
  }
  return null;
}

// ---- settings ----

/** What A/B keeps for the slot you're not hearing. */
export interface EqSnapshot {
  bands: EqBand[];
  preamp: number;
  autoGain: boolean;
}

export interface SoundState extends SoundTuning {
  enabled: boolean;
  /** dB in front of the bands; with [autoGain] it follows the curve's loudest point instead. */
  preamp: number;
  autoGain: boolean;
  character: Character;
  /** The EQ alone, bypassed (the effects stay): for before/after. */
  bypass: boolean;
  slot: 'A' | 'B';
  other: EqSnapshot | null;
}

const KEY = 'avyra:sound';
const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

function load(): SoundState {
  let raw: Partial<Omit<SoundState, 'bands'>> & { bands?: unknown } = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as typeof raw;
  } catch {
    /* a damaged entry starts over */
  }
  // Before the parametric EQ the bands were ten graphic levels (numbers).
  const legacy = Array.isArray(raw.bands) && raw.bands.every((v) => typeof v === 'number');
  const bands = legacy ? fromGraphic(raw.bands as number[]) : sanitizeBands(raw.bands);
  const other = raw.other && typeof raw.other === 'object' ? raw.other : null;
  return {
    enabled: raw.enabled === true,
    bands,
    preamp: clamp(raw.preamp, PREAMP_MIN, PREAMP_MAX, 0),
    autoGain: legacy || raw.autoGain !== false,
    character: raw.character === 'classic' ? 'classic' : 'matched',
    bypass: false,
    slot: raw.slot === 'B' ? 'B' : 'A',
    other: other
      ? { bands: sanitizeBands(other.bands), preamp: clamp(other.preamp, PREAMP_MIN, PREAMP_MAX, 0), autoGain: other.autoGain !== false }
      : null,
    clarity: clamp(raw.clarity, 0, EFFECT_MAX, 0),
    bass: clamp(raw.bass, 0, EFFECT_MAX, 0),
    ambience: clamp(raw.ambience, 0, EFFECT_MAX, 0),
    surround: clamp(raw.surround, 0, EFFECT_MAX, 0),
    boost: clamp(raw.boost, 0, EFFECT_MAX, 0),
  };
}

export const useSound = create<SoundState>()(() => load());
// Bypass is a momentary comparison, never kept.
useSound.subscribe((s) => localStorage.setItem(KEY, JSON.stringify({ ...s, bypass: false })));

export const setSound = (patch: Partial<SoundState>) => useSound.setState(patch);
export const setBands = (bands: EqBand[]) => useSound.setState({ bands });
export const updateBand = (id: number, patch: Partial<EqBand>) =>
  useSound.setState((s) => ({ bands: s.bands.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
export const applyProfile = (name: string) => {
  const p = SOUND_PROFILES[name]?.();
  if (p) useSound.setState({ ...p, bands: cloneBands(p.bands) });
};
export const applyEqPreset = (name: string) => {
  const make = EQ_PRESETS[name];
  if (make) useSound.setState({ bands: make() });
};
export const resetSound = () => applyProfile('Natural');

/** The preamp in effect: the set one, or Auto's. */
export const effectivePreamp = (s: Pick<SoundState, 'bands' | 'preamp' | 'autoGain' | 'character'>) =>
  s.autoGain ? autoPreamp(s.bands, s.character) : s.preamp;

/** A/B: swap to the other slot (the first switch copies this one over, so B starts where A is). */
export function switchSlot() {
  useSound.setState((s) => {
    const here: EqSnapshot = { bands: s.bands, preamp: s.preamp, autoGain: s.autoGain };
    const there = s.other ?? { ...here, bands: cloneBands(here.bands) };
    return { slot: s.slot === 'A' ? 'B' : 'A', other: here, bands: there.bands, preamp: there.preamp, autoGain: there.autoGain };
  });
}
/** Copies the slot you're hearing onto the other one. */
export const copySlot = () =>
  useSound.setState((s) => ({ other: { bands: cloneBands(s.bands), preamp: s.preamp, autoGain: s.autoGain } }));

// ---- user presets ----

const PRESETS_KEY = 'avyra:eq-presets';
export interface UserPreset {
  name: string;
  bands: EqBand[];
  preamp: number;
  autoGain: boolean;
}
function loadUserPresets(): UserPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]') as Partial<UserPreset>[];
    return raw
      .filter((p) => typeof p?.name === 'string')
      .map((p) => ({ name: p.name!.slice(0, 60), bands: sanitizeBands(p.bands), preamp: clamp(p.preamp, PREAMP_MIN, PREAMP_MAX, 0), autoGain: p.autoGain !== false }));
  } catch {
    return [];
  }
}
export const useUserPresets = create<{ presets: UserPreset[] }>()(() => ({ presets: loadUserPresets() }));
useUserPresets.subscribe((s) => localStorage.setItem(PRESETS_KEY, JSON.stringify(s.presets)));
export function saveUserPreset(name: string) {
  const { bands, preamp, autoGain } = useSound.getState();
  const preset = { name, bands: cloneBands(bands), preamp, autoGain };
  useUserPresets.setState((s) => ({ presets: [...s.presets.filter((p) => p.name !== name), preset].sort((a, b) => a.name.localeCompare(b.name)) }));
}
export const deleteUserPreset = (name: string) => useUserPresets.setState((s) => ({ presets: s.presets.filter((p) => p.name !== name) }));
export function applyUserPreset(name: string) {
  const p = useUserPresets.getState().presets.find((x) => x.name === name);
  if (p) useSound.setState({ bands: cloneBands(p.bands), preamp: p.preamp, autoGain: p.autoGain });
}

// ---- solo and meters (live, not settings) ----

let eqPort: MessagePort | null = null;
let solo: number | null = null;
let meter: EqMeter | null = null;
const meterListeners = new Set<(m: EqMeter) => void>();

/** Hear only the region band [id] works on; null to stop. */
export function setEqSolo(id: number | null) {
  solo = id;
  postEq(useSound.getState());
}
export const eqSolo = () => solo;
export const eqMeter = () => meter;
export function onEqMeter(listener: (m: EqMeter) => void): () => void {
  meterListeners.add(listener);
  return () => meterListeners.delete(listener);
}

function postEq(s: SoundState) {
  if (!eqPort) return;
  const config: EqConfig = { bands: s.bands, preamp: effectivePreamp(s), bypass: s.bypass, solo, character: s.character };
  eqPort.postMessage(config);
}

// ---- the graph ----

let analyser: AnalyserNode | null = null;
let analyserPost: AnalyserNode | null = null;
/** The music's spectrum before Sound, once the player routes through Web Audio (after the first play). */
export const soundAnalyser = () => analyser;
/** After the equaliser. */
export const soundAnalyserPost = () => analyserPost;

function softClipCurve(f: (x: number) => number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = f((i / 512) - 1);
  return curve;
}

/** A small room: decaying stereo noise, about 0.6 s to silence (Freeverb's comb feedback 0.74). */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.round(ctx.sampleRate * 0.8);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      // damping: the tail darkens as it decays
      const damp = 0.35 + 0.5 * Math.min(1, t / 0.6);
      lp += (Math.random() * 2 - 1 - lp) * (1 - damp);
      data[i] = lp * Math.pow(10, (-60 * t) / 0.6 / 20);
    }
  }
  return buffer;
}

/**
 * Puts the Sound chain between [input] (the player's master gain) and the
 * speakers, following the settings from then on. Built once per page, with
 * the player's AudioContext.
 */
export function attachSound(ctx: AudioContext, input: AudioNode): void {
  const g = (gain = 1) => new GainNode(ctx, { gain });
  const out = ctx.destination;

  // Surround: stereo widening plus a delayed, dulled cross-feed (SpatialAudioProcessor).
  // The entry node is fixed at two channels, so a mono stream widens like stereo.
  const entry = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
  const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
  const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
  const [ll, rr, lr, rl, xl, xr] = [g(), g(), g(), g(), g(0), g(0)];
  entry.connect(split);
  split.connect(ll, 0).connect(merge, 0, 0);
  split.connect(rl, 1).connect(merge, 0, 0);
  split.connect(rr, 1).connect(merge, 0, 1);
  split.connect(lr, 0).connect(merge, 0, 1);
  // cross-feed: the far ear hears the other channel 15 ms later and darker
  for (const [from, gain, to] of [[1, xl, 0], [0, xr, 1]] as const) {
    split
      .connect(new DelayNode(ctx, { delayTime: 0.015 }), from)
      .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2500 }))
      .connect(gain)
      .connect(merge, 0, to);
  }

  // Equaliser: the parametric EQ worklet (playback/eq). Until its module loads, the signal passes straight through.
  const eqIn = g();
  const makeup = g();
  eqIn.connect(makeup);
  merge.connect(eqIn);
  void ctx.audioWorklet
    ?.addModule(eqWorkletUrl)
    .then(() => {
      const node = new AudioWorkletNode(ctx, 'avyra-eq', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      node.port.onmessage = (e: MessageEvent<EqMeter>) => {
        meter = e.data;
        meterListeners.forEach((l) => l(e.data));
      };
      eqPort = node.port;
      postEq(useSound.getState());
      eqIn.disconnect();
      eqIn.connect(node).connect(makeup);
    })
    .catch((error: unknown) => console.warn('[sound] equaliser unavailable', error));

  // Clarity: the highs, saturated and mixed back in.
  const clarityMix = g(0);
  const clarityShaper = new WaveShaperNode(ctx, { oversample: '2x' });
  makeup.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 3000, Q: 0.707 })).connect(clarityShaper).connect(clarityMix);

  // Bass: a shelf and a subsonic filter in line, plus harmonics of the lows ("virtual bass").
  const bassShelf = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 90, Q: 0.707, gain: 0 });
  const subsonic = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10, Q: 0.707 });
  const harmonicMix = g(0);
  const drive = 6;
  makeup
    .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 120, Q: 0.707 }))
    .connect(new WaveShaperNode(ctx, { curve: softClipCurve((x) => Math.tanh(x * drive) / drive - x), oversample: '2x' }))
    .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 140, Q: 0.707 }))
    .connect(harmonicMix);

  const shaped = g();
  makeup.connect(bassShelf).connect(subsonic).connect(shaped);
  clarityMix.connect(shaped);
  harmonicMix.connect(shaped);

  // Ambience: a small room underneath.
  const ambienceWet = g(0);
  const room = new ConvolverNode(ctx, { buffer: roomImpulse(ctx) });
  shaped.connect(room).connect(ambienceWet);

  // Dynamic Boost: a gentle compressor with make-up, then a peak limiter.
  const boost = new DynamicsCompressorNode(ctx, { knee: 8, attack: 0.008, release: 0.18, ratio: 1, threshold: 0 });
  const boostMakeup = g();
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -1, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
  shaped.connect(boost);
  ambienceWet.connect(boost);
  boost.connect(boostMakeup).connect(limiter).connect(out);

  analyser = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0.8 });
  input.connect(analyser);
  analyserPost = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0.8 });
  makeup.connect(analyserPost);

  let routedOn: boolean | null = null;
  let lastClarity = -1;
  const apply = (s: SoundState) => {
    const now = ctx.currentTime;
    const ramp = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.03);
    if (routedOn !== s.enabled) {
      routedOn = s.enabled;
      input.disconnect();
      input.connect(analyser!);
      input.connect(s.enabled ? entry : out);
    }
    if (!s.enabled) return;

    const level = s.surround;
    const width = 1 + 0.25 * level;
    const outGain = 1 - 0.12 * (width - 1);
    ramp(ll.gain, ((1 + width) / 2) * outGain);
    ramp(rr.gain, ((1 + width) / 2) * outGain);
    ramp(lr.gain, ((1 - width) / 2) * outGain);
    ramp(rl.gain, ((1 - width) / 2) * outGain);
    const crossfeed = 0.2 * Math.min(level / SURROUND_DEFAULT, 1.5) * outGain;
    ramp(xl.gain, crossfeed);
    ramp(xr.gain, crossfeed);

    postEq(s);

    const clarity = s.clarity / EFFECT_MAX;
    if (clarity !== lastClarity) {
      lastClarity = clarity;
      const d = 1 + 9 * clarity;
      clarityShaper.curve = softClipCurve((x) => Math.tanh(x * d));
    }
    ramp(clarityMix.gain, 0.32 * clarity);

    const bass = s.bass / EFFECT_MAX;
    ramp(bassShelf.gain, 9 * bass);
    ramp(subsonic.frequency, bass > 0 ? 22 : 10);
    ramp(harmonicMix.gain, 1.6 * bass);

    ramp(ambienceWet.gain, 0.35 * (s.ambience / EFFECT_MAX));

    const b = s.boost / EFFECT_MAX;
    const threshold = -6 - 18 * b;
    const ratio = 1 + 2 * b;
    ramp(boost.threshold, b > 0 ? threshold : 0);
    ramp(boost.ratio, ratio);
    ramp(boostMakeup.gain, b > 0 ? 10 ** ((-threshold * (1 - 1 / ratio) * 0.6) / 20) : 1);
  };
  apply(useSound.getState());
  useSound.subscribe(apply);
}
