import { create } from 'zustand';
import { LYRICS_SOURCES, orderedSources, type LyricsSourceId } from './sources';

export const MIN_LYRICS_OFFSET_MS = -5_000;
export const MAX_LYRICS_OFFSET_MS = 5_000;
export const LYRICS_OFFSET_STEP_MS = 100;

export function normalizeLyricsOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(MIN_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, Math.round(value)));
}

/** Shifts playback time by user offset: positive values delay lyrics, negative bring them forward. */
export function adjustedLyricsPositionMs(positionMs: number, offsetMs: number): number {
  return Math.max(0, positionMs - offsetMs);
}

/** Inverts [adjustedLyricsPositionMs] so tapping a lyric seeks the audio to match the displayed offset. */
export function adjustedLyricsSeekTargetSec(lineTimeMs: number, offsetMs: number): number {
  return Math.max(0, (lineTimeMs + offsetMs) / 1000);
}

export function formatLyricsOffset(offsetMs: number): string {
  const sec = offsetMs / 1000;
  return `${sec >= 0 ? '+' : ''}${sec.toFixed(1)} s`;
}

/**
 * Which lyric providers are asked, and in what order (the desktop's lyric
 * settings). Kept in localStorage and synced to desktop config/settings.json.
 */
interface LyricsSettings {
  order: LyricsSourceId[];
  disabled: LyricsSourceId[];
  /** Keep looking past a line-timed answer for a word-timed one (LyricsRepository.prioritizeSyllableSync). */
  preferSyllables: boolean;
  /** Positive values delay synced lyrics; negative values bring them forward. */
  offsetMs: number;
  setEnabled: (id: LyricsSourceId, on: boolean) => void;
  move: (id: LyricsSourceId, by: -1 | 1) => void;
  setPreferSyllables: (on: boolean) => void;
  setOffsetMs: (ms: number) => void;
  hydrate: (saved: Partial<Pick<LyricsSettings, 'order' | 'disabled' | 'preferSyllables' | 'offsetMs'>>) => void;
  reset: () => void;
}

const KEY = 'avyra:lyrics';

/**
 * The listener's own api.paxsenix.org key (PaxSenix: Musixmatch). Stored on its
 * own, outside the lyric settings, so a settings backup never carries it.
 */
const PAXSENIX_KEY = 'avyra:paxsenix-key';
export const paxSenixKey = (): string => localStorage.getItem(PAXSENIX_KEY) ?? '';
export function setPaxSenixKey(value: string): void {
  const key = value.trim().replace(/^bearer\s+/i, '').trim();
  if (key) localStorage.setItem(PAXSENIX_KEY, key);
  else localStorage.removeItem(PAXSENIX_KEY);
}
type Saved = Pick<LyricsSettings, 'order' | 'disabled' | 'preferSyllables' | 'offsetMs'>;
const OFFERED = new Set<string>(LYRICS_SOURCES.map((s) => s.id));

const DEFAULTS: Saved = {
  order: LYRICS_SOURCES.map((s) => s.id),
  disabled: [],
  preferSyllables: false,
  offsetMs: 0,
};

function sanitize(saved: Partial<Saved>): Saved {
  return {
    order: orderedSources(saved.order ?? DEFAULTS.order),
    disabled: (saved.disabled ?? DEFAULTS.disabled).filter((id): id is LyricsSourceId => OFFERED.has(id)),
    preferSyllables: typeof saved.preferSyllables === 'boolean' ? saved.preferSyllables : DEFAULTS.preferSyllables,
    offsetMs: typeof saved.offsetMs === 'number' ? normalizeLyricsOffsetMs(saved.offsetMs) : DEFAULTS.offsetMs,
  };
}

function load(): Saved {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>);
  } catch {
    return DEFAULTS;
  }
}

export const useLyricsSettings = create<LyricsSettings>()((set, get) => {
  const save = (change: Partial<Saved>) => {
    set(change);
    const { order, disabled, preferSyllables, offsetMs } = get();
    localStorage.setItem(KEY, JSON.stringify({ order, disabled, preferSyllables, offsetMs }));
  };
  return {
    ...load(),
    setEnabled: (id, on) => save({ disabled: on ? get().disabled.filter((d) => d !== id) : [...new Set([...get().disabled, id])] }),
    move: (id, by) => {
      const order = [...get().order];
      const at = order.indexOf(id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= order.length) return;
      [order[at], order[to]] = [order[to]!, order[at]!];
      save({ order });
    },
    setPreferSyllables: (preferSyllables) => save({ preferSyllables }),
    setOffsetMs: (value) => {
      const normalized = normalizeLyricsOffsetMs(value);
      if (normalized !== get().offsetMs) save({ offsetMs: normalized });
    },
    hydrate: (saved) => {
      const current = get();
      save(sanitize({ order: current.order, disabled: current.disabled, preferSyllables: current.preferSyllables, offsetMs: current.offsetMs, ...saved }));
    },
    reset: () => save({ order: DEFAULTS.order, disabled: DEFAULTS.disabled, preferSyllables: DEFAULTS.preferSyllables }),
  };
});

/** The sources that will be asked, in the order they're asked. */
export function enabledSources(): LyricsSourceId[] {
  const { order, disabled } = useLyricsSettings.getState();
  return order.filter((id) => !disabled.includes(id));
}

/**
 * Romanization and translation, switched on from the lyrics' own buttons and
 * kept across songs and launches, so a listener reading every song romanized
 * doesn't switch it on again for each one. Its own key: a view choice, not
 * part of the provider settings that are synced and backed up.
 */
interface LyricsAlternates {
  romanization: boolean;
  translation: boolean;
  setRomanization: (on: boolean) => void;
  setTranslation: (on: boolean) => void;
}

const ALTERNATES_KEY = 'avyra:lyrics-alternates';

function loadAlternates(): Pick<LyricsAlternates, 'romanization' | 'translation'> {
  try {
    const saved = JSON.parse(localStorage.getItem(ALTERNATES_KEY) ?? '{}') as Partial<LyricsAlternates>;
    return { romanization: saved.romanization === true, translation: saved.translation === true };
  } catch {
    return { romanization: false, translation: false };
  }
}

export const useLyricsAlternates = create<LyricsAlternates>()((set, get) => {
  const save = (change: Partial<Pick<LyricsAlternates, 'romanization' | 'translation'>>) => {
    set(change);
    const { romanization, translation } = get();
    try {
      localStorage.setItem(ALTERNATES_KEY, JSON.stringify({ romanization, translation }));
    } catch {
      // Storage full or blocked: the choice still holds for this session.
    }
  };
  return {
    ...loadAlternates(),
    setRomanization: (romanization) => save({ romanization }),
    setTranslation: (translation) => save({ translation }),
  };
});

/**
 * While romanization or translation is on, every lyric sheet gets its own
 * am-lyrics rather than being handed to the one on screen. am-lyrics (shell/LyricsPanel.tsx) fetches
 * them after a sheet loads and writes the answer onto whatever sheet it holds
 * by then: handed the next song mid-request, it put the last song's
 * translations (or, romanized, its whole sheet) on the new one. A fresh
 * element per sheet leaves a late answer on one that is already gone. Off,
 * the one element stays and sheets swap in place, as before.
 */
export function lyricsViewKey(ttml: string, romanization: boolean, translation: boolean): string {
  return romanization || translation ? `${romanization ? 'r' : ''}${translation ? 't' : ''}:${ttml}` : 'lyrics';
}
