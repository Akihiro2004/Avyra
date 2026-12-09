import { CircleCheck, Download, ExternalLink, RefreshCw, RotateCw, TriangleAlert } from 'lucide-react';
import { desktop } from '@/desktop';
import { PageHeader } from '@/components/PageHeader';
import { checkForUpdates, installUpdate, useAppUpdate } from '@/state/appUpdate';
import { settingsUi } from './settingsStyles';

const button =
  'inline-flex h-8 items-center gap-1.5 rounded-pill bg-quaternary px-3.5 type-callout-emphasized text-primary transition-colors duration-150 hover:bg-white/15 disabled:opacity-50';
const primary =
  'inline-flex h-8 items-center gap-1.5 rounded-pill bg-key px-3.5 type-callout-emphasized text-white transition-colors duration-150 hover:bg-key-rollover';

/** On a Mac the update is a DMG to drag into Applications (desktop/src/updater.ts). */
const mac = desktop?.platform === 'darwin';

/** Settings → Updates: the desktop app's version, and updating it from GitHub releases. */
export default function UpdatesSettingsPage() {
  const update = useAppUpdate();
  const status = update?.status ?? 'idle';
  const busy = status === 'checking' || status === 'downloading';
  const when = update?.checkedAt ? new Date(update.checkedAt).toLocaleString() : null;

  const [icon, title, detail] =
    !update?.supported
      ? [<Download size={18} />, 'Updates', 'Updates are checked in the installed Windows and Mac apps.']
      : status === 'checking'
        ? [<RefreshCw size={18} className="animate-spin" />, 'Checking for updates…', 'Asking GitHub for the latest release.']
        : status === 'downloading'
          ? [<Download size={18} />, `Downloading Avyra ${update.version}…`, `${Math.round((update.progress ?? 0) * 100)}% · checked against GitHub’s SHA-256 before it installs`]
          : status === 'ready'
            ? [
                <CircleCheck size={18} className="text-green" />,
                `Avyra ${update.version} is ready`,
                mac
                  ? 'Install opens it and quits Avyra. Drag Avyra to Applications and choose Replace.'
                  : 'Restart to install it now, or it installs when you next quit Avyra.',
              ]
            : status === 'error'
              ? [<TriangleAlert size={18} />, 'Couldn’t check for updates', update.error ?? 'Try again in a moment.']
              : status === 'latest'
                ? [<CircleCheck size={18} className="text-green" />, 'Avyra is up to date', when ? `Checked ${when}` : '']
                : [<Download size={18} />, 'Updates', 'Avyra checks for updates by itself every few hours.'];

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Updates" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <div className={`${settingsUi.row} gap-4`}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              {icon}
            </span>
            <span className={settingsUi.rowText}>
              <span>{title}</span>
              {detail && <span className={settingsUi.rowDetail}>{detail}</span>}
            </span>
            {update?.supported &&
              (status === 'ready' ? (
                <button type="button" className={primary} onClick={() => void installUpdate()}>
                  <RotateCw size={14} /> {mac ? 'Install' : 'Restart'}
                </button>
              ) : (
                <button type="button" className={button} disabled={busy} onClick={() => void checkForUpdates()}>
                  Check now
                </button>
              ))}
          </div>
          {status === 'downloading' && (
            <div className="mx-4 mb-3 h-1.5 overflow-hidden rounded-pill bg-quaternary" role="progressbar" aria-valuenow={Math.round((update?.progress ?? 0) * 100)}>
              <div className="h-full rounded-pill bg-key transition-[width] duration-300" style={{ width: `${(update?.progress ?? 0) * 100}%` }} />
            </div>
          )}
          <div className={`${settingsUi.row} gap-4`}>
            <span className={settingsUi.rowText}>
              <span>Version</span>
            </span>
            <span className={settingsUi.value}>{update?.current ?? '…'}</span>
          </div>
          {update?.notesUrl && (
            <a href={update.notesUrl} target="_blank" rel="noreferrer" className={`${settingsUi.row} gap-4 text-key`}>
              <span className="flex-1">What’s new in {update.version}</span>
              <ExternalLink size={15} />
            </a>
          )}
        </section>
        <p className={settingsUi.footer}>
          Updates come from Avyra’s GitHub releases, the same ones the phone app uses. Each installer is checked against the
          SHA-256 GitHub publishes for it, and is never run if it doesn’t match.
        </p>
      </div>
    </div>
  );
}
