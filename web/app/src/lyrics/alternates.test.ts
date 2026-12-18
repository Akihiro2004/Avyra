import { afterEach, describe, expect, it, vi } from 'vitest';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const freshStore = async () => {
  vi.resetModules();
  return (await import('./settings')).useLyricsAlternates;
};

describe('romanization and translation kept across songs', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('starts off, stays on after a relaunch, and turns off again', async () => {
    vi.stubGlobal('localStorage', memoryStorage());
    let store = await freshStore();
    expect(store.getState()).toMatchObject({ romanization: false, translation: false });

    store.getState().setRomanization(true);
    store.getState().setTranslation(true);
    store = await freshStore();
    expect(store.getState()).toMatchObject({ romanization: true, translation: true });

    store.getState().setTranslation(false);
    store = await freshStore();
    expect(store.getState()).toMatchObject({ romanization: true, translation: false });
  });

  it('reads a damaged or foreign value as off', async () => {
    const storage = memoryStorage();
    storage.setItem('avyra:lyrics-alternates', '{"romanization":"yes"');
    vi.stubGlobal('localStorage', storage);
    expect((await freshStore()).getState()).toMatchObject({ romanization: false, translation: false });
    storage.setItem('avyra:lyrics-alternates', '{"romanization":"yes","translation":1}');
    expect((await freshStore()).getState()).toMatchObject({ romanization: false, translation: false });
  });
});

describe('lyricsViewKey', () => {
  it('keeps one element while both are off, and a new one per sheet and choice while either is on', async () => {
    const { lyricsViewKey } = await import('./settings');
    expect(lyricsViewKey('<a/>', false, false)).toBe(lyricsViewKey('<b/>', false, false));
    expect(lyricsViewKey('<a/>', true, false)).not.toBe(lyricsViewKey('<b/>', true, false));
    expect(lyricsViewKey('<a/>', true, false)).not.toBe(lyricsViewKey('<a/>', true, true));
    expect(lyricsViewKey('<a/>', false, true)).not.toBe(lyricsViewKey('<a/>', true, false));
  });
});
