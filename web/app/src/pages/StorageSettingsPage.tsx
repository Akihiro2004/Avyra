import { useCallback, useEffect, useState } from 'react';
import { Download, HardDrive, Image, Music } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Select } from '@/components/Select';
import { desktop, type CacheStats } from '@/desktop';
import { refreshLocalAudio, useLocalAudio } from '@/playback/localAudio';
import { toast } from '@/state/toast';
import { settingsUi } from './settingsStyles';

const GB = 1024 * 1024 * 1024;
const LIMITS = [
  { value: 0, label: 'Off' },
  { value: GB / 2, label: '512 MB' },
  { value: GB, label: '1 GB' },
  { value: 2 * GB, label: '2 GB' },
  { value: 5 * GB, label: '5 GB' },
  { value: 10 * GB, label: '10 GB' },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < GB) return `${(bytes / 1024 / 1024).toFixed(bytes < 100 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / GB).toFixed(2)} GB`;
}

function ActionRow({ icon, title, detail, action, onClick }: { icon: React.ReactNode; title: string; detail: string; action: string; onClick: () => void }) {
  return (
    <div className={`${settingsUi.row} gap-4`}>
      <span className={settingsUi.rowIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={settingsUi.rowText}>
        <span>{title}</span>
        <span className={settingsUi.rowDetail}>{detail}</span>
      </span>
      <button type="button" className="rounded-pill bg-quaternary px-3 py-1 type-callout text-key hover:bg-white/10" onClick={onClick}>
        {action}
      </button>
    </div>
  );
}

/** Storage: the song cache, the image cache and downloads, as on the phone's Storage page. */
export default function StorageSettingsPage() {
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [images, setImages] = useState<number | null>(null);
  const downloads = useLocalAudio((s) => s.downloadList);
  const refresh = useCallback(async () => {
    setStats((await desktop?.cache?.stats()) ?? null);
    setImages((await desktop?.cache?.imageSize()) ?? null);
  }, []);
  useEffect(() => void refresh(), [refresh]);

  if (!desktop?.cache) {
    return (
      <div className={settingsUi.centered}>
        <PageHeader title="Storage" back fallback="/settings" />
        <div className={settingsUi.body}>
          <p className={settingsUi.footer}>The song cache and offline downloads are part of the Avyra desktop app.</p>
        </div>
      </div>
    );
  }

  const cache = desktop.cache;
  const downloadBytes = downloads.reduce((sum, e) => sum + e.bytes, 0);
  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Storage" back fallback="/settings" />
      <div className={settingsUi.body}>
        <h2 className={settingsUi.sectionHeaderFirst}>Song Cache</h2>
        <section className={settingsUi.group}>
          <label className={settingsUi.controlRow}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <HardDrive size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span>Song cache limit</span>
              <span className={settingsUi.rowDetail}>
                {stats ? `${formatBytes(stats.bytes)} used · ${stats.count} ${stats.count === 1 ? 'song' : 'songs'}` : '…'}
              </span>
            </span>
            <Select<number>
              label="Song cache limit"
              value={LIMITS.some((l) => l.value === stats?.limit) ? stats!.limit : GB}
              options={LIMITS}
              onChange={(limit) =>
                void cache.setLimit(limit).then((next) => {
                  setStats(next);
                  void refreshLocalAudio();
                })
              }
            />
          </label>
          <ActionRow
            icon={<Music size={18} />}
            title="Clear song cache"
            detail="Frees space used by songs kept from playing"
            action="Clear"
            onClick={() =>
              void cache.clear().then((next) => {
                setStats(next);
                void refreshLocalAudio();
                toast('Song cache cleared');
              })
            }
          />
        </section>
        <p className={settingsUi.footer}>
          Songs you play are kept here, so playing them again starts at once and works offline. The longest-unplayed go first
          when it’s full.
        </p>

        <h2 className={settingsUi.sectionHeader}>Images</h2>
        <section className={settingsUi.group}>
          <ActionRow
            icon={<Image size={18} />}
            title="Clear image cache"
            detail={images === null ? 'Frees space used by artwork' : `${formatBytes(images)} of artwork and pages`}
            action="Clear"
            onClick={() =>
              void cache.clearImages().then((size) => {
                setImages(size);
                toast('Image cache cleared');
              })
            }
          />
        </section>

        <h2 className={settingsUi.sectionHeader}>Downloads</h2>
        <section className={settingsUi.group}>
          <Link to="/downloads" className={`${settingsUi.row} gap-4`}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <Download size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span>Downloaded songs</span>
              <span className={settingsUi.rowDetail}>
                {downloads.length} {downloads.length === 1 ? 'song' : 'songs'} · {formatBytes(downloadBytes)}
              </span>
            </span>
          </Link>
        </section>
      </div>
    </div>
  );
}
