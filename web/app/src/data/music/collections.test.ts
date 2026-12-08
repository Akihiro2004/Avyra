import { describe, expect, it } from 'vitest';
import {
  addToLocalPlaylist,
  createLocalPlaylist,
  localPlaylistItems,
  localPlaylistPage,
  removeFromLocalPlaylist,
  useCollections,
  withLocalPlaylists,
} from './collections';
import type { MusicItem, Track } from './types';

const track = (videoId: string, extra: Partial<Track> = {}): Track => ({
  videoId,
  title: videoId,
  artists: [],
  album: null,
  durationSec: 60,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
  ...extra,
});

describe('playlists on this computer', () => {
  it('mixes Local Music files with YouTube songs, skips duplicates, removes by row', async () => {
    const id = createLocalPlaylist('  Mix ', '', [track('yt1', { removal: { playlistId: 'PLx', setVideoId: 's' } }), track('src:local::a'), track('yt1')]);
    expect(addToLocalPlaylist(id, [track('yt1'), track('yt2'), track('gone', { unavailable: 'missing' })])).toBe(1);

    const page = await localPlaylistPage(id);
    expect(page.title).toBe('Mix');
    expect(page.tracks.map((t) => t.videoId)).toEqual(['yt1', 'src:local::a', 'yt2']);
    // YouTube's row data never rides along; each row names its own entry instead.
    expect(page.tracks[0]!.removal).toEqual({ playlistId: id, setVideoId: expect.any(String) });
    expect(page.meta).toBe('3 songs • 3 min');

    removeFromLocalPlaylist(id, [page.tracks[1]!.removal!.setVideoId]);
    expect((await localPlaylistPage(id)).tracks.map((t) => t.videoId)).toEqual(['yt1', 'yt2']);
  });

  it('sit after Liked Music in the one playlist list', () => {
    const yt = (id: string) => ({ kind: 'playlist', id, title: id }) as MusicItem;
    const local = localPlaylistItems(useCollections.getState().playlists);
    expect(withLocalPlaylists([yt('VLLM'), yt('VLPL1')], local).map((i) => i.id)).toEqual(['VLLM', ...local.map((i) => i.id), 'VLPL1']);
    expect(withLocalPlaylists([yt('VLPL1')], local).map((i) => i.id)).toEqual([...local.map((i) => i.id), 'VLPL1']);
  });
});
