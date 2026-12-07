import { create } from 'zustand';

/*
 * Avyra Sound, the phone's Sound page on the desktop: a 10-band equaliser,
 * Sound Profiles and the Clarity, Bass, Ambience, Surround and Dynamic Boost
 * effects, with the phone's numbers (playback/SoundEffectsProcessor.kt,
 * SpatialAudioProcessor.kt, EqualizerPreset.kt, SoundProfile.kt). Here it is
 * native Web Audio nodes between the player's master gain and the speakers,
 * so it runs on the audio thread; switched off, the master goes straight out.
 */

export const BANDS_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const BAND_MAX_DB = 12;
/** Effect sliders run 0..10, as on the phone (AppSettings.SOUND_MAX). */
export const EFFECT_MAX = 10;
const SURROUND_DEFAULT = 6;

type Bands = number[];

export const EQ_PRESETS: Record<string, Bands> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Acoustic: [2.5, 2.5, 2, 1, 0.5, 0.5, 1.5, 2, 2, 1.5],
  'Bass Boost': [6, 5.5, 4.5, 2.5, 0.5, 0, 0, 0, 0, 0],
  'Bass Cut': [-6, -5.5, -4.5, -2.5, -0.5, 0, 0, 0, 0, 0],
  Vocal: [-2.5, -2, -1, 0.5, 2, 3, 3, 2, 0.5, -0.5],
  'Treble Boost': [0, 0, 0, 0, 0, 0.5, 1.5, 3, 4.5, 5.5],
  'Treble Cut': [0, 0, 0, 0, 0, -0.5, -1.5, -3, -4.5, -5.5],
  Loudness: [5.5, 4.5, 2.5, 0, -1, -1, 0, 1.5, 3.5, 4.5],
  'Spoken Word': [-5, -4, -2, 0.5, 2.5, 3.5, 3.5, 2, 0, -2],
  Pop: [-1, 0.5, 2, 3, 2, 0, -0.5, 0, 1, 1.5],
  Electronic: [5, 4.5, 2, 0, -1, 0.5, 1, 2.5, 3.5, 4],
  Rock: [4.5, 3.5, 2, -0.5, -1.5, -1, 1, 2.5, 3.5, 3.5],
  'Hip-Hop': [6, 5, 3, 1, -0.5, -0.5, 0.5, 1, 2, 2.5],
  Jazz: [3, 2.5, 1.5, 1, -0.5, -0.5, 0.5, 1.5, 2, 2.5],
  Classical: [3, 2.5, 2, 1, 0, 0, 0.5, 1.5, 2.5, 3],
  'Small Speakers': [1, 3.5, 4.5, 3, 1, 0, -0.5, -1, -1.5, -2],
  'Late Night': [2.5, 2, 1, 0.5, 1, 1.5, 1, -0.5, -2, -3],
};

export interface SoundTuning {
  bands: Bands;
  clarity: number;
  bass: number;
  ambience: number;
  surround: number;
  boost: number;
}

const profile = (bands: Bands, clarity: number, bass: number, ambience: number, surround: number, boost: number): SoundTuning => ({
  bands,
  clarity,
  bass,
  ambience,
  surround,
  boost,
});

export const SOUND_PROFILES: Record<string, SoundTuning> = {
  Natural: profile(EQ_PRESETS.Flat!, 0, 0, 0, 0, 0),
  Signature: profile([2, 1.5, 0.5, 0, 0, 0, 0.5, 1, 1.5, 1.5], 3, 3, 1, 4, 2),
  'Bass Boost': profile(EQ_PRESETS['Bass Boost']!, 1, 6, 0, 3, 3),
  Vocal: profile(EQ_PRESETS.Vocal!, 4, 0, 1, 2, 2),
  Party: profile(EQ_PRESETS.Electronic!, 3, 5, 0, 6, 4),
  Rock: profile(EQ_PRESETS.Rock!, 3, 2, 1, 4, 3),
  'Hip-Hop': profile(EQ_PRESETS['Hip-Hop']!, 2, 6, 0, 3, 3),
  Pop: profile(EQ_PRESETS.Pop!, 3, 2, 1, 4, 2),
  Acoustic: profile(EQ_PRESETS.Acoustic!, 3, 1, 3, 3, 1),
  Classical: profile(EQ_PRESETS.Classical!, 2, 0, 4, 5, 0),
  Podcast: profile(EQ_PRESETS['Spoken Word']!, 4, 0, 0, 0, 5),
  'Late Night': profile(EQ_PRESETS['Late Night']!, 1, 2, 0, 2, 6),
  'Small Speakers': profile(EQ_PRESETS['Small Speakers']!, 2, 7, 0, 2, 5),
};

const sameBands = (a: Bands, b: Bands) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 0.05);

/** The profile [t] is exactly, or null once anything was moved off it. */
export function matchProfile(t: SoundTuning): string | null {
  for (const [name, p] of Object.entries(SOUND_PROFILES)) {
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

/** The preset [bands] is exactly, or null. */
export function matchPreset(bands: Bands): string | null {
  return Object.entries(EQ_PRESETS).find(([, p]) => sameBands(p, bands))?.[0] ?? null;
}

/** Make-up gain for a curve: half of the biggest boost is taken back, so boosting never clips. */
export function eqMakeupDb(bands: Bands): number {
  return -0.5 * Math.max(0, ...bands);
}

// ---- settings ----

export interface SoundState extends SoundTuning {
  enabled: boolean;
}

const KEY = 'avyra:sound';
const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

function load(): SoundState {
  let raw: Partial<SoundState> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundState>;
  } catch {
    /* a damaged entry starts over */
  }
  const bands = BANDS_HZ.map((_, i) => clamp(raw.bands?.[i], -BAND_MAX_DB, BAND_MAX_DB, 0));
  return {
    enabled: raw.enabled === true,
    bands,
    clarity: clamp(raw.clarity, 0, EFFECT_MAX, 0),
    bass: clamp(raw.bass, 0, EFFECT_MAX, 0),
    ambience: clamp(raw.ambience, 0, EFFECT_MAX, 0),
    surround: clamp(raw.surround, 0, EFFECT_MAX, 0),
    boost: clamp(raw.boost, 0, EFFECT_MAX, 0),
  };
}

export const useSound = create<SoundState>()(() => load());
useSound.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)));

export const setSound = (patch: Partial<SoundState>) => useSound.setState(patch);
export const setBand = (i: number, db: number) =>
  useSound.setState((s) => ({ bands: s.bands.map((v, n) => (n === i ? Math.round(clamp(db, -BAND_MAX_DB, BAND_MAX_DB, 0) * 2) / 2 : v)) }));
export const applyProfile = (name: string) => {
  const p = SOUND_PROFILES[name];
  if (p) useSound.setState({ ...p, bands: [...p.bands] });
};
export const resetSound = () => applyProfile('Natural');

// ---- the graph ----

let analyser: AnalyserNode | null = null;
/** The output's spectrum, once the player routes through Web Audio (after the first play). */
export const soundAnalyser = () => analyser;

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

  // Equaliser: shelves at the ends, bells between, then the make-up gain.
  const eq = BANDS_HZ.map(
    (frequency, i) =>
      new BiquadFilterNode(ctx, {
        type: i === 0 ? 'lowshelf' : i === BANDS_HZ.length - 1 ? 'highshelf' : 'peaking',
        frequency,
        Q: 1.2,
      }),
  );
  const makeup = g();
  eq.reduce<AudioNode>((prev, node) => prev.connect(node), merge).connect(makeup);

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

    eq.forEach((node, i) => ramp(node.gain, s.bands[i] ?? 0));
    ramp(makeup.gain, 10 ** (eqMakeupDb(s.bands) / 20));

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
