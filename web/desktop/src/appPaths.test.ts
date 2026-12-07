import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

// A PC where Windows can't give the Music folder (deleted, or redirected to a missing drive).
const temp = mkdtempSync(join(tmpdir(), 'avyra-paths-'));
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => {
      if (name === 'music') throw new Error("Failed to get 'music' path");
      return join(temp, name);
    },
  },
}));

const { appRoot, ensureAppFolders, systemPath } = await import('./appPaths');

describe('app folder', () => {
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it('falls back to Documents when there is no Music folder', () => {
    expect(systemPath('music')).toBeNull();
    expect(appRoot()).toBe(join(temp, 'documents', 'Avyra'));
    expect(ensureAppFolders()).toBe(appRoot());
  });
});
