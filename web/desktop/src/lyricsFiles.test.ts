import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, protocol: {}, session: {}, shell: {} }));

const { decodeLyrics, syltToLrc } = await import('./lyricsFiles');

describe('lyrics files', () => {
  it('reads UTF-8, UTF-16 with a BOM, and old Windows-1252 files', () => {
    expect(decodeLyrics(new TextEncoder().encode('﻿[00:01.00]Céline'))).toBe('[00:01.00]Céline');
    const utf16 = new Uint8Array([0xff, 0xfe, ...Array.from('Hé').flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeLyrics(utf16)).toBe('Hé');
    expect(decodeLyrics(new Uint8Array([0x43, 0xe9, 0x6c]))).toBe('Cél');
  });

  it('writes a synced lyrics frame as LRC', () => {
    expect(syltToLrc([{ text: 'For all those times', timestamp: 4780 }, { text: 'untimed' }, { text: 'You stood by me', timestamp: 65_120 }])).toBe(
      '[00:04.78]For all those times\n[01:05.12]You stood by me',
    );
    expect(syltToLrc([{ text: 'no time' }])).toBeNull();
  });
});
