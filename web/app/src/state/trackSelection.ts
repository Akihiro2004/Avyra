import { create } from 'zustand';
import type { ArtistRef, Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';

/**
 * Songs selected in a track list (components/music/TrackList.tsx), as desktop
 * lists do it: click selects a row, Ctrl/⌘-click adds or drops one, Shift-click
 * takes the run from the last clicked row. One list holds the selection at a
 * time; selecting in another list starts over there.
 *
 * Rows are kept by their place in the list, so a song listed twice can be
 * picked once. The list's songs ride along, for the actions to act on.
 */
interface TrackSelection {
  /** The list holding the selection (its React id), or null when nothing is selected. */
  owner: string | null;
  rows: ReadonlySet<number>;
  /** Where the last plain or Ctrl-click landed: Shift-click runs from here. */
  anchor: number | null;
  list: ListRef | null;
}

const EMPTY: TrackSelection = { owner: null, rows: new Set(), anchor: null, list: null };

export const useTrackSelection = create<TrackSelection>()(() => EMPTY);

export const clearTrackSelection = () => useTrackSelection.setState(EMPTY);

export interface ListRef {
  owner: string;
  tracks: readonly Track[];
  source: QueueSource | null;
  /** An album's artwork and artists, for its rows that carry none of their own. */
  fallbackArtwork?: string | null;
  fallbackArtists?: ArtistRef[];
}

/** What a click on row [index] does, given the keys held. */
export function clickRow(list: ListRef, index: number, mods: { toggle: boolean; range: boolean }): void {
  const s = useTrackSelection.getState();
  const same = s.owner === list.owner;
  const held = same ? s.rows : new Set<number>();
  let rows: Set<number>;
  let anchor: number | null = index;
  if (mods.range && same && s.anchor !== null) {
    const [from, to] = s.anchor < index ? [s.anchor, index] : [index, s.anchor];
    rows = mods.toggle ? new Set(held) : new Set();
    for (let i = from; i <= to; i++) rows.add(i);
    anchor = s.anchor;
  } else if (mods.toggle) {
    rows = new Set(held);
    if (rows.has(index)) rows.delete(index);
    else rows.add(index);
  } else {
    rows = new Set([index]);
  }
  useTrackSelection.setState(rows.size ? { owner: list.owner, rows, anchor, list } : EMPTY);
}

export function selectAllRows(list: ListRef): void {
  const rows = new Set<number>();
  list.tracks.forEach((track, i) => !track.unavailable && rows.add(i));
  useTrackSelection.setState(rows.size ? { owner: list.owner, rows, anchor: 0, list } : EMPTY);
}

/**
 * The list's songs changed under the selection (a page loaded, a row went).
 * Rows still holding the same song stay selected; the rest drop.
 */
export function syncSelection(list: ListRef): void {
  const s = useTrackSelection.getState();
  if (s.owner !== list.owner || !s.list || s.list.tracks === list.tracks) return;
  const before = s.list.tracks;
  const rows = new Set([...s.rows].filter((i) => list.tracks[i]?.videoId === before[i]?.videoId));
  useTrackSelection.setState(rows.size ? { rows, list } : EMPTY);
}

/** The selected songs, in list order, with the album's artwork and artists where a row has none. */
export function selectedTracks(s: Pick<TrackSelection, 'rows' | 'list'> = useTrackSelection.getState()): Track[] {
  const list = s.list;
  if (!list) return [];
  return [...s.rows]
    .sort((a, b) => a - b)
    .flatMap((i) => {
      const t = list.tracks[i];
      if (!t || t.unavailable) return [];
      const withArt = t.thumbnail || !list.fallbackArtwork ? t : { ...t, thumbnail: list.fallbackArtwork };
      return [withArt.artists.length || !list.fallbackArtists ? withArt : { ...withArt, artists: list.fallbackArtists }];
    });
}
