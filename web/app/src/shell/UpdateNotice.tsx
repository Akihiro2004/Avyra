import { useEffect, useState } from 'react';
import { desktop } from '@/desktop';
import { LogoMark } from '@/components/icons/LogoMark';
import { installUpdate, useAppUpdate } from '@/state/appUpdate';

/**
 * A small card under the window controls when a new Avyra is out: Update
 * restarts into it (once the download, already under way, has finished);
 * Later puts it away for this run, and the update installs on quit anyway.
 */
/** A Mac update opens its DMG and quits; Windows restarts into it (desktop/src/updater.ts). */
const mac = desktop?.platform === 'darwin';

export function UpdateNotice() {
  const update = useAppUpdate();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [wanted, setWanted] = useState(false);
  const version = update?.version ?? null;
  const status = update?.status;
  const shown = !!update?.supported && !!version && dismissed !== version && (status === 'downloading' || status === 'ready');

  // Update pressed mid-download: restart the moment it's ready.
  useEffect(() => {
    if (wanted && status === 'ready') void installUpdate();
  }, [wanted, status]);

  if (!shown) return null;
  const percent = Math.round((update?.progress ?? 0) * 100);
  const detail = wanted
    ? status === 'ready'
      ? mac
        ? 'Opening the installer…'
        : 'Restarting…'
      : `Getting it ready… ${percent}%`
    : 'A new version is ready to install.';

  return (
    <div className="pointer-events-none fixed top-12 right-3 z-(--z-modal) flex justify-end" role="status" aria-live="polite">
      <div className="pointer-events-auto flex w-[300px] max-w-[calc(100vw-24px)] animate-zoom flex-col gap-3 rounded-[18px] bg-[rgba(30,30,34,0.92)] p-3.5 text-white shadow-glass ring-1 ring-white/10 [backdrop-filter:blur(20px)_saturate(180%)]">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/10">
            <LogoMark size={18} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate type-callout-emphasized">Avyra {version} is available</span>
            <span className="truncate type-callout-medium text-white/60">{detail}</span>
          </span>
        </div>
        {wanted && status === 'downloading' ? (
          <div className="h-1 overflow-hidden rounded-pill bg-white/12" role="progressbar" aria-valuenow={percent}>
            <div className="h-full rounded-pill bg-key transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded-pill bg-white/10 px-3.5 py-1.5 type-callout-emphasized text-white transition-colors duration-150 hover:bg-white/18"
              onClick={() => setDismissed(version)}
            >
              Later
            </button>
            <button
              type="button"
              className="rounded-pill bg-key px-3.5 py-1.5 type-callout-emphasized text-white transition-colors duration-150 hover:bg-key-rollover"
              onClick={() => (status === 'ready' ? void installUpdate() : setWanted(true))}
            >
              Update
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
