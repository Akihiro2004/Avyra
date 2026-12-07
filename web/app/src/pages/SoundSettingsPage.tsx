import { useEffect, useRef, type ReactNode } from 'react';
import { AudioLines, AudioWaveform, Drum, Headphones, RotateCcw, Sparkles, Waves, Zap } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Select } from '@/components/Select';
import {
  applyProfile,
  BAND_MAX_DB,
  BANDS_HZ,
  EFFECT_MAX,
  EQ_PRESETS,
  matchPreset,
  matchProfile,
  resetSound,
  setBand,
  setSound,
  SOUND_PROFILES,
  soundAnalyser,
  useSound,
  type SoundState,
} from '@/playback/sound';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

const W = 600;
const H = 220;
const PAD = 18;
const F_MIN = 20;
const F_MAX = 20000;
const xOf = (hz: number) => (Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN)) * W;
const yOf = (db: number) => PAD + ((BAND_MAX_DB - db) / (2 * BAND_MAX_DB)) * (H - 2 * PAD);
const dbOf = (y: number) => BAND_MAX_DB - ((y - PAD) / (H - 2 * PAD)) * 2 * BAND_MAX_DB;
const label = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

/** A smooth line through the band points (Catmull-Rom as cubic Béziers), flat to the edges. */
function curvePath(bands: number[]): string {
  const pts = [[0, yOf(bands[0]!)], ...BANDS_HZ.map((hz, i) => [xOf(hz), yOf(bands[i]!)]), [W, yOf(bands[bands.length - 1]!)]];
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1] ?? pts[i]!, pts[i]!, pts[i + 1]!, pts[i + 2] ?? pts[i + 1]!];
    d += ` C${p1[0]! + (p2[0]! - p0[0]!) / 6},${p1[1]! + (p2[1]! - p0[1]!) / 6} ${p2[0]! - (p3[0]! - p1[0]!) / 6},${p2[1]! - (p3[1]! - p1[1]!) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** The output's live spectrum, drawn behind the curve while the page is open. */
function Spectrum() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    let data: Float32Array<ArrayBuffer> | null = null;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const analyser = soundAnalyser();
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth * dpr;
      const h = canvas.clientHeight * dpr;
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      g.clearRect(0, 0, w, h);
      if (!analyser || document.hidden) return;
      if (data?.length !== analyser.frequencyBinCount) data = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(data);
      const binHz = analyser.context.sampleRate / analyser.fftSize;
      // A canvas can't read CSS variables: the key colour is looked up each frame (it follows the theme).
      const rgb = getComputedStyle(canvas).getPropertyValue('--keyColor-rgb').trim() || '208, 64, 95';
      const gradient = g.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, `rgba(${rgb}, 0.75)`);
      gradient.addColorStop(1, `rgba(${rgb}, 0.08)`);
      g.fillStyle = gradient;
      g.beginPath();
      g.moveTo(0, h);
      for (let px = 0; px <= w; px += 2 * dpr) {
        const hz = F_MIN * (F_MAX / F_MIN) ** (px / w);
        const db = data[Math.min(data.length - 1, Math.round(hz / binHz))]!;
        // -90..-10 dBFS fills the box
        g.lineTo(px, h - Math.min(1, Math.max(0, (db + 90) / 80)) * h);
      }
      g.lineTo(w, h);
      g.fill();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} className="absolute inset-0 size-full" aria-hidden="true" />;
}

function Equalizer({ bands, disabled }: { bands: number[]; disabled: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = (i: number) => (e: React.PointerEvent) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const box = svg.current!.getBoundingClientRect();
      setBand(i, dbOf(((ev.clientY - box.top) / box.height) * H));
    };
    const target = e.currentTarget as Element;
    target.addEventListener('pointermove', move as EventListener);
    target.addEventListener('pointerup', () => target.removeEventListener('pointermove', move as EventListener), { once: true });
  };
  return (
    <div className={`relative mx-4 my-3 h-[220px] ${disabled ? 'opacity-50' : ''}`}>
      <Spectrum />
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        {[BAND_MAX_DB, 6, 0, -6, -BAND_MAX_DB].map((db) => (
          <line key={db} x1={0} x2={W} y1={yOf(db)} y2={yOf(db)} className="stroke-white/10" strokeDasharray={db ? '3 5' : undefined} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={curvePath(bands)} fill="none" className="stroke-key" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {BANDS_HZ.map((hz, i) => (
        <div
          key={hz}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={`${label(hz)} Hz`}
          aria-valuemin={-BAND_MAX_DB}
          aria-valuemax={BAND_MAX_DB}
          aria-valuenow={bands[i]}
          aria-valuetext={`${bands[i]! > 0 ? '+' : ''}${bands[i]} dB`}
          title={`${label(hz)} Hz: ${bands[i]! > 0 ? '+' : ''}${bands[i]} dB`}
          className="absolute size-4 -translate-1/2 cursor-ns-resize touch-none rounded-full bg-white shadow-[0_0_0_3px_var(--color-key)]"
          style={{ left: `${(xOf(hz) / W) * 100}%`, top: `${(yOf(bands[i]!) / H) * 100}%` }}
          onPointerDown={drag(i)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowUp' ? 0.5 : e.key === 'ArrowDown' ? -0.5 : 0;
            if (!step || disabled) return;
            e.preventDefault();
            setBand(i, bands[i]! + step);
          }}
        />
      ))}
      <div className="pointer-events-none absolute inset-x-0 -bottom-5 type-caption-1 text-tertiary">
        {BANDS_HZ.map((hz) => (
          <span key={hz} className="absolute -translate-x-1/2" style={{ left: `${(xOf(hz) / W) * 100}%` }}>
            {label(hz)}
          </span>
        ))}
      </div>
    </div>
  );
}

const EFFECTS: { key: keyof Pick<SoundState, 'clarity' | 'bass' | 'ambience' | 'surround' | 'boost'>; title: string; icon: ReactNode }[] = [
  { key: 'clarity', title: 'Clarity', icon: <Sparkles size={18} /> },
  { key: 'bass', title: 'Bass', icon: <Drum size={18} /> },
  { key: 'ambience', title: 'Ambience', icon: <Waves size={18} /> },
  { key: 'surround', title: 'Surround', icon: <Headphones size={18} /> },
  { key: 'boost', title: 'Dynamic Boost', icon: <Zap size={18} /> },
];

/** Avyra Sound: equaliser, Sound Profiles and effects, as on the phone's Sound page. */
export default function SoundSettingsPage() {
  const sound = useSound();
  const profile = matchProfile(sound);
  const preset = matchPreset(sound.bands);
  const off = !sound.enabled;

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Sound" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label="Avyra Sound"
            detail="Equaliser and effects on everything you play."
            icon={<AudioLines size={18} />}
            checked={sound.enabled}
            onChange={(enabled) => setSound({ enabled })}
          />
        </section>

        <h2 className={settingsUi.sectionHeader}>Sound Profile</h2>
        <div className={`mx-1 flex flex-wrap gap-2 ${off ? 'pointer-events-none opacity-50' : ''}`}>
          {Object.keys(SOUND_PROFILES).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={profile === name}
              className={`rounded-pill px-3.5 py-1.5 type-callout-emphasized transition-colors ${
                profile === name ? 'bg-key text-white' : 'bg-quinary text-primary hover:bg-quaternary'
              }`}
              onClick={() => applyProfile(name)}
            >
              {name}
            </button>
          ))}
          {!profile && <span className="rounded-pill bg-key/20 px-3.5 py-1.5 type-callout text-key">Custom</span>}
        </div>

        <h2 className={settingsUi.sectionHeader}>Equaliser</h2>
        <section className={`${settingsUi.group} pb-6`}>
          <label className={settingsUi.controlRow}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <AudioWaveform size={18} />
            </span>
            <span className={settingsUi.rowLabel}>Preset</span>
            <Select<string>
              label="Preset"
              value={preset ?? 'Custom'}
              options={[...(preset ? [] : [{ value: 'Custom', label: 'Custom' }]), ...Object.keys(EQ_PRESETS).map((p) => ({ value: p, label: p }))]}
              onChange={(p) => EQ_PRESETS[p] && setSound({ bands: [...EQ_PRESETS[p]!] })}
            />
          </label>
          <Equalizer bands={sound.bands} disabled={off} />
        </section>

        <h2 className={settingsUi.sectionHeader}>Effects</h2>
        <section className={`${settingsUi.group} ${off ? 'opacity-50' : ''}`}>
          {EFFECTS.map(({ key, title, icon }) => (
            <label key={key} className={settingsUi.controlRow}>
              <span className={settingsUi.rowIcon} aria-hidden="true">
                {icon}
              </span>
              <span className={settingsUi.rowLabel}>{title}</span>
              <input
                type="range"
                className="w-[200px] accent-key"
                min={0}
                max={EFFECT_MAX}
                step={1}
                disabled={off}
                value={sound[key]}
                aria-label={title}
                onChange={(e) => setSound({ [key]: Number(e.currentTarget.value) })}
              />
              <span className="w-6 text-right type-body-reduced text-secondary tabular-nums">{sound[key]}</span>
            </label>
          ))}
          <button type="button" className={`${settingsUi.row} w-full gap-4 text-key`} disabled={off} onClick={resetSound}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <RotateCcw size={18} />
            </span>
            <span className="flex-1 text-left">Reset</span>
          </button>
        </section>
        <p className={settingsUi.footer}>
          Profiles set the equaliser and effects together; change anything and it becomes Custom. The spectrum shows what is
          playing once a song has started.
        </p>
      </div>
    </div>
  );
}
