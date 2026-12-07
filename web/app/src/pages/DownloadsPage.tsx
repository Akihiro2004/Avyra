import { FolderOpen } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import type { Track } from '@/data/music/types';
import { desktop, type DownloadEntry } from '@/desktop';
import { useLocalAudio } from '@/playback/localAudio';
import { formatBytes } from './StorageSettingsPage';
import { seeAllTracks } from './pageStyles';

/** A download saved before its track was recorded: named from its file. */
function trackOf(entry: DownloadEntry): Track {
  if (entry.track) return { ...entry.track, videoId: entry.videoId };
  const name = entry.file.replace(/\.[^.]+$/, '');
  const [artist, title] = name.includes(' - ') ? name.split(/ - (.*)/s) : ['', name];
  return {
    videoId: entry.videoId,
    title: title || name,
    artists: artist ? [{ name: artist, id: null }] : [],
    album: null,
    durationSec: null,
    explicit: false,
    thumbnail: null,
    index: null,
    plays: null,
  } as Track;
}

/** Songs downloaded to this computer: they play offline (desktop app). */
export default function DownloadsPage() {
  const list = useLocalAudio((s) => s.downloadList);
  const total = list.reduce((sum, e) => sum + e.bytes, 0);
  return (
    <>
      <PageHeader title="Downloads" />
      <div className="mx-(--body-gutter) -mt-2 mb-4 flex items-center gap-3 type-callout text-secondary">
        <span>
          {list.length} {list.length === 1 ? 'song' : 'songs'} · {formatBytes(total)} · plays offline
        </span>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-pill bg-quinary px-3 type-callout-emphasized text-primary transition-colors duration-150 hover:bg-quaternary"
          onClick={() => void desktop?.downloads?.reveal(null)}
        >
          <FolderOpen size={14} /> Open folder
        </button>
      </div>
      {list.length === 0 ? (
        <EmptyState title="No downloads yet" detail="Choose Download in a song’s ⋯ menu to keep it on this computer." />
      ) : (
        <div className={seeAllTracks}>
          <TrackList tracks={list.map(trackOf)} variant="playlist" source={{ title: 'Downloads', type: 'library', id: 'downloads' }} />
        </div>
      )}
    </>
  );
}
