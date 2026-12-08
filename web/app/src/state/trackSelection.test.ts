import { beforeEach, describe, expect, it } from 'vitest';
import type { Track } from '@/data/music/types';
import { clearTrackSelection, clickRow, selectAllRows, selectedTracks, syncSelection, useTrackSelection, type ListRef } from './trackSelection';

const track = (id: string, extra: Partial<Track> = {}): Track =>
  ({ videoId: id, title: id, artists: [], album: null, durationSec: 1, explicit: false, thumbnail: null, index: null, plays: null, ...extra }) as Track;
const list = (owner: string, ids: string[], extra: Partial<ListRef> = {}): ListRef => ({ owner, tracks: ids.map((id) => track(id)), source: null, ...extra });
const rows = () => [...useTrackSelection.getState().rows].sort((a, b) => a - b);

describe('track selection', () => {
  beforeEach(clearTrackSelection);
  const a = list('a', ['s0', 's1', 's2', 's3', 's4']);

  it('click selects one, Ctrl-click toggles, Shift-click takes the run', () => {
    clickRow(a, 1, { toggle: false, range: false });
    expect(rows()).toEqual([1]);
    clickRow(a, 3, { toggle: true, range: false });
    expect(rows()).toEqual([1, 3]);
    clickRow(a, 1, { toggle: true, range: false });
    expect(rows()).toEqual([3]);
    // The anchor followed the last Ctrl-click (row 1), as in Explorer.
    clickRow(a, 0, { toggle: false, range: true });
    expect(rows()).toEqual([0, 1]);
    clickRow(a, 3, { toggle: false, range: true });
    expect(rows()).toEqual([1, 2, 3]);
    // Ctrl+Shift adds the run to what was held.
    clickRow(a, 4, { toggle: false, range: false });
    clickRow(a, 1, { toggle: true, range: false });
    clickRow(a, 2, { toggle: true, range: true });
    expect(rows()).toEqual([1, 2, 4]);
    clickRow(a, 1, { toggle: true, range: false });
    clickRow(a, 2, { toggle: true, range: false });
    clickRow(a, 4, { toggle: true, range: false });
    expect(useTrackSelection.getState().owner).toBeNull();
  });

  it('another list starts over, and select all skips songs that cannot play', () => {
    clickRow(a, 1, { toggle: false, range: false });
    const b = list('b', ['x', 'y']);
    clickRow(b, 0, { toggle: true, range: false });
    expect(useTrackSelection.getState().owner).toBe('b');
    expect(rows()).toEqual([0]);
    selectAllRows({ ...a, tracks: [track('p'), track('q', { unavailable: 'missing' }), track('r')] });
    expect(rows()).toEqual([0, 2]);
    expect(selectedTracks().map((t) => t.videoId)).toEqual(['p', 'r']);
  });

  it('keeps rows when more load and drops rows that moved; fills in the album art', () => {
    const album = list('al', ['s0', 's1', 's2'], { fallbackArtwork: 'cover.jpg', fallbackArtists: [{ name: 'Band', id: null }] });
    clickRow(album, 0, { toggle: false, range: false });
    clickRow(album, 2, { toggle: true, range: false });
    expect(selectedTracks()[0]).toMatchObject({ thumbnail: 'cover.jpg', artists: [{ name: 'Band' }] });
    syncSelection({ ...album, tracks: [...album.tracks, track('s3')] });
    expect(rows()).toEqual([0, 2]);
    syncSelection({ ...album, tracks: [album.tracks[1]!, album.tracks[2]!] });
    expect(useTrackSelection.getState().owner).toBeNull();
  });
});
