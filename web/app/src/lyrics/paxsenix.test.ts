// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paxSenix, paxSenixMusixmatch } from './providers';
import { setPaxSenixKey } from './settings';

const query = { videoId: 'v', title: 'Sing Along', artist: 'Someone', durationMs: 200_000, album: null, isrc: null };
const ttml =
  '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word"><body><div>' +
  '<p begin="1.000" end="2.000"><span begin="1.000" end="1.400">sing </span><span begin="1.400" end="2.000">along</span></p>' +
  '</div></body></tt>';

function answer(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string | URL, _init?: RequestInit) => {
    const hit = Object.entries(routes).find(([prefix]) => String(url).startsWith(prefix));
    return hit ? new Response(JSON.stringify(hit[1])) : new Response('', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setPaxSenixKey('');
});

describe('PaxSenix', () => {
  it('finds the Apple id by search and keeps word timing', async () => {
    answer({
      'https://itunes.apple.com/search': {
        results: [
          { trackId: 1, trackName: 'Other Song', artistName: 'Nobody', trackTimeMillis: 90_000 },
          { trackId: 42, trackName: 'Sing Along', artistName: 'Someone', trackTimeMillis: 200_500 },
        ],
      },
      'https://lyrics.paxsenix.org/apple-music/lyrics?id=42': { content: ttml },
    });
    const parsed = await paxSenix(query);
    expect(parsed?.lines[0]?.text).toBe('sing along');
    expect(parsed?.lines[0]?.words).toHaveLength(2);
  });

  it('gives up on a search with no close match', async () => {
    answer({ 'https://itunes.apple.com/search': { results: [{ trackId: 1, trackName: 'Elsewhere', artistName: 'Nobody' }] } });
    expect(await paxSenix(query)).toBeNull();
  });

  it('asks the Musixmatch route only with a key, sent as a bearer token', async () => {
    const fetchMock = answer({ 'https://api.paxsenix.org/lyrics/musixmatch': { lyrics: '[00:01.00]sing along' } });
    expect(await paxSenixMusixmatch(query)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    setPaxSenixKey('Bearer  secret ');
    const parsed = await paxSenixMusixmatch(query);
    expect(parsed?.lines[0]?.text).toBe('sing along');
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
  });
});
