// Avyra: updates from the project's GitHub releases, the same channel and the
// same check the phone uses (AppUpdateChecker.kt). The latest release is read
// from GitHub's API; its Windows installer is downloaded, checked against the
// SHA-256 GitHub publishes for that asset, and then installed silently, either
// now with a relaunch or when the app next quits.
//
// On macOS the same check finds the DMG for this Mac's chip
// (Avyra-Setup-<version>-mac-<arm64|x64>.dmg) and verifies it the same way;
// installing opens it and quits Avyra, and the person drags it to Applications.
// An app that isn't signed with an Apple Developer ID can't replace itself.
// Linux packages don't update this way.

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, dialog, net, Notification, shell, type WebContents } from 'electron';

declare const __UPDATE_API_URL__: string;

const API_URL = __UPDATE_API_URL__ || 'https://api.github.com/repos/Akihiro2004/Avyra/releases/latest';
/**
 * The recent releases, not just "latest": a release only counts for this app
 * once it carries a Windows installer, so a phone-only release (or one whose
 * installer isn't uploaded yet) must not hide an older one that has it.
 */
export const listUrl = (url: string) => url.replace(/\/releases\/latest\/?$/, '/releases?per_page=20');
const FIRST_CHECK_MS = 5_000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

interface Release {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  html_url?: string;
  assets?: { name?: string; browser_download_url?: string; digest?: string | null; size?: number }[];
}

export interface Installer {
  version: string;
  url: string;
  sha256: string;
  name: string;
  pageUrl: string;
  size: number;
}

/** What the page's Settings → About shows (web/app/src/desktop.ts, UpdateState). */
export interface UpdateState {
  current: string;
  /** Updates are checked in the installed Windows and macOS apps. */
  supported: boolean;
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error';
  version: string | null;
  /** 0..1 while downloading. */
  progress: number | null;
  error: string | null;
  notesUrl: string | null;
  checkedAt: number | null;
}

let state: UpdateState | null = null;
let page: (() => WebContents | null) | null = null;

export function updateState(): UpdateState {
  state ??= {
    current: app.getVersion(),
    supported: installerPattern() !== null && app.isPackaged,
    status: 'idle',
    version: null,
    progress: null,
    error: null,
    notesUrl: null,
    checkedAt: null,
  };
  return state;
}

function setState(change: Partial<UpdateState>): void {
  state = { ...updateState(), ...change };
  const contents = page?.();
  if (contents && !contents.isDestroyed()) contents.send('avyra-update:state', state);
}

/** `v1.2.10` or `1.2.10` → [1, 2, 10]; null when it isn't a version. */
function parts(version: string): number[] | null {
  const match = version.trim().replace(/^v/i, '').match(/^(\d+(?:\.\d+)*)/);
  return match ? match[1]!.split('.').map(Number) : null;
}

/** Whether [tag] names a version after [current], compared numerically part by part. */
export function isNewer(tag: string, current: string): boolean {
  const a = parts(tag);
  const b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

const isMac = process.platform === 'darwin';

/**
 * This computer's installer, as the release names it: the Windows setup, or
 * the DMG for this Mac's chip (electron-builder.yml). Null where updates
 * aren't offered.
 */
export function installerPattern(platform: string = process.platform, arch: string = process.arch): RegExp | null {
  if (platform === 'win32') return /^Avyra-Setup-[\d.]+\.exe$/i;
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) return new RegExp(`^Avyra-Setup-[\\d.]+-mac-${arch}\\.dmg$`, 'i');
  return null;
}

/**
 * This computer's installer in a release, or null. Only one GitHub gave a
 * digest for: an installer that can't be checked is never run.
 */
export function pickInstaller(release: Release, current: string, pattern: RegExp | null = installerPattern()): Installer | null {
  const tag = release.tag_name ?? '';
  if (!pattern || !isNewer(tag, current)) return null;
  const asset = release.assets?.find((a) => pattern.test(a.name ?? ''));
  const sha256 = asset?.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1]?.toLowerCase();
  if (!asset?.browser_download_url || !asset.name || !sha256) return null;
  return {
    version: tag.replace(/^v/i, ''),
    url: asset.browser_download_url,
    sha256,
    name: asset.name,
    pageUrl: release.html_url ?? '',
    size: asset.size ?? 0,
  };
}

/** The newest published release that is newer than [current] and carries an installer; null otherwise. */
export function newestInstaller(
  releases: Release | Release[],
  current: string,
  pattern: RegExp | null = installerPattern(),
): Installer | null {
  let best: Installer | null = null;
  for (const release of Array.isArray(releases) ? releases : [releases]) {
    if (release.draft || release.prerelease) continue;
    const installer = pickInstaller(release, current, pattern);
    if (installer && (!best || isNewer(installer.version, best.version))) best = installer;
  }
  return best;
}

const updateDir = () => join(app.getPath('temp'), 'avyra-update');

function sha256Of(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** Downloads [installer], hashing it as it arrives; the file is kept only if the hash matches. */
async function download(installer: Installer): Promise<string> {
  const dir = updateDir();
  const file = join(dir, installer.name);
  // A verified download from an earlier check is reused.
  if (existsSync(file) && sha256Of(file) === installer.sha256) return file;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const response = await net.fetch(installer.url);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const hash = createHash('sha256');
  const out = createWriteStream(file);
  const reader = response.body.getReader();
  const total = Number(response.headers.get('content-length')) || installer.size;
  let read = 0;
  let shown = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      read += value.byteLength;
      // A step at a time, not every chunk: the page redraws on each.
      if (total && read / total - shown >= 0.01) {
        shown = read / total;
        setState({ progress: Math.min(1, shown) });
      }
      if (!out.write(value)) await new Promise<void>((resolve) => out.once('drain', () => resolve()));
    }
  } finally {
    await new Promise<void>((resolve) => out.end(() => resolve()));
  }
  if (hash.digest('hex') !== installer.sha256) {
    rmSync(file, { force: true });
    throw new Error('the download doesn’t match the checksum GitHub published');
  }
  return file;
}

let ready: { file: string; version: string } | null = null;
let checking = false;

/** Runs the installer detached. [relaunch] starts Avyra again once it's done. On macOS: opens the DMG. */
function install(file: string, relaunch: boolean): void {
  if (isMac) {
    void shell.openPath(file);
    return;
  }
  spawn(file, relaunch ? ['/S', '--force-run'] : ['/S'], { detached: true, stdio: 'ignore' }).unref();
}

/**
 * Windows installs silently, with nothing on screen for 20 seconds or so. Opened
 * again in that gap, the old Avyra offered the same update again and was then
 * closed by the installer, which read as an update that loops and fails. So the
 * install leaves this note, and an Avyra opened while it runs steps aside.
 */
const installingNote = () => join(updateDir(), 'installing.json');
const INSTALL_TAKES_MS = 3 * 60_000;

/** Whether [note] says an update past [current] started installing moments ago. */
export function stillInstalling(note: { version?: string; at?: number } | null, current: string, now = Date.now()): string | null {
  if (!note?.version || typeof note.at !== 'number') return null;
  return isNewer(note.version, current) && now - note.at >= 0 && now - note.at < INSTALL_TAKES_MS ? note.version : null;
}

/**
 * At launch, before any window: true when this is the old Avyra opened while
 * its update installs. Says so, and the caller quits; the installer opens the
 * new one when it's done.
 */
export async function openedMidInstall(): Promise<boolean> {
  if (isMac || !app.isPackaged) return false;
  let note = null;
  try {
    note = JSON.parse(readFileSync(installingNote(), 'utf8'));
  } catch {
    return false;
  }
  const version = stillInstalling(note, app.getVersion());
  if (!version) {
    rmSync(installingNote(), { force: true });
    return false;
  }
  await dialog.showMessageBox({
    type: 'info',
    title: 'Avyra update',
    message: `Avyra is updating to ${version}.`,
    detail: 'It opens by itself in a few seconds.',
    buttons: ['OK'],
    noLink: true,
  });
  return true;
}

/** Installs the downloaded update now and starts Avyra again. */
export function installNow(): boolean {
  if (!ready) return false;
  const { file, version } = ready;
  ready = null;
  // macOS: quit only once Finder has the DMG, or the open can be lost with the app.
  if (isMac) void shell.openPath(file).then(() => app.quit());
  else {
    try {
      writeFileSync(installingNote(), JSON.stringify({ version, at: Date.now() }));
    } catch {
      // Only the reopen guard is lost.
    }
    // The window goes away now and the new one takes a while: say what's happening.
    if (Notification.isSupported()) {
      new Notification({ title: `Updating Avyra to ${version}`, body: 'It opens by itself in a few seconds.', silent: true }).show();
    }
    install(file, true);
    app.quit();
  }
  return true;
}

async function askRestart(version: string): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Avyra update',
    message: `Avyra ${version} is ready to install.`,
    detail: isMac
      ? 'Install opens the new version and quits Avyra. Drag Avyra to Applications, choose Replace, then open it again.'
      : 'Restart now to update, or it installs the next time you quit Avyra.',
    buttons: [isMac ? 'Install' : 'Restart Now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response === 0) installNow();
}

/**
 * Checks once, downloading a newer installer. The page follows along
 * (setState); [dialogs] is the tray's "Check for Updates…", which answers
 * with the system's own dialogs instead.
 */
export async function checkForUpdates(dialogs = false): Promise<UpdateState> {
  if (!updateState().supported) {
    if (dialogs) await dialog.showMessageBox({ type: 'info', message: 'Updates are checked only in the installed Windows and Mac apps.' });
    return updateState();
  }
  if (checking) return updateState();
  checking = true;
  try {
    if (ready) {
      if (dialogs) await askRestart(ready.version);
      return updateState();
    }
    setState({ status: 'checking', error: null, progress: null });
    const response = await net.fetch(listUrl(API_URL), {
      headers: { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    const installer = newestInstaller((await response.json()) as Release | Release[], app.getVersion());
    if (!installer) {
      setState({ status: 'latest', checkedAt: Date.now() });
      if (dialogs) await dialog.showMessageBox({ type: 'info', message: `Avyra ${app.getVersion()} is the latest version.` });
      return updateState();
    }
    setState({ status: 'downloading', version: installer.version, notesUrl: installer.pageUrl || null, progress: 0 });
    const file = await download(installer);
    ready = { file, version: installer.version };
    setState({ status: 'ready', progress: 1, checkedAt: Date.now() });
    if (dialogs) await askRestart(installer.version);
  } catch (error) {
    console.warn('Avyra: update check failed', error);
    const message = error instanceof Error ? error.message : String(error);
    setState({ status: 'error', error: message, progress: null, checkedAt: Date.now() });
    if (dialogs) await dialog.showMessageBox({ type: 'warning', message: 'Couldn’t check for updates.', detail: message });
  } finally {
    checking = false;
  }
  return updateState();
}

/** Checks shortly after launch, then every hour (and whenever asked); a ready update installs on quit. */
export function startUpdater(contents: () => WebContents | null): void {
  page = contents;
  if (!updateState().supported) return;
  setTimeout(() => void checkForUpdates(), FIRST_CHECK_MS);
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS).unref();
  // Windows installs a ready update on the way out. A Mac update needs the person, so it waits for Install.
  app.on('will-quit', () => {
    if (ready && !isMac) install(ready.file, false);
  });
}
