import { normalizeListId } from '@/components/music/nowPlayingMatch';
import { usePlayer } from '@/state/player';
import { create } from 'zustand';
import { config } from '@/config';

/**
 * How much each playlist gets played, for the sidebar's order. Every song that
 * starts from a playlist adds one; the total halves every two weeks, so a
 * playlist played a lot lately beats one played a lot long ago ("frecency").
 */
const KEY = 'avyra.playlistPlays';
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

type Plays = Record<string, { score: number; at: number }>;

function load(): Plays {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Plays) : {};
  } catch {
    return {};
  }
}

export const usePlaylistPlays = create<{ plays: Plays }>(() => ({ plays: load() }));

/** A playlist's score now, after decay. */
export function playScore(plays: Plays, id: string, now = Date.now()): number {
  const entry = plays[normalizeListId(id)];
  return entry ? entry.score * 0.5 ** ((now - entry.at) / HALF_LIFE_MS) : 0;
}

export function countPlaylistPlay(id: string, now = Date.now()): void {
  const key = normalizeListId(id);
  const { plays } = usePlaylistPlays.getState();
  const next = { ...plays, [key]: { score: playScore(plays, key, now) + 1, at: now } };
  usePlaylistPlays.setState({ plays: next });
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the order just stays as it is this session.
  }
}

/** Most played first; playlists never played keep their own order after them. */
export function byMostPlayed<T extends { id: string }>(items: T[], plays: Plays, now = Date.now()): T[] {
  return items
    .map((item, i) => ({ item, i, score: playScore(plays, item.id, now) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.item);
}

// Counts a song each time a new one starts from a playlist.
let lastEntry: string | null = null;
// The desktop app's sidebar is the only reader, so only it counts.
if (config.desktop) usePlayer.subscribe((s) => {
  const entry = s.queue[s.index];
  // Only once it plays: a queue restored paused at launch isn't a play.
  if (!entry || entry.entryId === lastEntry || (s.status !== 'playing' && s.status !== 'buffering')) return;
  lastEntry = entry.entryId;
  if (entry.source?.type === 'playlist' && entry.source.id) countPlaylistPlay(entry.source.id);
});
