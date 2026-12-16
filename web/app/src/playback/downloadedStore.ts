import { localStream, useLocalAudio } from '@/playback/localAudio';

/**
 * Avyra: what upstream BitChord's downloaded-files store answered, from Avyra's
 * own kept songs (playback/localAudio.ts, web/desktop/src/downloads.ts).
 */

/**
 * Whether [videoId] is downloaded or in Local Music. The song cache doesn't count:
 * a cached copy may be the music video's audio, and Music Only must still convert it.
 */
export function hasLocalDownload(videoId: string): boolean {
  const { downloads, library } = useLocalAudio.getState();
  return videoId in downloads || videoId in library;
}

/** The kept copy of [videoId] (download, Local Music or song cache), for reading its bytes (Automix analysis), or null. */
export async function resolveLocalDownload(videoId: string): Promise<{ url: string; ext: string } | null> {
  const stream = localStream(videoId, null);
  if (!stream) return null;
  const { library, downloads, cached } = useLocalAudio.getState();
  return { url: stream.url, ext: library[videoId] ?? downloads[videoId] ?? cached[videoId] ?? 'm4a' };
}
