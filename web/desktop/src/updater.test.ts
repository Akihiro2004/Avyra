import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, dialog: {}, net: {}, Notification: {}, shell: {} }));
(globalThis as { __UPDATE_API_URL__?: string }).__UPDATE_API_URL__ = '';

const { installerPattern, isNewer, listUrl, newestInstaller, pickInstaller, stillInstalling } = await import('./updater');
// Explicit, so the Windows cases also pass on the Mac CI runner (the default is this machine's).
const win = installerPattern('win32', 'x64');

const digest = `sha256:${'ab'.repeat(32)}`;
const release = (tag: string, assets: object[]) => ({ tag_name: tag, html_url: 'https://example.com/r', assets });
const setup = { name: 'Avyra-Setup-1.1.7.exe', browser_download_url: 'https://example.com/s.exe', digest };

describe('updater', () => {
  it('steps aside only for the old app opened while its update installs', () => {
    const now = 1_000_000;
    expect(stillInstalling({ version: '1.1.14', at: now - 10_000 }, '1.1.13', now)).toBe('1.1.14');
    // The new app the installer opens, a stale note, and no note at all start normally.
    expect(stillInstalling({ version: '1.1.14', at: now - 10_000 }, '1.1.14', now)).toBeNull();
    expect(stillInstalling({ version: '1.1.14', at: now - 4 * 60_000 }, '1.1.13', now)).toBeNull();
    expect(stillInstalling(null, '1.1.13', now)).toBeNull();
    expect(stillInstalling({ version: '1.1.14' }, '1.1.13', now)).toBeNull();
  });

  it('compares versions numerically', () => {
    expect(isNewer('v1.1.10', '1.1.9')).toBe(true);
    expect(isNewer('1.1.6', '1.1.6')).toBe(false);
    expect(isNewer('v1.2', '1.1.9')).toBe(true);
    expect(isNewer('v1.1.5', '1.1.6')).toBe(false);
    expect(isNewer('nightly', '1.1.6')).toBe(false);
  });

  it('picks only a newer installer that GitHub gave a checksum for', () => {
    expect(pickInstaller(release('v1.1.7', [setup]), '1.1.6', win)).toMatchObject({ version: '1.1.7', sha256: 'ab'.repeat(32) });
    expect(pickInstaller(release('v1.1.6', [setup]), '1.1.6', win)).toBeNull();
    expect(pickInstaller(release('v1.1.7', [{ ...setup, digest: null }]), '1.1.6', win)).toBeNull();
    expect(pickInstaller(release('v1.1.7', [{ ...setup, name: 'app-prod-release.apk' }]), '1.1.6', win)).toBeNull();
  });

  it('takes the newest release that has its own installer, skipping phone-only ones', () => {
    const phoneOnly = release('v1.1.9', [{ name: 'Avyra-v1.1.9.apk', browser_download_url: 'https://example.com/a.apk', digest }]);
    const desktop = release('v1.1.8', [{ ...setup, name: 'Avyra-Setup-1.1.8.exe' }]);
    expect(newestInstaller([phoneOnly, desktop], '1.1.7', win)).toMatchObject({ version: '1.1.8' });
    expect(newestInstaller([phoneOnly], '1.1.7', win)).toBeNull();
    expect(newestInstaller([{ ...release('v1.2.0', [setup]), draft: true }, desktop], '1.1.7', win)).toMatchObject({ version: '1.1.8' });
    expect(newestInstaller([{ ...release('v1.2.0', [setup]), prerelease: true }], '1.1.7', win)).toBeNull();
    // A single release object (a custom endpoint) still works.
    expect(newestInstaller(desktop, '1.1.7', win)).toMatchObject({ version: '1.1.8' });
  });

  it('picks the DMG for this Mac’s chip, and nothing on Linux', () => {
    const dmg = (arch: string) => ({ name: `Avyra-Setup-1.1.12-mac-${arch}.dmg`, browser_download_url: `https://example.com/${arch}.dmg`, digest });
    const all = release('v1.1.12', [{ ...setup, name: 'Avyra-Setup-1.1.12.exe' }, dmg('arm64'), dmg('x64')]);
    expect(pickInstaller(all, '1.1.11', installerPattern('darwin', 'arm64'))).toMatchObject({ name: 'Avyra-Setup-1.1.12-mac-arm64.dmg' });
    expect(pickInstaller(all, '1.1.11', installerPattern('darwin', 'x64'))).toMatchObject({ name: 'Avyra-Setup-1.1.12-mac-x64.dmg' });
    expect(pickInstaller(all, '1.1.11', installerPattern('win32', 'x64'))).toMatchObject({ name: 'Avyra-Setup-1.1.12.exe' });
    // A release from before the Mac builds: nothing for a Mac, still the Windows setup for Windows.
    const windowsOnly = release('v1.1.12', [{ ...setup, name: 'Avyra-Setup-1.1.12.exe' }]);
    expect(newestInstaller(windowsOnly, '1.1.11', installerPattern('darwin', 'arm64'))).toBeNull();
    expect(installerPattern('linux', 'x64')).toBeNull();
    expect(pickInstaller(all, '1.1.11', null)).toBeNull();
  });

  it('reads the release list instead of only the latest one', () => {
    expect(listUrl('https://api.github.com/repos/a/b/releases/latest')).toBe('https://api.github.com/repos/a/b/releases?per_page=20');
    expect(listUrl('https://example.com/feed.json')).toBe('https://example.com/feed.json');
  });
});
