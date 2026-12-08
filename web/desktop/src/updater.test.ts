import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, dialog: {}, net: {} }));
(globalThis as { __UPDATE_API_URL__?: string }).__UPDATE_API_URL__ = '';

const { isNewer, listUrl, newestInstaller, pickInstaller } = await import('./updater');

const digest = `sha256:${'ab'.repeat(32)}`;
const release = (tag: string, assets: object[]) => ({ tag_name: tag, html_url: 'https://example.com/r', assets });
const setup = { name: 'Avyra-Setup-1.1.7.exe', browser_download_url: 'https://example.com/s.exe', digest };

describe('updater', () => {
  it('compares versions numerically', () => {
    expect(isNewer('v1.1.10', '1.1.9')).toBe(true);
    expect(isNewer('1.1.6', '1.1.6')).toBe(false);
    expect(isNewer('v1.2', '1.1.9')).toBe(true);
    expect(isNewer('v1.1.5', '1.1.6')).toBe(false);
    expect(isNewer('nightly', '1.1.6')).toBe(false);
  });

  it('picks only a newer installer that GitHub gave a checksum for', () => {
    expect(pickInstaller(release('v1.1.7', [setup]), '1.1.6')).toMatchObject({ version: '1.1.7', sha256: 'ab'.repeat(32) });
    expect(pickInstaller(release('v1.1.6', [setup]), '1.1.6')).toBeNull();
    expect(pickInstaller(release('v1.1.7', [{ ...setup, digest: null }]), '1.1.6')).toBeNull();
    expect(pickInstaller(release('v1.1.7', [{ ...setup, name: 'app-prod-release.apk' }]), '1.1.6')).toBeNull();
  });

  it('takes the newest release that has its own installer, skipping phone-only ones', () => {
    const phoneOnly = release('v1.1.9', [{ name: 'Avyra-v1.1.9.apk', browser_download_url: 'https://example.com/a.apk', digest }]);
    const desktop = release('v1.1.8', [{ ...setup, name: 'Avyra-Setup-1.1.8.exe' }]);
    expect(newestInstaller([phoneOnly, desktop], '1.1.7')).toMatchObject({ version: '1.1.8' });
    expect(newestInstaller([phoneOnly], '1.1.7')).toBeNull();
    expect(newestInstaller([{ ...release('v1.2.0', [setup]), draft: true }, desktop], '1.1.7')).toMatchObject({ version: '1.1.8' });
    expect(newestInstaller([{ ...release('v1.2.0', [setup]), prerelease: true }], '1.1.7')).toBeNull();
    // A single release object (a custom endpoint) still works.
    expect(newestInstaller(desktop, '1.1.7')).toMatchObject({ version: '1.1.8' });
  });

  it('reads the release list instead of only the latest one', () => {
    expect(listUrl('https://api.github.com/repos/a/b/releases/latest')).toBe('https://api.github.com/repos/a/b/releases?per_page=20');
    expect(listUrl('https://example.com/feed.json')).toBe('https://example.com/feed.json');
  });
});
