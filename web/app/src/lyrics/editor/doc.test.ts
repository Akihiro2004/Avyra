import { describe, expect, it } from 'vitest';
import { parseProvider } from '../parse';
import { line } from '../model';
import {
  activeLine,
  docFromLines,
  formatStamp,
  nextTapLine,
  nextWord,
  parseDoc,
  parseStamp,
  serializeDoc,
  shiftLines,
  splitWords,
  stampLine,
  stampWord,
  toggleSub,
} from './doc';

describe('lyrics editor document', () => {
  it('round-trips plain, enhanced and ESLyric reference lines', () => {
    const lrc = [
      '[ti:Song]',
      '[00:01.00]Hello',
      '[00:01.00]你好',
      '[00:02.00]<00:02.00>Big <00:02.50>world<00:03.10>',
      '',
    ].join('\n');
    const doc = parseDoc(lrc);
    expect(doc.tags).toEqual([['ti', 'Song']]);
    expect(doc.lines.map((l) => l.sub)).toEqual([false, true, false]);
    expect(doc.lines[2]!.words!.map((w) => [w.t, w.text])).toEqual([
      [2000, 'Big '],
      [2500, 'world'],
    ]);
    expect(doc.lines[2]!.end).toBe(3100);
    expect(serializeDoc(doc)).toBe(lrc);
    // What the player reads back out of it.
    const played = parseProvider(serializeDoc(doc))!.lines.filter((l) => l.text);
    expect(played.find((l) => l.text === 'Big world')!.words.at(-1)!.endMs).toBe(3100);
  });

  it('expands repeats, bakes [offset:], keeps plain text unsynced in order', () => {
    const doc = parseDoc('[offset:+500]\n[00:10.00][00:30.00]Chorus\n[00:20.00]Verse');
    expect(doc.lines.map((l) => [l.t, l.text])).toEqual([
      [9500, 'Chorus'],
      [19500, 'Verse'],
      [29500, 'Chorus'],
    ]);
    const plain = parseDoc('One\n\nTwo\nThree');
    expect(plain.lines.map((l) => [l.t, l.text])).toEqual([
      [null, 'One'],
      [null, 'Two'],
      [null, 'Three'],
    ]);
    expect(serializeDoc(plain)).toBe('One\nTwo\nThree\n');
  });

  it('reads SRT captions', () => {
    const doc = parseDoc('1\n00:00:01,000 --> 00:00:02,500\n<i>Hi</i> there\n\n2\n00:00:06,000 --> 00:00:07,000\nAgain\n');
    expect(doc.lines.map((l) => [l.t, l.text])).toEqual([
      [1000, 'Hi there'],
      [2500, ''],
      [6000, 'Again'],
      [7000, ''],
    ]);
  });

  it('taps lines, carrying reference lines and word timing along', () => {
    let doc = parseDoc('[00:01.00]<00:01.00>A <00:01.50>b<00:02.00>\n[00:01.00]sub\nNext');
    doc = stampLine(doc, 0, 3000);
    expect(doc.lines[0]!.words!.map((w) => w.t)).toEqual([3000, 3500]);
    expect(doc.lines[0]!.end).toBe(4000);
    expect(doc.lines[1]!.t).toBe(3000);
    expect(nextTapLine(doc, 0)).toBe(2);
    doc = shiftLines(doc, [0], -5000);
    expect(doc.lines[0]!.t).toBe(0);
    expect(toggleSub(doc, 2).lines[2]!.t).toBe(0);
  });

  it('taps words, then the end; a re-tap clears what came after', () => {
    let doc = parseDoc('[00:01.00]one two');
    expect(nextWord(doc.lines[0]!)).toBe(0);
    doc = stampWord(doc, 0, 0, 1200);
    doc = stampWord(doc, 0, 1, 1800);
    expect(nextWord(doc.lines[0]!)).toBe(2);
    doc = stampWord(doc, 0, 2, 2400);
    expect(nextWord(doc.lines[0]!)).toBeNull();
    expect(doc.lines[0]!.t).toBe(1200);
    expect(serializeDoc(doc)).toBe('[00:01.20]<00:01.20>one <00:01.80>two<00:02.40>\n');
    doc = stampWord(doc, 0, 0, 2000);
    expect(doc.lines[0]!.words!.map((w) => w.t)).toEqual([2000, null]);
    expect(doc.lines[0]!.end).toBeNull();
  });

  it('splits Han, kana and Hangul per character', () => {
    expect(splitWords('愛して rock on').map((w) => w.text)).toEqual(['愛', 'し', 'て ', 'rock ', 'on']);
  });

  it('opens the player lines with the listener offset applied', () => {
    const doc = docFromLines([line(1000, 'Hi', { background: line(1500, 'oh') })], 200, true);
    expect(doc.lines[0]).toMatchObject({ t: 1200, text: 'Hi (oh)' });
    expect(docFromLines([line(0, 'a'), line(0, '')], 0, false).lines.map((l) => l.t)).toEqual([null]);
  });

  it('formats, parses and finds the active line', () => {
    expect(formatStamp(65_432)).toBe('01:05.43');
    expect(parseStamp('1:05.43')).toBe(65_430);
    expect(parseStamp('12.5')).toBe(12_500);
    expect(parseStamp('x')).toBeNull();
    const doc = parseDoc('[00:01.00]a\n[00:01.00]a2\n[00:03.00]b');
    expect([activeLine(doc, 500), activeLine(doc, 1500), activeLine(doc, 9000)]).toEqual([-1, 0, 2]);
  });
});
