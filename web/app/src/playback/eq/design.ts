/**
 * Filter design for Avyra's parametric equaliser. Shared by the audio thread
 * (eq.worklet.ts) and the curve drawn on the Sound page, so the line you see
 * is the filter you hear.
 *
 *  - "matched" (default): Martin Vicanek, "Matched Second Order Digital Filters"
 *    (2016, vicanek.de/articles/BiquadFits.pdf). Poles by impulse invariance,
 *    zeros fitted to the analog prototype, so bells, cuts and band-passes keep
 *    their analog shape right up to Nyquist instead of the bilinear transform's
 *    squeeze ("cramping") at the top of the range.
 *  - "classic": Robert Bristow-Johnson's Audio EQ Cookbook (W3C note), the
 *    bilinear-transform biquads every DAW and Equalizer APO use.
 *
 * Shelves and notches use the Cookbook in both modes. A section is
 * H(z) = (b0 + b1 z⁻¹ + b2 z⁻²) / (1 + a1 z⁻¹ + a2 z⁻²).
 */

export type BandType = 'peak' | 'lowShelf' | 'highShelf' | 'lowCut' | 'highCut' | 'notch' | 'bandPass';
export type Character = 'matched' | 'classic';

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export interface BandShape {
  type: BandType;
  freq: number;
  /** dB; peaks and shelves only. */
  gain: number;
  q: number;
  /** dB per octave, cuts only: 6, 12, 18, 24, 36, 48. */
  slope: number;
}

export const SLOPES = [6, 12, 18, 24, 36, 48] as const;
const IDENTITY: Biquad = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
const ok = (s: Biquad) => [s.b0, s.b1, s.b2, s.a1, s.a2].every(Number.isFinite);

// ---- Cookbook (bilinear) ------------------------------------------------------------------------

function cookbook(type: BandType | 'lowpass' | 'highpass', f: number, fs: number, q: number, gain: number): Biquad {
  const w0 = (2 * Math.PI * f) / fs;
  const cs = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const A = 10 ** (gain / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (type) {
    case 'peak':
      [b0, b1, b2, a0, a1, a2] = [1 + alpha * A, -2 * cs, 1 - alpha * A, 1 + alpha / A, -2 * cs, 1 - alpha / A];
      break;
    case 'lowShelf': {
      const r = 2 * Math.sqrt(A) * alpha;
      [b0, b1, b2] = [A * (A + 1 - (A - 1) * cs + r), 2 * A * (A - 1 - (A + 1) * cs), A * (A + 1 - (A - 1) * cs - r)];
      [a0, a1, a2] = [A + 1 + (A - 1) * cs + r, -2 * (A - 1 + (A + 1) * cs), A + 1 + (A - 1) * cs - r];
      break;
    }
    case 'highShelf': {
      const r = 2 * Math.sqrt(A) * alpha;
      [b0, b1, b2] = [A * (A + 1 + (A - 1) * cs + r), -2 * A * (A - 1 + (A + 1) * cs), A * (A + 1 + (A - 1) * cs - r)];
      [a0, a1, a2] = [A + 1 - (A - 1) * cs + r, 2 * (A - 1 - (A + 1) * cs), A + 1 - (A - 1) * cs - r];
      break;
    }
    case 'notch':
      [b0, b1, b2, a0, a1, a2] = [1, -2 * cs, 1, 1 + alpha, -2 * cs, 1 - alpha];
      break;
    case 'bandPass':
      [b0, b1, b2, a0, a1, a2] = [alpha, 0, -alpha, 1 + alpha, -2 * cs, 1 - alpha];
      break;
    case 'lowpass':
    case 'highCut':
      [b0, b1, b2, a0, a1, a2] = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2, 1 + alpha, -2 * cs, 1 - alpha];
      break;
    default: // highpass, lowCut
      [b0, b1, b2, a0, a1, a2] = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2, 1 + alpha, -2 * cs, 1 - alpha];
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** One-pole low/high pass (bilinear), for the odd 6 dB step of a cut. */
function firstOrder(highpass: boolean, f: number, fs: number): Biquad {
  const k = Math.tan((Math.PI * f) / fs);
  const a1 = (k - 1) / (k + 1);
  return highpass ? { b0: 1 / (1 + k), b1: -1 / (1 + k), b2: 0, a1, a2: 0 } : { b0: k / (1 + k), b1: k / (1 + k), b2: 0, a1, a2: 0 };
}

// ---- Vicanek matched ----------------------------------------------------------------------------

/** Impulse-invariant poles for an analog denominator s² + 2ζω₀s + ω₀² (eq. 12). */
function poles(w0: number, zeta: number): [number, number] {
  const e = Math.exp(-zeta * w0);
  const a1 = zeta <= 1 ? -2 * e * Math.cos(Math.sqrt(1 - zeta * zeta) * w0) : -2 * e * Math.cosh(Math.sqrt(zeta * zeta - 1) * w0);
  return [a1, e * e];
}

/** eqs. 26–27 at ω₀. */
function terms(w0: number, a1: number, a2: number) {
  const s = Math.sin(w0 / 2) ** 2;
  const p0 = 1 - s;
  const p1 = s;
  const p2 = 4 * p0 * p1;
  const A0 = (1 + a1 + a2) ** 2;
  const A1 = (1 - a1 + a2) ** 2;
  const A2 = -4 * a2;
  return { p0, p1, p2, A0, A1, A2, den: A0 * p0 + A1 * p1 + A2 * p2 };
}

function matchedPeak(f: number, fs: number, q: number, gain: number): Biquad {
  const w0 = (2 * Math.PI * f) / fs;
  const G = 10 ** (gain / 20);
  const [a1, a2] = poles(w0, 1 / (2 * Math.sqrt(G) * q));
  const { p0, p1, A0, A1, A2, den } = terms(w0, a1, a2);
  const R1 = den * G * G;
  const R2 = (-A0 + A1 + 4 * (p0 - p1) * A2) * G * G;
  const B0 = A0;
  const B2 = (R1 - R2 * p1 - B0) / (4 * p1 * p1);
  const B1 = R2 + B0 + 4 * (p1 - p0) * B2;
  // eq. 29: the minimum-phase numerator.
  const W = 0.5 * (Math.sqrt(B0) + Math.sqrt(B1));
  const b0 = 0.5 * (W + Math.sqrt(W * W + B2));
  return { b0, b1: 0.5 * (Math.sqrt(B0) - Math.sqrt(B1)), b2: -B2 / (4 * b0), a1, a2 };
}

function matchedLowpass(f: number, fs: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f) / fs;
  const [a1, a2] = poles(w0, 1 / (2 * q));
  const { p0, p1, A0, den } = terms(w0, a1, a2);
  const B1 = (den * q * q - A0 * p0) / p1;
  const b0 = 0.5 * (Math.sqrt(A0) + Math.sqrt(B1));
  return { b0, b1: Math.sqrt(A0) - b0, b2: 0, a1, a2 };
}

function matchedHighpass(f: number, fs: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f) / fs;
  const [a1, a2] = poles(w0, 1 / (2 * q));
  const { p1, den } = terms(w0, a1, a2);
  const b0 = (q * Math.sqrt(den)) / (4 * p1);
  return { b0, b1: -2 * b0, b2: b0, a1, a2 };
}

function matchedBandpass(f: number, fs: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f) / fs;
  const [a1, a2] = poles(w0, 1 / (2 * q));
  const { p0, p1, A0, A1, A2, den } = terms(w0, a1, a2);
  const R2 = -A0 + A1 + 4 * (p0 - p1) * A2;
  const B2 = (den - R2 * p1) / (4 * p1 * p1);
  const B1 = R2 + 4 * (p1 - p0) * B2;
  const b1 = -0.5 * Math.sqrt(B1);
  const b0 = 0.5 * (Math.sqrt(B2 + b1 * b1) - b1);
  return { b0, b1, b2: -b0 - b1, a1, a2 };
}

// ---- Bands --------------------------------------------------------------------------------------

/** Butterworth section Qs for an [order]-pole filter (pairs only; an odd order adds a one-pole). */
export function butterworthQs(order: number): number[] {
  const qs: number[] = [];
  for (let k = 1; k <= Math.floor(order / 2); k++) qs.push(1 / (2 * Math.cos(((2 * k - 1) * Math.PI) / (2 * order))));
  return qs;
}

/**
 * The sections for one band at [fs]. Frequencies are held under Nyquist; a
 * matched design that comes out unusable (it can, very near Nyquist with a
 * narrow bell) falls back to the Cookbook's.
 */
export function designBand(band: BandShape, fs: number, character: Character = 'matched'): Biquad[] {
  const f = Math.min(Math.max(band.freq, 5), fs * 0.4999);
  const q = Math.min(Math.max(band.q, 0.025), 100);
  const matched = character === 'matched';
  const pick = (m: () => Biquad, c: () => Biquad) => {
    if (!matched) return c();
    const s = m();
    return ok(s) ? s : c();
  };
  switch (band.type) {
    case 'peak':
      if (Math.abs(band.gain) < 1e-4) return [];
      return [pick(() => matchedPeak(f, fs, q, band.gain), () => cookbook('peak', f, fs, q, band.gain))];
    case 'lowShelf':
    case 'highShelf':
      return Math.abs(band.gain) < 1e-4 ? [] : [cookbook(band.type, f, fs, q, band.gain)];
    case 'notch':
      return [cookbook('notch', f, fs, q, 0)];
    case 'bandPass':
      return [pick(() => matchedBandpass(f, fs, q), () => cookbook('bandPass', f, fs, q, 0))];
    case 'lowCut':
    case 'highCut': {
      const high = band.type === 'lowCut';
      const order = Math.max(1, Math.round(band.slope / 6));
      const qs = butterworthQs(order);
      // Q shapes the resonance at the corner: it scales the sharpest section (0.707 = plain Butterworth).
      if (qs.length) qs[qs.length - 1] = qs[qs.length - 1]! * (q / Math.SQRT1_2);
      const sections = qs.map((sq) =>
        high
          ? pick(() => matchedHighpass(f, fs, sq), () => cookbook('highpass', f, fs, sq, 0))
          : pick(() => matchedLowpass(f, fs, sq), () => cookbook('lowpass', f, fs, sq, 0)),
      );
      if (order % 2) sections.push(firstOrder(high, f, fs));
      return sections;
    }
  }
}

/** |H| in dB of [sections] at [f] Hz (Vicanek eq. 24). */
export function responseDb(sections: Biquad[], f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  let db = 0;
  for (const { b0, b1, b2, a1, a2 } of sections) {
    const num = b1 * b1 + (b0 - b2) ** 2 + 2 * b1 * (b0 + b2) * c + 4 * b0 * b2 * c * c;
    const den = a1 * a1 + (1 - a2) ** 2 + 2 * a1 * (1 + a2) * c + 4 * a2 * c * c;
    db += 10 * Math.log10(Math.max(num, 1e-30) / Math.max(den, 1e-30));
  }
  return db;
}

export { IDENTITY };
