import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, shell: {} }));

const { guessFromName, localKey } = await import('./localLibrary');

describe('local music', () => {
  it('names untagged files from their file name', () => {
    expect(guessFromName('C:/Music/01 - Mocca - Happy!.mp3')).toEqual({ artist: 'Mocca', title: 'Happy!' });
    expect(guessFromName('C:/Music/03. Dawn_Blue.flac')).toEqual({ artist: null, title: 'Dawn Blue' });
  });

  it('keeps a song’s id across rescans and path spellings', () => {
    expect(localKey('C:\Music\a.mp3')).toBe(localKey('c:\music\A.MP3'));
    expect(localKey('C:\Music\a.mp3')).toMatch(/^src:local::[0-9a-f]{20}$/);
  });
});
