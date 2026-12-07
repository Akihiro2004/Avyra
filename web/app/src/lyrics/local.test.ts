import { describe, expect, it } from 'vitest';
import { clampOffset, formatOffset, parseLocal } from './local';
import { lrcOffsetMs, parseProvider, shiftLines } from './parse';
import { line } from './model';

describe('lyrics from this computer', () => {
  it('honours an LRC [offset:]: + shows the lyrics sooner', () => {
    const lrc = '[ar: Celine Dion]\n[offset:+500]\n[00:04.78]For all those times\n[00:09.00]You stood by me';
    expect(lrcOffsetMs(lrc)).toBe(500);
    const lines = parseProvider(lrc)!.lines.filter((l) => l.text);
    expect(lines.map((l) => l.timeMs)).toEqual([4280, 8500]);
    expect(parseProvider('[offset:-250]\n[00:01.00]Late')!.lines.find((l) => l.text)!.timeMs).toBe(1250);
  });

  it('shifts words, syllables and backing vocals with the line, never before 0', () => {
    const shifted = shiftLines(
      [
        line(1000, 'Hi there', {
          words: [{ startMs: 1000, endMs: 1400, text: 'Hi', syllables: [{ startMs: 1000, endMs: 1400, startChar: 0, endChar: 2 }] }],
          background: line(1200, 'oh'),
        }),
      ],
      -1100,
    );
    expect(shifted[0]!.timeMs).toBe(0);
    expect(shifted[0]!.words[0]!.endMs).toBe(300);
    expect(shifted[0]!.words[0]!.syllables[0]!.endMs).toBe(300);
    expect(shifted[0]!.background!.timeMs).toBe(100);
  });

  it('reads a file’s plain words, even ones a provider filter would turn away', () => {
    const parsed = parseLocal('[ti: Song]\nTrial and error\nWe try again');
    expect(parsed!.lines.map((l) => l.text)).toEqual(['Trial and error', 'We try again']);
    expect(parsed!.lines.every((l) => l.timeMs === 0)).toBe(true);
  });

  it('formats and bounds the sync offset', () => {
    expect(formatOffset(300)).toBe('+0.3 s');
    expect(formatOffset(-1200)).toBe('−1.2 s');
    expect(formatOffset(0)).toBe('0.0 s');
    expect(clampOffset(99_999)).toBe(10_000);
    expect(clampOffset(-104)).toBe(-100);
  });
});
