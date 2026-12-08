import { Copy, Ellipsis, Headphones, Plus, Power, Trash2, Zap } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { Select } from '@/components/Select';
import { designBand, responseDb, SLOPES } from '@/playback/eq/design';
import {
  band as makeBand,
  canBeDynamic,
  CHANNEL_LABELS,
  EQ_PRESETS,
  exportApo,
  FREQ_MAX,
  FREQ_MIN,
  GAIN_MAX,
  hasGain,
  importApo,
  matchPreset,
  MAX_BANDS,
  Q_MAX,
  Q_MIN,
  TYPE_LABELS,
  type BandType,
  type EqBand,
  type EqChannel,
} from '@/playback/eq/model';
import {
  applyEqPreset,
  applyUserPreset,
  copySlot,
  deleteUserPreset,
  effectivePreamp,
  onEqMeter,
  saveUserPreset,
  setBands,
  setEqSolo,
  setSound,
  soundAnalyser,
  soundAnalyserPost,
  switchSlot,
  updateBand,
  useSound,
  useUserPresets,
} from '@/playback/sound';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';

/*
 * The parametric equaliser's editor: a response graph you drag, the bands
 * under it, and an inspector for the selected one. The curve is computed from
 * the same filter design the audio thread runs (playback/eq/design.ts).
 *
 * Drawing is split for slow laptops: the curves redraw only when a band
 * changes; the spectrum has its own canvas at 30 fps, only while music plays
 * and the page is visible.
 */

const F_LO = 20;
const F_HI = 20_000;
const FS = 48_000;
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];
const color = (i: number) => COLORS[i % COLORS.length]!;
const RANGES = [6, 12, 24] as const;
const HIT = 14;

const xOf = (f: number, w: number) => (Math.log(f / F_LO) / Math.log(F_HI / F_LO)) * w;
const fOf = (x: number, w: number) => F_LO * (F_HI / F_LO) ** (x / w);
const yOf = (db: number, h: number, range: number) => h / 2 - (db / range) * (h / 2 - 12);
const dbOf = (y: number, h: number, range: number) => ((h / 2 - y) / (h / 2 - 12)) * range;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const fmtFreq = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(f >= 10_000 ? 1 : 2)} kHz` : `${Math.round(f)} Hz`);
const fmtDb = (db: number) => `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;

/** Where a band's handle sits: its gain for bells and shelves, the curve's level at its frequency otherwise. */
const handleDb = (b: EqBand) => (hasGain(b.type) ? b.gain : 0);

export function ProEqualizer({ disabled }: { disabled: boolean }) {
  const bands = useSound((s) => s.bands);
  const character = useSound((s) => s.character);
  const [selected, setSelected] = useState<number | null>(bands[0]?.id ?? null);
  const [range, setRange] = useState<(typeof RANGES)[number]>(12);
  const [solo, setSolo] = useState<number | null>(null);
  const sel = bands.find((b) => b.id === selected) ?? null;

  // Solo is a listening aid: it ends when you leave, select another band, or switch it off.
  useEffect(() => () => setEqSolo(null), []);
  useEffect(() => {
    if (solo !== null && solo !== selected) {
      setSolo(null);
      setEqSolo(null);
    }
  }, [selected, solo]);
  const toggleSolo = (id: number) => {
    const next = solo === id ? null : id;
    setSolo(next);
    setEqSolo(next);
  };

  const add = useCallback(
    (freq = 1000, gain = 0) => {
      const { bands } = useSound.getState();
      if (bands.length >= MAX_BANDS) return toast(`Up to ${MAX_BANDS} bands`);
      const b = makeBand('peak', Math.round(clamp(freq, FREQ_MIN, FREQ_MAX)), Math.round(clamp(gain, -GAIN_MAX, GAIN_MAX) * 2) / 2, 1);
      setBands([...bands, b].sort((a, c) => a.freq - c.freq));
      setSelected(b.id);
    },
    [],
  );
  const remove = useCallback((id: number) => {
    const { bands } = useSound.getState();
    const i = bands.findIndex((b) => b.id === id);
    const rest = bands.filter((b) => b.id !== id);
    setBands(rest);
    setSelected(rest[Math.min(i, rest.length - 1)]?.id ?? null);
  }, []);

  return (
    <div className={disabled ? 'pointer-events-none opacity-50' : ''}>
      <Toolbar range={range} onRange={setRange} />
      <Graph bands={bands} character={character} range={range} selected={selected} onSelect={setSelected} onAdd={add} onRemove={remove} />
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
        {bands.map((b, i) => (
          <button
            key={b.id}
            type="button"
            className={`inline-flex h-7 items-center gap-1.5 rounded-pill pr-2.5 pl-1 type-caption-1 tabular-nums transition-colors ${
              b.id === selected ? 'bg-quaternary text-primary ring-1 ring-white/25' : 'bg-white/[0.04] text-secondary hover:bg-quaternary'
            } ${b.on ? '' : 'opacity-45'}`}
            onClick={() => setSelected(b.id)}
          >
            <span className="grid size-5 place-items-center rounded-full text-[11px] font-bold text-black" style={{ background: color(i) }}>
              {i + 1}
            </span>
            {fmtFreq(b.freq)}
            {b.dyn.on && <Zap size={11} className="text-key" />}
            {b.channel !== 'stereo' && <span className="text-tertiary">{CHANNEL_LABELS[b.channel][0]}</span>}
          </button>
        ))}
        <button
          type="button"
          className="inline-flex h-7 items-center gap-1 rounded-pill px-2.5 type-caption-1 text-key transition-colors hover:bg-quaternary disabled:opacity-40"
          disabled={bands.length >= MAX_BANDS}
          onClick={() => add()}
        >
          <Plus size={13} /> Add Band
        </button>
      </div>
      {sel ? (
        <Inspector key={sel.id} band={sel} index={bands.indexOf(sel)} solo={solo === sel.id} onSolo={() => toggleSolo(sel.id)} onRemove={() => remove(sel.id)} />
      ) : (
        <p className="px-4 pt-4 pb-1 type-callout text-secondary">
          {bands.length ? 'Pick a band to edit it.' : 'Double-click the graph to add a band, or pick a preset.'}
        </p>
      )}
      <Output />
    </div>
  );
}

// ---- Toolbar ------------------------------------------------------------------------------------

function Toolbar({ range, onRange }: { range: number; onRange: (r: (typeof RANGES)[number]) => void }) {
  const bands = useSound((s) => s.bands);
  const slot = useSound((s) => s.slot);
  const bypass = useSound((s) => s.bypass);
  const character = useSound((s) => s.character);
  const user = useUserPresets((s) => s.presets);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const preset = useMemo(() => matchPreset(bands), [bands]);
  const presetValue = preset ? `b:${preset}` : 'custom';

  const loadText = (text: string, from: string) => {
    const { bands: imported, preamp, skipped } = importApo(text);
    if (!imported.length) return toast(`No filters found in ${from}`);
    setSound({ bands: imported, ...(preamp !== null ? { preamp, autoGain: false } : {}) });
    toast(`Imported ${imported.length} band${imported.length === 1 ? '' : 's'}${skipped ? `, ${skipped} line${skipped === 1 ? '' : 's'} skipped` : ''}`);
  };
  const exportText = () => {
    const s = useSound.getState();
    return exportApo(s.bands, effectivePreamp(s));
  };
  const pill = 'inline-flex h-7 items-center gap-1.5 rounded-pill px-2.5 type-callout-emphasized transition-colors';

  return (
    <div className="flex flex-wrap items-center gap-2 border-b-[0.5px] border-divider px-4 py-3">
      <Select<string>
        label="Preset"
        value={presetValue}
        options={[
          ...(preset ? [] : [{ value: 'custom', label: 'Custom' }]),
          ...Object.keys(EQ_PRESETS).map((p) => ({ value: `b:${p}`, label: p })),
          ...user.map((p) => ({ value: `u:${p.name}`, label: `★ ${p.name}` })),
        ]}
        onChange={(v) => (v.startsWith('b:') ? applyEqPreset(v.slice(2)) : v.startsWith('u:') ? applyUserPreset(v.slice(2)) : undefined)}
      />
      {naming !== null ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const name = naming.trim();
            if (name) {
              saveUserPreset(name);
              toast(`Saved “${name}”`);
            }
            setNaming(null);
          }}
        >
          <input
            autoFocus
            className="h-7 w-40 rounded-[6px] bg-quaternary px-2 type-body outline-none focus-visible:ring-2 focus-visible:ring-key/60"
            placeholder="Preset name"
            maxLength={60}
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
          />
          <button className={`${pill} bg-key text-white`}>Save</button>
        </form>
      ) : (
        <button type="button" className={`${pill} text-key hover:bg-quaternary`} onClick={() => setNaming('')}>
          Save As…
        </button>
      )}
      <span className="flex-1" />
      <div className="flex items-center rounded-pill bg-quaternary p-0.5" role="group" aria-label="A/B comparison">
        {(['A', 'B'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={slot === s}
            className={`h-6 w-7 rounded-pill type-caption-1 font-bold transition-colors ${slot === s ? 'bg-page text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}
            title={`Hear setting ${s}`}
            onClick={() => slot !== s && switchSlot()}
          >
            {s}
          </button>
        ))}
        <button type="button" className="grid size-6 place-items-center rounded-pill text-secondary hover:text-primary" title={`Copy ${slot} to ${slot === 'A' ? 'B' : 'A'}`} onClick={() => (copySlot(), toast(`Copied ${slot} to ${slot === 'A' ? 'B' : 'A'}`))}>
          <Copy size={12} />
        </button>
      </div>
      <button
        type="button"
        aria-pressed={bypass}
        className={`${pill} ${bypass ? 'bg-key text-white' : 'bg-quaternary text-primary hover:brightness-125'}`}
        title="Hear the music without the equaliser"
        onClick={() => setSound({ bypass: !bypass })}
      >
        <Power size={13} /> {bypass ? 'Bypassed' : 'Bypass'}
      </button>
      <div className="flex items-center rounded-pill bg-quaternary p-0.5" role="group" aria-label="Graph range">
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            className={`h-6 rounded-pill px-2 type-caption-1 tabular-nums transition-colors ${range === r ? 'bg-page text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}
            onClick={() => onRange(r)}
          >
            ±{r}
          </button>
        ))}
      </div>
      <button type="button" className="grid size-7 place-items-center rounded-pill text-secondary hover:bg-quaternary hover:text-primary" aria-label="More equaliser options" onClick={(e) => setMenu(e.currentTarget)}>
        <Ellipsis size={17} />
      </button>
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".txt,.cfg,.conf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && file.size < 512 * 1024) void file.text().then((t) => loadText(t, file.name));
        }}
      />
      {menu && (
        <Menu anchor={menu} placement="below-end" onClose={() => setMenu(null)} label="Equaliser options">
          <MenuHeader>Equalizer APO / AutoEQ</MenuHeader>
          <MenuItem onSelect={() => (setMenu(null), fileRef.current?.click())} description="ParametricEQ.txt, config.txt">
            Import File…
          </MenuItem>
          <MenuItem onSelect={() => (setMenu(null), void navigator.clipboard.readText().then((t) => loadText(t, 'the clipboard'), () => toast('Couldn’t read the clipboard')))}>
            Paste from Clipboard
          </MenuItem>
          <MenuItem onSelect={() => (setMenu(null), void navigator.clipboard.writeText(exportText()).then(() => toast('Copied as Equalizer APO config')))}>Copy as APO Config</MenuItem>
          <MenuItem
            onSelect={() => {
              setMenu(null);
              const url = URL.createObjectURL(new Blob([exportText()], { type: 'text/plain' }));
              Object.assign(document.createElement('a'), { href: url, download: 'Avyra ParametricEQ.txt' }).click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Export File…
          </MenuItem>
          <MenuSeparator />
          <MenuHeader>Filter Response</MenuHeader>
          <MenuItem checked={character === 'matched'} description="Analog shape up to 20 kHz (Vicanek)" onSelect={() => (setMenu(null), setSound({ character: 'matched' }))}>
            Analog Matched
          </MenuItem>
          <MenuItem checked={character === 'classic'} description="Bilinear, as Equalizer APO" onSelect={() => (setMenu(null), setSound({ character: 'classic' }))}>
            Classic Digital
          </MenuItem>
          {user.length > 0 && (
            <>
              <MenuSeparator />
              <MenuHeader>Delete Preset</MenuHeader>
              {user.map((p) => (
                <MenuItem key={p.name} destructive onSelect={() => (setMenu(null), deleteUserPreset(p.name))}>
                  {p.name}
                </MenuItem>
              ))}
            </>
          )}
          <MenuSeparator />
          <MenuItem destructive onSelect={() => (setMenu(null), setBands([]))}>
            Remove All Bands
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}

// ---- Graph --------------------------------------------------------------------------------------

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

function prepare(canvas: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) Object.assign(canvas, { width: w * dpr, height: h * dpr });
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return g;
}

function Graph({
  bands,
  character,
  range,
  selected,
  onSelect,
  onAdd,
  onRemove,
}: {
  bands: EqBand[];
  character: 'matched' | 'classic';
  range: number;
  selected: number | null;
  onSelect: (id: number) => void;
  onAdd: (freq: number, gain: number) => void;
  onRemove: (id: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const curves = useRef<HTMLCanvasElement>(null);
  const spectrum = useRef<HTMLCanvasElement>(null);
  const { w, h } = useSize(box);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  // Curves: each band's own response, shaded, then the sum.
  useEffect(() => {
    const canvas = curves.current;
    if (!canvas || !w || !h) return;
    const g = prepare(canvas, w, h);
    const style = getComputedStyle(canvas);
    const text = style.getPropertyValue('--systemSecondary').trim() || '#999';
    const key = style.getPropertyValue('--keyColor').trim() || '#d0405f';

    // Grid.
    g.lineWidth = 1;
    g.font = '10px system-ui, sans-serif';
    g.fillStyle = text;
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000]) {
      const x = Math.round(xOf(f, w)) + 0.5;
      g.strokeStyle = 'rgba(128,128,128,0.16)';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
      g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, Math.min(x + 3, w - 22), h - 4);
    }
    const step = range / 2;
    for (let db = -range; db <= range; db += step) {
      const y = Math.round(yOf(db, h, range)) + 0.5;
      g.strokeStyle = db === 0 ? 'rgba(128,128,128,0.4)' : 'rgba(128,128,128,0.16)';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
      if (db !== -range) g.fillText(`${db > 0 ? '+' : ''}${db}`, 4, y - 3);
    }

    const xs: number[] = [];
    for (let x = 0; x <= w; x += 2) xs.push(x);
    const freqs = xs.map((x) => fOf(x, w));
    const total = freqs.map(() => 0);
    bands.forEach((b, i) => {
      if (!b.on) return;
      const s = designBand(b, FS, character);
      const db = freqs.map((f) => responseDb(s, f, FS));
      db.forEach((v, k) => (total[k]! += v));
      const zero = yOf(0, h, range);
      g.beginPath();
      g.moveTo(0, zero);
      xs.forEach((x, k) => g.lineTo(x, clamp(yOf(db[k]!, h, range), -2, h + 2)));
      g.lineTo(w, zero);
      g.closePath();
      g.fillStyle = `${color(i)}${b.id === selected ? '40' : '1c'}`;
      g.fill();
      if (b.id === selected) {
        g.strokeStyle = `${color(i)}aa`;
        g.lineWidth = 1;
        g.stroke();
      }
    });
    g.beginPath();
    xs.forEach((x, k) => (k ? g.lineTo : g.moveTo).call(g, x, clamp(yOf(total[k]!, h, range), -2, h + 2)));
    g.strokeStyle = key;
    g.lineWidth = 2.5;
    g.stroke();

    // Handles.
    bands.forEach((b, i) => {
      const x = xOf(b.freq, w);
      const y = yOf(clamp(handleDb(b), -range, range), h, range);
      const big = b.id === selected || b.id === hover || b.id === drag;
      g.beginPath();
      g.arc(x, y, big ? 9 : 7.5, 0, Math.PI * 2);
      g.fillStyle = b.on ? color(i) : 'rgba(128,128,128,0.5)';
      g.fill();
      if (b.id === selected) {
        g.lineWidth = 2;
        g.strokeStyle = '#fff';
        g.stroke();
      }
      g.fillStyle = '#000';
      g.font = 'bold 10px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(String(i + 1), x, y + 3.5);
      g.textAlign = 'start';
    });
  }, [bands, character, range, w, h, selected, hover, drag]);

  // Spectrum: before (thin line) and after the EQ (filled), only while playing.
  const playing = usePlayer((s) => s.status === 'playing');
  useEffect(() => {
    const canvas = spectrum.current;
    if (!canvas || !w || !h) return;
    prepare(canvas, w, h);
    if (!playing) return;
    let pre: Float32Array<ArrayBuffer> | null = null;
    let post: Float32Array<ArrayBuffer> | null = null;
    let frame = 0;
    let last = 0;
    const key = getComputedStyle(canvas).getPropertyValue('--keyColor-rgb').trim() || '208, 64, 95';
    const trace = (g: CanvasRenderingContext2D, data: Float32Array, binHz: number) => {
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 3) {
        const db = data[Math.min(data.length - 1, Math.round(fOf(x, w) / binHz))]!;
        g.lineTo(x, h - clamp((db + 100) / 90, 0, 1) * h);
      }
    };
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw);
      if (t - last < 33 || document.hidden) return;
      last = t;
      const a = soundAnalyser();
      const b = soundAnalyserPost();
      const g = prepare(canvas, w, h);
      if (!a) return;
      const binHz = a.context.sampleRate / a.fftSize;
      if (pre?.length !== a.frequencyBinCount) pre = new Float32Array(a.frequencyBinCount);
      a.getFloatFrequencyData(pre);
      if (b) {
        if (post?.length !== b.frequencyBinCount) post = new Float32Array(b.frequencyBinCount);
        b.getFloatFrequencyData(post);
        trace(g, post, binHz);
        g.lineTo(w, h);
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, `rgba(${key}, 0.45)`);
        grad.addColorStop(1, `rgba(${key}, 0.04)`);
        g.fillStyle = grad;
        g.fill();
      }
      trace(g, pre, binHz);
      g.strokeStyle = 'rgba(160,160,160,0.45)';
      g.lineWidth = 1;
      g.stroke();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [playing, w, h]);

  const hit = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    let best: number | null = null;
    let dist = HIT;
    for (const b of bands) {
      const d = Math.hypot(xOf(b.freq, w) - px, yOf(clamp(handleDb(b), -range, range), h, range) - py);
      if (d < dist) [best, dist] = [b.id, d];
    }
    return { id: best, px, py };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { id } = hit(e);
    if (id === null) return;
    const b = bands.find((x) => x.id === id)!;
    if (e.altKey) return updateBand(id, { on: !b.on });
    onSelect(id);
    setDrag(id);
    box.current!.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, freq: b.freq, gain: b.gain, q: b.q };
    const move = (ev: PointerEvent) => {
      // Shift: a tenth of the movement, for fine work.
      const fine = ev.shiftKey ? 0.1 : 1;
      const dx = (ev.clientX - start.x) * fine;
      const dy = (ev.clientY - start.y) * fine;
      const freq = clamp(fOf(xOf(start.freq, w) + dx, w), FREQ_MIN, FREQ_MAX);
      const patch: Partial<EqBand> = { freq: Math.round(freq * 10) / 10 };
      if (hasGain(b.type)) patch.gain = Math.round(clamp(start.gain - (dy / (h / 2 - 12)) * range, -GAIN_MAX, GAIN_MAX) * 10) / 10;
      // Bands without gain: up and down set the width.
      else patch.q = Math.round(clamp(start.q * 2 ** (-dy / 60), Q_MIN, Q_MAX) * 100) / 100;
      updateBand(id, patch);
    };
    const up = () => {
      setDrag(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // Keep the list in frequency order, as the numbers on the graph read left to right.
      const { bands } = useSound.getState();
      setBands([...bands].sort((a, c) => a.freq - c.freq));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Wheel over a band (or anywhere, for the selected one): its width.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const { id } = hit(e);
      const target = id ?? (e.ctrlKey || e.altKey ? selected : null);
      if (target === null) return;
      e.preventDefault();
      const b = useSound.getState().bands.find((x) => x.id === target);
      if (!b) return;
      updateBand(target, { q: Math.round(clamp(b.q * 2 ** (-Math.sign(e.deltaY) * (e.shiftKey ? 0.03 : 0.12)), Q_MIN, Q_MAX) * 100) / 100 });
      onSelect(target);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const hovered = bands.find((b) => b.id === (drag ?? hover));
  return (
    <div
      ref={box}
      tabIndex={0}
      className="relative mx-4 mt-3 h-[300px] cursor-crosshair touch-none overflow-hidden rounded-[10px] bg-black/20 outline-none focus-visible:ring-2 focus-visible:ring-key/50 max-sm:h-[220px]"
      aria-label="Equaliser curve. Double-click to add a band; arrow keys move the selected band."
      onPointerDown={onPointerDown}
      onPointerMove={(e) => drag === null && setHover(hit(e).id)}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => {
        const { id, px, py } = hit(e);
        if (id !== null) onRemove(id);
        else onAdd(fOf(px, w), dbOf(py, h, range));
      }}
      onKeyDown={(e) => {
        const b = bands.find((x) => x.id === selected);
        if (!b) return;
        const fine = e.shiftKey ? 0.2 : 1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') updateBand(b.id, { freq: Math.round(clamp(b.freq * 2 ** ((e.key === 'ArrowLeft' ? -1 : 1) * fine / 12), FREQ_MIN, FREQ_MAX)) });
        else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && hasGain(b.type)) updateBand(b.id, { gain: Math.round(clamp(b.gain + (e.key === 'ArrowUp' ? 0.5 : -0.5) * fine, -GAIN_MAX, GAIN_MAX) * 10) / 10 });
        else if (e.key === 'Delete' || e.key === 'Backspace') onRemove(b.id);
        else return;
        e.preventDefault();
      }}
    >
      <canvas ref={spectrum} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
      <canvas ref={curves} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
      {hovered && (
        <div
          className="pointer-events-none absolute z-10 rounded-[8px] bg-page/90 px-2 py-1 type-caption-1 whitespace-nowrap text-primary tabular-nums shadow-md ring-1 ring-white/10"
          style={{
            left: clamp(xOf(hovered.freq, w) + 14, 4, w - 150),
            top: clamp(yOf(clamp(handleDb(hovered), -range, range), h, range) - 34, 4, h - 30),
          }}
        >
          {fmtFreq(hovered.freq)}
          {hasGain(hovered.type) && ` · ${fmtDb(hovered.gain)}`} · Q {hovered.q.toFixed(2)}
        </div>
      )}
    </div>
  );
}

// ---- Inspector ----------------------------------------------------------------------------------

/** A typed value: Enter or leaving the field applies it; ↑/↓ step it (Shift: ×10). */
function NumberField({
  label,
  value,
  format,
  parse,
  step,
  onChange,
  width = 'w-[92px]',
}: {
  label: string;
  value: number;
  format: (v: number) => string;
  parse: (text: string) => number | null;
  step: (v: number, dir: 1 | -1, big: boolean) => number;
  onChange: (v: number) => void;
  width?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) {
      const v = parse(draft);
      if (v !== null && Number.isFinite(v)) onChange(v);
    }
    setDraft(null);
  };
  return (
    <label className="flex flex-col gap-1">
      <span className="type-caption-1 text-secondary">{label}</span>
      <input
        className={`${width} rounded-[8px] bg-quaternary px-2 py-1 type-body tabular-nums text-primary outline-none focus-visible:ring-2 focus-visible:ring-key/60`}
        value={draft ?? format(value)}
        onFocus={(e) => (setDraft(format(value)), requestAnimationFrame(() => e.target.select()))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') (setDraft(null), e.currentTarget.blur());
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = step(value, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
            onChange(next);
            setDraft(format(next));
          }
        }}
      />
    </label>
  );
}

const parseNum = (t: string) => {
  const v = Number.parseFloat(t.replace(',', '.').replace(/[^\d.+-]/g, ''));
  return Number.isFinite(v) ? v : null;
};
const parseFreq = (t: string) => {
  const v = parseNum(t);
  return v === null ? null : /k/i.test(t) ? v * 1000 : v;
};

function Inspector({ band: b, index, solo, onSolo, onRemove }: { band: EqBand; index: number; solo: boolean; onSolo: () => void; onRemove: () => void }) {
  const set = (patch: Partial<EqBand>) => updateBand(b.id, patch);
  const setDyn = (patch: Partial<EqBand['dyn']>) => updateBand(b.id, { dyn: { ...b.dyn, ...patch } });
  const cut = b.type === 'lowCut' || b.type === 'highCut';
  const iconButton = (on: boolean) =>
    `inline-flex h-7 items-center gap-1.5 rounded-pill px-2.5 type-callout-emphasized transition-colors ${on ? 'bg-key text-white' : 'bg-quaternary text-primary hover:brightness-125'}`;
  return (
    <div className="mx-4 mt-3 rounded-[12px] bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full text-[12px] font-bold text-black" style={{ background: color(index) }}>
          {index + 1}
        </span>
        <Select<BandType> label="Filter type" value={b.type} options={(Object.keys(TYPE_LABELS) as BandType[]).map((t) => ({ value: t, label: TYPE_LABELS[t] }))} onChange={(type) => set({ type, dyn: { ...b.dyn, on: b.dyn.on && canBeDynamic(type) }, ...(type === 'notch' ? { q: Math.max(b.q, 8) } : {}) })} />
        <Select<EqChannel> label="Channel" value={b.channel} options={(Object.keys(CHANNEL_LABELS) as EqChannel[]).map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))} onChange={(channel) => set({ channel })} />
        {cut && <Select<number> label="Slope" value={b.slope} options={SLOPES.map((s) => ({ value: s, label: `${s} dB/oct` }))} onChange={(slope) => set({ slope })} />}
        <span className="flex-1" />
        <button type="button" aria-pressed={b.on} className={iconButton(!b.on)} title="Turn this band off (Alt+click on the graph)" onClick={() => set({ on: !b.on })}>
          <Power size={13} /> {b.on ? 'On' : 'Off'}
        </button>
        <button type="button" aria-pressed={solo} className={iconButton(solo)} title="Hear only the region this band works on" onClick={onSolo}>
          <Headphones size={13} /> Solo
        </button>
        <button type="button" className="grid size-7 place-items-center rounded-pill text-secondary hover:bg-quaternary hover:text-red" aria-label="Delete band" title="Delete band (double-click it on the graph)" onClick={onRemove}>
          <Trash2 size={15} />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <NumberField
          label="Frequency"
          value={b.freq}
          format={fmtFreq}
          parse={parseFreq}
          step={(v, dir, big) => Math.round(clamp(v * 2 ** ((dir * (big ? 12 : 1)) / 48), FREQ_MIN, FREQ_MAX) * 10) / 10}
          onChange={(freq) => set({ freq: clamp(freq, FREQ_MIN, FREQ_MAX) })}
          width="w-[104px]"
        />
        {hasGain(b.type) && (
          <NumberField
            label="Gain"
            value={b.gain}
            format={fmtDb}
            parse={(t) => parseNum(t.replace('−', '-'))}
            step={(v, dir, big) => Math.round(clamp(v + dir * (big ? 3 : 0.1), -GAIN_MAX, GAIN_MAX) * 10) / 10}
            onChange={(gain) => set({ gain: clamp(gain, -GAIN_MAX, GAIN_MAX) })}
          />
        )}
        <NumberField
          label={cut ? 'Resonance (Q)' : 'Q'}
          value={b.q}
          format={(v) => v.toFixed(2)}
          parse={parseNum}
          step={(v, dir, big) => Math.round(clamp(v * 2 ** (dir * (big ? 0.5 : 0.05)), Q_MIN, Q_MAX) * 100) / 100}
          onChange={(q) => set({ q: clamp(q, Q_MIN, Q_MAX) })}
          width="w-[72px]"
        />
        {!cut && <span className="pb-1.5 type-caption-1 text-tertiary tabular-nums">≈ {octaves(b.q).toFixed(2)} oct</span>}
        {canBeDynamic(b.type) && (
          <button type="button" aria-pressed={b.dyn.on} className={`ml-auto ${iconButton(b.dyn.on)}`} title="Let the music move this band's gain" onClick={() => setDyn({ on: !b.dyn.on })}>
            <Zap size={13} /> Dynamic
          </button>
        )}
      </div>
      {b.dyn.on && canBeDynamic(b.type) && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t-[0.5px] border-divider pt-3">
          <NumberField label="Threshold" value={b.dyn.threshold} format={fmtDb} parse={(t) => parseNum(t.replace('−', '-'))} step={(v, d, big) => clamp(v + d * (big ? 6 : 1), -60, 0)} onChange={(threshold) => setDyn({ threshold: clamp(threshold, -60, 0) })} />
          <NumberField label="Ratio" value={b.dyn.ratio} format={(v) => `${v.toFixed(1)}:1`} parse={parseNum} step={(v, d, big) => clamp(Math.round((v + d * (big ? 2 : 0.5)) * 10) / 10, 1, 20)} onChange={(ratio) => setDyn({ ratio: clamp(ratio, 1, 20) })} width="w-[72px]" />
          <NumberField label="Range" value={b.dyn.range} format={(v) => `${v.toFixed(1)} dB`} parse={parseNum} step={(v, d, big) => clamp(v + d * (big ? 3 : 0.5), 0, 24)} onChange={(range) => setDyn({ range: clamp(range, 0, 24) })} width="w-[80px]" />
          <NumberField label="Attack" value={b.dyn.attack} format={(v) => `${v} ms`} parse={parseNum} step={(v, d, big) => clamp(Math.round(v * 2 ** (d * (big ? 1 : 0.25))), 1, 200)} onChange={(attack) => setDyn({ attack: clamp(attack, 0.5, 200) })} width="w-[76px]" />
          <NumberField label="Release" value={b.dyn.release} format={(v) => `${v} ms`} parse={parseNum} step={(v, d, big) => clamp(Math.round(v * 2 ** (d * (big ? 1 : 0.25))), 5, 2000)} onChange={(release) => setDyn({ release: clamp(release, 5, 2000) })} width="w-[84px]" />
          <DynamicMeter id={b.id} range={b.dyn.range} />
        </div>
      )}
    </div>
  );
}

/** Q to bandwidth in octaves (the inverse of qFromOctaves). */
const octaves = (q: number) => (2 / Math.LN2) * Math.asinh(1 / (2 * q));

/** How far the music is pulling this dynamic band right now. */
function DynamicMeter({ id, range }: { id: number; range: number }) {
  const bar = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      onEqMeter((m) => {
        const db = m.dyn[id] ?? 0;
        if (bar.current) bar.current.style.transform = `scaleX(${range ? Math.min(1, -db / range) : 0})`;
        if (label.current) label.current.textContent = `${db < -0.05 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;
      }),
    [id, range],
  );
  return (
    <div className="flex min-w-[140px] flex-1 flex-col gap-1">
      <span className="flex justify-between type-caption-1 text-secondary">
        Gain change <span ref={label} className="tabular-nums">0.0 dB</span>
      </span>
      <div className="h-2 overflow-hidden rounded-pill bg-quaternary">
        <div ref={bar} className="h-full origin-left scale-x-0 bg-key transition-transform duration-75" />
      </div>
    </div>
  );
}

// ---- Output: preamp and meters ------------------------------------------------------------------

function Output() {
  const s = useSound();
  const applied = effectivePreamp(s);
  const meters = useRef<(HTMLDivElement | null)[]>([]);
  const clip = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let clipUntil = 0;
    return onEqMeter((m) => {
      const levels = [...m.inPeak, ...m.outPeak];
      levels.forEach((p, i) => {
        const el = meters.current[i];
        // -60..0 dBFS across the bar.
        if (el) el.style.transform = `scaleX(${clamp((20 * Math.log10(p + 1e-9) + 60) / 60, 0, 1)})`;
      });
      const now = performance.now();
      if (Math.max(...m.outPeak) >= 1) clipUntil = now + 1500;
      clip.current?.toggleAttribute('data-on', now < clipUntil);
    });
  }, []);
  const meter = (i: number, name: string) => (
    <div className="flex items-center gap-2">
      <span className="w-6 type-caption-2 text-tertiary">{name}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-pill bg-quaternary">
        <div ref={(el) => void (meters.current[i] = el)} className="h-full origin-left scale-x-0 bg-[linear-gradient(90deg,var(--systemGreen)_70%,#ffd43b_88%,var(--systemRed))] bg-[length:100%_100%]" />
      </div>
    </div>
  );
  return (
    <div className="mx-4 mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 max-sm:grid-cols-1">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span className="type-callout-emphasized">Preamp</span>
          <span className="type-callout text-secondary tabular-nums">{fmtDb(applied)}</span>
          <span className="flex-1" />
          <label className="flex items-center gap-1.5 type-callout text-secondary" title="Lower the level by the curve's highest boost, so boosting never clips">
            <input type="checkbox" className="accent-key" checked={s.autoGain} onChange={(e) => setSound({ autoGain: e.target.checked, preamp: applied })} />
            Auto
          </label>
        </div>
        <input
          type="range"
          className="accent-key"
          min={-30}
          max={12}
          step={0.1}
          value={applied}
          disabled={s.autoGain}
          aria-label="Preamp"
          onChange={(e) => setSound({ preamp: Number(e.target.value) })}
          onDoubleClick={() => setSound({ preamp: 0 })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between type-caption-1 text-secondary">
          <span>Level (L/R in, L/R out)</span>
          <span ref={clip} className="rounded-[4px] px-1.5 text-tertiary data-on:bg-red data-on:text-white">
            CLIP
          </span>
        </div>
        {meter(0, 'In')}
        {meter(1, '')}
        {meter(2, 'Out')}
        {meter(3, '')}
      </div>
    </div>
  );
}

