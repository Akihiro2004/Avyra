// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { byMostPlayed, playScore } from './playlistPlays';

const DAY = 24 * 60 * 60 * 1000;

describe('playlist play order', () => {
  it('halves a score every two weeks and matches VL ids', () => {
    expect(playScore({ PL1: { score: 8, at: 0 } }, 'VLPL1', 14 * DAY)).toBeCloseTo(4);
  });

  it('puts recent heavy use first and keeps unplayed lists in order', () => {
    const now = 60 * DAY;
    const plays = { old: { score: 40, at: 0 }, recent: { score: 10, at: now - DAY } };
    const order = byMostPlayed([{ id: 'a' }, { id: 'old' }, { id: 'b' }, { id: 'recent' }], plays, now).map((p) => p.id);
    expect(order).toEqual(['recent', 'old', 'a', 'b']);
  });
});
