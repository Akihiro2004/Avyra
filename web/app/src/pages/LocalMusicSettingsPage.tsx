import { useEffect } from 'react';
import { Folder, FolderPlus, Library, RefreshCw, X } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { config } from '@/config';
import { addMusicFolder, loadLocalMusic, removeMusicFolder, rescanLocalMusic, useLocalMusic } from '@/playback/localMusic';
import { settingsUi } from './settingsStyles';

/** Local Music: which folders Avyra reads your own music from (desktop app). */
export default function LocalMusicSettingsPage() {
  const library = useLocalMusic((s) => s.library);
  const busy = useLocalMusic((s) => s.busy);
  useEffect(loadLocalMusic, []);

  if (!config.desktop) {
    return (
      <div className={settingsUi.centered}>
        <PageHeader title="Local Music" back fallback="/settings" />
        <div className={settingsUi.body}>
          <p className={settingsUi.footer}>Playing your own music files is part of the Avyra desktop app.</p>
        </div>
      </div>
    );
  }

  const count = library?.tracks.length ?? 0;
  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Local Music" back fallback="/settings" />
      <div className={settingsUi.body}>
        <h2 className={settingsUi.sectionHeaderFirst}>Music Folders</h2>
        <section className={settingsUi.group}>
          {library?.folders.map((folder) => (
            <div key={folder} className={`${settingsUi.row} gap-4`}>
              <span className={settingsUi.rowIcon} aria-hidden="true">
                <Folder size={18} />
              </span>
              <span className="min-w-0 flex-1 truncate" title={folder}>
                {folder}
              </span>
              <button
                type="button"
                aria-label={`Stop reading ${folder}`}
                title="Remove"
                disabled={busy}
                className="grid size-7 place-items-center rounded-full text-secondary hover:bg-white/10 hover:text-primary"
                onClick={() => void removeMusicFolder(folder)}
              >
                <X size={16} />
              </button>
            </div>
          ))}
          <button type="button" className={`${settingsUi.row} w-full gap-4 text-key`} disabled={busy} onClick={() => void addMusicFolder()}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <FolderPlus size={18} />
            </span>
            <span className="flex-1 text-left">Add a folder…</span>
          </button>
        </section>
        <p className={settingsUi.footer}>
          Avyra reads MP3, FLAC, M4A/AAC/ALAC, Ogg/Opus, WebM and WAV files in these folders and their subfolders, with their
          tags and cover art. Your files are never moved or changed.
        </p>

        <h2 className={settingsUi.sectionHeader}>Library</h2>
        <section className={settingsUi.group}>
          <Link to="/local" className={`${settingsUi.row} gap-4`}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <Library size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span>Local Music</span>
              <span className={settingsUi.rowDetail}>
                {library ? `${count} ${count === 1 ? 'song' : 'songs'}` : '…'}
                {library?.scannedAt ? ` · scanned ${new Date(library.scannedAt).toLocaleString()}` : ''}
              </span>
            </span>
          </Link>
          <button type="button" className={`${settingsUi.row} w-full gap-4 text-key`} disabled={busy} onClick={() => void rescanLocalMusic()}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <RefreshCw size={18} className={busy ? 'animate-spin' : ''} />
            </span>
            <span className="flex-1 text-left">{busy ? 'Scanning…' : 'Rescan now'}</span>
          </button>
        </section>
      </div>
    </div>
  );
}
