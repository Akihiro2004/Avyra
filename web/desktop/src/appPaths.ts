import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** Dev builds (launched with --dev) get their own folder, so they never clobber a release install's data. */
export const DEV = process.argv.includes('--dev');

/** The subfolders created inside it on first run. */
export const APP_SUBFOLDERS = ['cache', 'config', 'thumbnails', 'downloads', 'lyrics'] as const;

/** app.getPath, or null: Windows can fail to give one (a Music folder deleted, or redirected to a missing drive). */
export function systemPath(name: Parameters<typeof app.getPath>[0]): string | null {
  try {
    return app.getPath(name);
  } catch {
    return null;
  }
}

let root: string | null = null;

/**
 * The app's own folder: in the user's Music directory, or, when Windows can't
 * give that or it can't be written, Documents, the home folder, then the
 * app's own data folder, which always works. Chosen once per run.
 */
export function appRoot(): string {
  if (root) return root;
  const name = DEV ? 'Avyra-Dev' : 'Avyra';
  for (const base of ['music', 'documents', 'home'] as const) {
    const path = systemPath(base);
    if (!path) continue;
    try {
      mkdirSync(join(path, name), { recursive: true });
      return (root = join(path, name));
    } catch {
      // not writable (a missing drive, a locked folder): the next one
    }
  }
  return (root = join(app.getPath('userData'), name));
}

/** Creates the app folder and its subfolders. Returns the root path. */
export function ensureAppFolders(): string {
  const at = appRoot();
  for (const name of APP_SUBFOLDERS) mkdirSync(join(at, name), { recursive: true });
  return at;
}
