import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { appRoot } from './appPaths';

/**
 * The listener's own playlists and Local Music albums (web/app/src/data/music/collections.ts),
 * kept in config/collections.json. The page owns the shape; this only keeps it safe on disk.
 */
const MAX_BYTES = 32 * 1024 * 1024;

const file = () => join(appRoot(), 'config', 'collections.json');

export function collectionsGet(): unknown {
  try {
    return JSON.parse(readFileSync(file(), 'utf8')) as unknown;
  } catch {
    return null;
  }
}

/** Replaces the file, atomically. Refuses anything that isn't a plain object, or is absurdly large. */
export function collectionsSet(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const text = JSON.stringify(raw);
  if (text.length > MAX_BYTES) return false;
  const target = file();
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(`${target}.tmp`, text);
  renameSync(`${target}.tmp`, target);
  return true;
}
