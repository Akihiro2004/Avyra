// Bundles the desktop app's main process and preload (src/) into out/, with
// the extension's lib code they share. With --with-app it first builds the
// site (web/app) and copies it to renderer/, which is what the app serves.
//
//   node scripts/build.mjs              main + preload only
//   node scripts/build.mjs --with-app   the site too (party server from local.properties' LISTEN_TOGETHER_SERVER or VITE_PARTY_SERVER_URL)

import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildNativeAudio } from './build-native.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const appDir = fileURLToPath(new URL('../../app/', import.meta.url));
const extensionPackage = JSON.parse(readFileSync(new URL('../../extension/package.json', import.meta.url), 'utf8'));

// Avyra: one version for phone, TV and desktop, from the repository's
// version.properties. Copied into package.json, which is where electron-builder
// and app.getVersion() (and so the updater's comparison) read it.
const versionName = readFileSync(new URL('../../../version.properties', import.meta.url), 'utf8')
  .match(/^versionName=(.+)$/m)?.[1]
  ?.trim();
if (!versionName) throw new Error('versionName is missing from version.properties');
const packageUrl = new URL('../package.json', import.meta.url);
const desktopPackage = JSON.parse(readFileSync(packageUrl, 'utf8'));
if (desktopPackage.version !== versionName) {
  desktopPackage.version = versionName;
  writeFileSync(packageUrl, `${JSON.stringify(desktopPackage, null, 2)}\n`);
  console.log(`package.json version ← ${versionName} (version.properties)`);
}

// Avyra: the phone build's settings, from the repository's local.properties
// (the same file app/build.gradle.kts reads), so the desktop talks to the
// same party server and Discord application without a second copy of them.
// The environment and web/app's env files still win where they set a value.
const localProps = Object.fromEntries(
  (existsSync(new URL('../../../local.properties', import.meta.url))
    ? readFileSync(new URL('../../../local.properties', import.meta.url), 'utf8')
    : ''
  )
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Za-z0-9_.]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);

// Build-time settings for the main process, from web/app's env files (.env,
// .env.local) and the environment, the environment winning (CI sets secrets there).
const vitePath = createRequire(`${appDir}package.json`).resolve('vite');
const { loadEnv } = await import(pathToFileURL(vitePath).href);
const appEnv = { ...loadEnv('production', appDir, ['AVYRA_', 'VITE_']), ...process.env };
// Left empty on purpose, as on the phone (ADDON_AUTH_SERVER in
// app/build.gradle.kts): upstream's verification service vouches for BitChord's
// own builds, so Avyra never sends it anything. Addons that insist on it refuse.
const addonAuthUrl = (appEnv.AVYRA_ADDON_AUTH_URL ?? '').trim();
const discordApplicationId = (appEnv.AVYRA_DISCORD_APPLICATION_ID ?? localProps.AVYRA_DISCORD_APPLICATION_ID ?? '').trim();
if (!discordApplicationId) console.warn('AVYRA_DISCORD_APPLICATION_ID is not set (local.properties): Discord Rich Presence is off in this build.');
const partyServer = (appEnv.VITE_PARTY_SERVER_URL ?? localProps.LISTEN_TOGETHER_SERVER ?? '').trim().replace(/\/+$/, '');
// web/app's vite.config.ts reads it from the environment.
if (partyServer) process.env.VITE_PARTY_SERVER_URL = partyServer;

if (process.argv.includes('--with-app')) {
  // web/app's own Vite, with its own config (and its check for the party server).
  const vite = await import(pathToFileURL(vitePath).href);
  await vite.build({ root: appDir, configFile: `${appDir}vite.config.ts`, mode: 'production' });

  const renderer = `${root}renderer`;
  rmSync(renderer, { recursive: true, force: true });
  cpSync(`${appDir}dist`, renderer, { recursive: true });
  // The extension's zips are for browsers; the desktop app is its own bridge.
  rmSync(`${renderer}/downloads`, { recursive: true, force: true });
  console.log('renderer/ ← web/app/dist');
}

const common = {
  bundle: true,
  sourcemap: true,
  external: ['electron'],
  logLevel: 'info',
  define: {
    __BRIDGE_VERSION__: JSON.stringify(extensionPackage.version),
    // The extension's lib code, as its Chromium build compiles it.
    'import.meta.env.FIREFOX': 'false',
    __DISCORD_PRESENCE__: 'true',
    __ADDON_AUTH_URL__: JSON.stringify(addonAuthUrl),
    __DISCORD_APPLICATION_ID__: JSON.stringify(discordApplicationId),
    // The phone's update channel (AVYRA_UPDATE_API_URL); updater.ts falls back to the project's releases.
    __UPDATE_API_URL__: JSON.stringify((appEnv.AVYRA_UPDATE_API_URL ?? localProps.AVYRA_UPDATE_API_URL ?? '').trim()),
  },
};

await build({
  ...common,
  entryPoints: [`${root}src/main.ts`],
  outfile: `${root}out/main.cjs`,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
});

await build({
  ...common,
  entryPoints: [`${root}src/preload.ts`],
  outfile: `${root}out/preload.cjs`,
  // A sandboxed preload: browser APIs plus `require('electron')`.
  platform: 'browser',
  target: 'chrome130',
  format: 'cjs',
});

// The tray popup: its page and its preload (tray.ts).
await build({
  ...common,
  entryPoints: [`${root}src/trayPreload.ts`],
  outfile: `${root}out/trayPreload.cjs`,
  platform: 'browser',
  target: 'chrome130',
  format: 'cjs',
});
cpSync(`${root}src/tray.html`, `${root}out/tray.html`);

buildNativeAudio();

if (!existsSync(`${root}renderer/index.html`)) {
  console.warn('\nrenderer/ is empty: run with --with-app to build the site into it, or use `pnpm dev` against the Vite server.');
}
