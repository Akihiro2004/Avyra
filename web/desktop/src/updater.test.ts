import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, dialog: {}, net: {} }));
(globalThis as { __UPDATE_API_URL__?: string }).__UPDATE_API_URL__ = '';

const { isNewer, pickInstaller } = await import('./updater');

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
});
