// First: the `browser` global the extension's lib code expects.
import { chromeUserAgent, EXTENSION_ORIGIN, extensionStorage, setTabsHost } from './browserShim';

import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, screen, session } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { errorResponse, isBridgeRequest, type BridgeEvent, type Capability } from '@avyra/shared/bridge';
import { handleAddonRequest, isAddonRequest, mediaScheme, serveAddonMedia } from './addons';
import * as discord from '../../extension/lib/discord';
import { createCookieWatcher, createDispatcher } from '../../extension/lib/dispatch';
import { LYRIC_ORIGINS } from '../../extension/lib/lyricHosts';
import { installRules } from '../../extension/lib/rules';
import { installEngine, type RequestContext } from './dnr';
import { releaseMemoryWhileHidden } from './memory';
import { closeToTray, flushDesktopSettings, onSessionEnd, settingsNow, setUpTray, updateTrayPlayback } from './tray';
import { setUpThumbar, type ThumbarController } from './thumbar';
import { ensureAppFolders } from './appPaths';
import {
  cacheStats,
  clearCache,
  clearImageCache,
  flushLocalAudio,
  imageCacheSize,
  listDownloads,
  localIds,
  localScheme,
  putCached,
  removeDownload,
  revealDownload,
  saveDownload,
  serveLocalAudio,
  setCacheLimit,
} from './downloads';
import { libraryAddFolder, libraryGet, libraryRemoveFolder, libraryReveal, libraryScan } from './localLibrary';
import { exportLyrics, fileLyrics, importedLyrics, importLyrics, removeImportedLyrics, saveImportedLyrics } from './lyricsFiles';
import { configFlush, configGet, configSet } from './configStore';
import { playbackFlush, playbackGet, playbackSaveNow, playbackSet } from './playbackStore';
import { collectionsGet, collectionsSet } from './collectionsStore';
import { browserWindows, closeBrowserWindow, openBrowserWindow, openExternally, opensInApp } from './windows';
import { checkForUpdates, installNow, openedMidInstall, startUpdater, updateState } from './updater';
import {
  disposeExclusiveSync,
  getExclusiveCapabilities,
  getExclusivePlaybackState,
  isExclusiveSupported,
  listExclusiveDevices,
  onExclusiveState,
  pauseExclusivePlayback,
  resumeExclusivePlayback,
  seekExclusivePlayback,
  startExclusivePlayback,
  stopExclusivePlayback,
} from './exclusiveAudio';
import { serveConnect } from './connect/ipc';


/**
 * Avyra's desktop app: the web player (web/app's build) in a window, with
 * the companion extension's work done here instead of in a browser
 * extension. The page finds it as it finds the Firefox extension, through
 * window messages (preload.ts relays them over IPC), so the site's code is
 * the same.
 */

const APP_SCHEME = 'app';
const APP_ORIGIN = `${APP_SCHEME}://avyra`;
const DEV_ORIGIN = 'http://localhost:5173';
const DEV = process.argv.includes('--dev');
const PAGE_ORIGIN = DEV ? DEV_ORIGIN : APP_ORIGIN;

const RENDERER_DIR = join(__dirname, '..', 'renderer');

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
  },
  // Addon audio, fetched without an Origin (addons.ts).
  mediaScheme,
  // Songs kept on this computer: downloads and the song cache (downloads.ts).
  localScheme,
]);

// Sites see Chrome; Google's sign-in windows keep Electron's own agent (windows.ts).
app.userAgentFallback = chromeUserAgent();

// A music player works while it's behind other windows or in the tray. Left
// to itself, Chromium treats a window that isn't in front as backgrounded and
// runs it at a lower priority (on Windows 11, in efficiency mode): Automix's
// analysis of a song took 172 s instead of 70 s, and its memory stayed up
// for as long.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// `gc()` for the page (web/app/src/lib/gc.ts): Automix lets go of ~90 MB
// decodes that an otherwise quiet music player can leave uncollected for
// minutes. Measured: 273 MB → 123 MB in the page's process.
app.commandLine.appendSwitch('js-flags', '--expose-gc');

// Karaoke's stem model (SCNet) runs ~2x faster than the song on four WebAssembly threads
// and slower than it on one; the threads need SharedArrayBuffer, which Chromium otherwise
// keeps for cross-origin-isolated pages. Isolating the page instead would block the
// artwork and embeds it loads from other origins.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

// macOS: no passkeys in the sign-in windows. Touch ID and iCloud Keychain
// passkeys for google.com need what only a browser gets from Apple (the
// web-browser public-key-credential entitlement, or Google listing this app
// as an associated domain), so Google's "Use your passkey" step waited for a
// sheet that never opened. Without the API, Google skips that step and asks
// for the password or a phone prompt. Windows Hello passkeys work, so only Macs.
if (process.platform === 'darwin') app.commandLine.appendSwitch('disable-blink-features', 'WebAuth');

if (!app.requestSingleInstanceLock()) app.quit();
// Avyra: Windows names and badges the taskbar button, notifications and media
// controls by this id; it matches electron-builder's appId (the installer's shortcut).
if (process.platform === 'win32') app.setAppUserModelId('com.avyra.desktop');

let mainWindow: BrowserWindow | null = null;
let thumbar: ThumbarController | null = null;

// ---- The site, from the app's own files ------------------------------------------

/** app://avyra/<path> → renderer/<path>; anything that isn't a file is the SPA's index.html. */
function serveRenderer(): void {
  protocol.handle(APP_SCHEME, (request) => {
    const { pathname } = new URL(request.url);
    const relative = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '');
    let file = join(RENDERER_DIR, relative);
    if (!file.startsWith(RENDERER_DIR + sep) || !existsSync(file) || statSync(file).isDirectory()) {
      file = join(RENDERER_DIR, 'index.html');
    }
    return net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true });
  });
}

// ---- Header rules ----------------------------------------------------------------

const appHost = () => new URL(PAGE_ORIGIN).hostname;

/** `scheme://host[:port]`. Node's URL calls a custom scheme's origin "null", so it's built by hand. */
function originOf(url: string | undefined): string | null {
  try {
    const { protocol, host } = new URL(url ?? '');
    return `${protocol}//${host}`;
  } catch {
    return null;
  }
}

/** Avyra's Listen Together and presence API, on whichever server the user picked. */
const PARTY_PATH = /^\/(api\/(time|parties|presence|stats\/live)|ws\/parties)(\/|$)/;

function isPartyRequest(request: RequestContext): boolean {
  if (request.own || request.initiator !== appHost()) return false;
  try {
    return PARTY_PATH.test(new URL(request.url).pathname);
  } catch {
    return false;
  }
}

// The lyric providers, and Google Translate for the lyrics' romanization and translation
// (am-lyrics asks it from the page; it sends no CORS headers, so every line failed and was retried).
const LYRIC_HOSTS = new Set<string>([...LYRIC_ORIGINS, 'https://translate.googleapis.com']);

/**
 * The page asking a lyric provider directly. Some answer only the origins they
 * list (BetterLyrics, PaxSenix), so from app:// they'd fail CORS and fall back
 * to the bridge, with an error in the console each time; their replies get
 * `Access-Control-Allow-Origin: *` instead. The requests carry no cookies.
 */
function isLyricRequest(request: RequestContext): boolean {
  if (request.own || request.initiator !== appHost()) return false;
  try {
    return LYRIC_HOSTS.has(new URL(request.url).origin);
  } catch {
    return false;
  }
}

function deleteHeader(headers: Record<string, unknown>, name: string): void {
  for (const key of Object.keys(headers)) if (key.toLowerCase() === name) delete headers[key];
}

function installHeaderRules(): void {
  installEngine(session.defaultSession, {
    isAppContents: (id) => id !== undefined && mainWindow !== null && !mainWindow.isDestroyed() && mainWindow.webContents.id === id,
    appHost,
    // The party server accepts the browser origins it lists and native
    // clients, which send no Origin. The desktop app is the latter, as the
    // Android app is; its replies then get the CORS headers the page needs.
    extraRequestHeaders(request, headers) {
      if (isPartyRequest(request)) deleteHeader(headers, 'origin');
    },
    extraResponseHeaders(request, headers) {
      if (isLyricRequest(request)) {
        deleteHeader(headers, 'access-control-allow-origin');
        headers['Access-Control-Allow-Origin'] = ['*'];
        return;
      }
      if (!isPartyRequest(request) || request.resourceType === 'webSocket') return;
      deleteHeader(headers, 'access-control-allow-origin');
      headers['Access-Control-Allow-Origin'] = ['*'];
      headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
      headers['Access-Control-Allow-Headers'] = ['Content-Type, Authorization'];
    },
  });
  void installRules([APP_ORIGIN, DEV_ORIGIN]);
}

// ---- The bridge ------------------------------------------------------------------

const CAPABILITIES: Capability[] = [
  'yt',
  'yt.auth',
  'yt.stats',
  'addon',
  'lyrics',
  'spotify',
  ...(discord.AVAILABLE ? (['discord'] as const) : []),
];

function broadcast(event: BridgeEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('avyra-bridge:event', event);
}

const dispatch = createDispatcher({
  version: __BRIDGE_VERSION__,
  browser: 'chromium',
  capabilities: CAPABILITIES,
  broadcast,
});

/** Only the app's own page, at its own origin, talks to the bridge. */
function fromPage(event: { sender: Electron.WebContents; senderFrame?: Electron.WebFrameMain | null }): boolean {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  return originOf(event.senderFrame?.url) === PAGE_ORIGIN;
}

function serveBridge(): void {
  ipcMain.handle('avyra-bridge:call', async (event, message: unknown) => {
    if (!isBridgeRequest(message)) return null;
    if (!fromPage(event)) return errorResponse(message.id, 'forbidden', 'Only the Avyra page may use the bridge.');
    return (isAddonRequest(message) ? handleAddonRequest(message) : dispatch(message)).catch((error: unknown) => errorResponse(message.id, 'internal', String(error)));
  });

  const onCookie = createCookieWatcher(broadcast);
  browser.cookies.onChanged.addListener(({ cookie }) => onCookie(cookie));

  discord.onDiscordState((data) => broadcast({ event: 'discord.state', data }));
  extensionStorage().onChanged((changes) => {
    if (!Object.keys(changes).some((key) => key.startsWith('discord.'))) return;
    void discord.discordState().then((data) => broadcast({ event: 'discord.state', data }));
  });

  setTabsHost({
    async open(url) {
      return openBrowserWindow(url, mainWindow).webContents.id;
    },
    list: browserWindows,
    close: closeBrowserWindow,
    async openExtensionPage(path) {
      // The extension's connect page asks for discord.com and then reads the
      // session; a desktop app has nothing to ask, so it goes straight on.
      if (path.startsWith('/discord.html')) {
        discord.connectFromTab(() => {}).catch((error: unknown) => console.warn('Avyra: connecting Discord failed', error));
        return;
      }
      console.warn(`Avyra: no desktop page for ${EXTENSION_ORIGIN}${path}`);
    },
  });
}

// ---- The window ------------------------------------------------------------------

const isMac = process.platform === 'darwin';

/**
 * macOS's menu bar: the standard Avyra / Edit / View / Window menus, so Cmd+C,
 * Cmd+V, Cmd+Q, Cmd+W and Cmd+M work as in every Mac app. Without one Electron
 * shows its default, with Reload and Developer Tools in it.
 */
function macMenuTemplate(): Electron.MenuItemConstructorOptions[] {
  return [
    {
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: () => void checkForUpdates(true) },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
  ];
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    title: 'Avyra',
    show: false,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    // Windows and Linux draw their own buttons (WindowControls.tsx) on a frameless window. macOS
    // keeps its own red/yellow/green ones, inset over the page; a frameless Mac window has none.
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 18 } }
      : { frame: false, titleBarStyle: 'hidden' as const }),
    icon: join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Playback keeps going, and its timers keep their pace, while minimised.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  thumbar?.attach(mainWindow);

  // Tell the page when the window enters or leaves OS full screen, so the
  // full-screen player can show or hide its own toggle accordingly.
  // The page needs both flags: a maximized window already fills the screen (so
  // the in-app full-screen button is redundant there), while OS full screen is
  // the state the button itself enters and exits.
  const broadcastWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('avyra-desktop:window-state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
    });
  };
  mainWindow.on('enter-full-screen', broadcastWindowState);
  mainWindow.on('leave-full-screen', broadcastWindowState);
  mainWindow.on('maximize', broadcastWindowState);
  mainWindow.on('unmaximize', broadcastWindowState);

  // Sign-ins open in the app's own browser; every other link in the system's.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (opensInApp(url)) openBrowserWindow(url, mainWindow);
    else openExternally(url);
    return { action: 'deny' };
  });
  // Song, album and app menus are the page's own; here only text fields and selected text get the system's edit menu.
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const { isEditable, selectionText, editFlags } = params;
    if (!isEditable && !selectionText.trim()) return;
    const items: Electron.MenuItemConstructorOptions[] = isEditable
      ? [
          { role: 'undo', enabled: editFlags.canUndo },
          { role: 'redo', enabled: editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', enabled: editFlags.canCut },
          { role: 'copy', enabled: editFlags.canCopy },
          { role: 'paste', enabled: editFlags.canPaste },
          { type: 'separator' },
          { role: 'selectAll' },
        ]
      : [{ role: 'copy' }, { role: 'selectAll' }];
    Menu.buildFromTemplate(items).popup({ window: mainWindow ?? undefined });
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (originOf(url) === PAGE_ORIGIN) return;
    event.preventDefault();
    if (opensInApp(url)) openBrowserWindow(url, mainWindow);
    else openExternally(url);
  });

  // With the tray on, closing hides the window and the music keeps playing (tray.ts).
  mainWindow.on('close', (event) => mainWindow && closeToTray(mainWindow, event));
  // Windows: logging off or shutting down closes it for real.
  mainWindow.on('session-end', onSessionEnd);
  // Minimised or in the tray: the page goes to the background and lets go of memory.
  releaseMemoryWhileHidden(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
    discord.allPagesClosed();
    // Sign-in windows don't outlive the player (macOS keeps the app itself running).
    for (const { id } of browserWindows()) closeBrowserWindow(id);
  });

  void mainWindow.loadURL(`${PAGE_ORIGIN}/`);
  if (DEV) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

// ---- Mini player -------------------------------------------------------------------

const NORMAL_MIN = { width: 760, height: 560 } as const;
const MINI_MIN = { width: 300, height: 88 } as const;
const MINI_SIZE = { width: 380, compact: 112, lyrics: 300 } as const;
let normalBounds: Electron.Rectangle | null = null;
// ponytail: the mini player's place is remembered for this run only; persist it if people ask.
let miniBounds: Electron.Rectangle | null = null;

/**
 * Turns the window into the mini player and back (Apple Music's MiniPlayer):
 * the page stays the one playing, so nothing about playback moves. [onTop]
 * floats it above other apps; [lyrics] gives it room for a few lines.
 */
function setMini(options: unknown): { mini: boolean; onTop: boolean } | null {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return null;
  const o = (options ?? {}) as { on?: unknown; onTop?: unknown; lyrics?: unknown };
  const on = !!o.on;
  const onTop = on && !!o.onTop;
  // Windows ignores new bounds while a window is minimised: it would come back at its old size
  // around the other layout (the full app cut off at mini size). Bring it back first; from the
  // tray, switching is also how it gets shown.
  if (window.isMinimized()) window.restore();
  if (!window.isVisible()) window.show();
  if (on) {
    if (!normalBounds) {
      if (window.isFullScreen()) window.setFullScreen(false);
      if (window.isMaximized()) window.unmaximize();
      normalBounds = window.getBounds();
    } else {
      miniBounds = window.getBounds();
    }
    const height = o.lyrics ? MINI_SIZE.lyrics : MINI_SIZE.compact;
    const area = screen.getDisplayMatching(miniBounds ?? normalBounds).workArea;
    const width = miniBounds?.width ?? MINI_SIZE.width;
    // Bottom-right of the screen the first time, out of the way; after that, where it was left.
    const x = miniBounds?.x ?? area.x + area.width - width - 24;
    const bottom = miniBounds ? miniBounds.y + miniBounds.height : area.y + area.height - 24;
    window.setMinimumSize(MINI_MIN.width, MINI_MIN.height);
    window.setMaximizable(false);
    window.setFullScreenable(false);
    window.setBounds({ x, y: Math.max(area.y, bottom - height), width, height });
    miniBounds = window.getBounds();
    window.setAlwaysOnTop(onTop, 'floating');
    // The red/yellow/green buttons would sit over the artwork; Apple Music's MiniPlayer hides them too.
    if (isMac) window.setWindowButtonVisibility(false);
  } else if (normalBounds) {
    if (isMac) window.setWindowButtonVisibility(true);
    miniBounds = window.getBounds();
    window.setAlwaysOnTop(false);
    window.setMaximizable(true);
    window.setFullScreenable(true);
    window.setMinimumSize(NORMAL_MIN.width, NORMAL_MIN.height);
    window.setBounds(normalBounds);
    normalBounds = null;
  }
  return { mini: on, onTop };
}

/** Brings the window back: from the tray, the dock, or launching Avyra again. */
function showMainWindow(): void {
  if (!mainWindow) return createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Only once startup has finished: before that the app:// pages can't be served,
// and a window would open black (and Windows would offer to find an app for app://).
let started = false;
app.on('second-instance', () => {
  if (started) showMainWindow();
});

/** The page's Settings → Desktop section (web/app/src/desktop.ts, through preload.ts). */
async function serveDesktopSettings(): Promise<void> {
  const update = await setUpTray(() => mainWindow, createMainWindow);
  ipcMain.handle('avyra-desktop:settings', (event) => (fromPage(event) ? settingsNow() : null));
  ipcMain.handle('avyra-desktop:set-settings', (event, change: unknown) =>
    fromPage(event) && change && typeof change === 'object' ? update(change) : null,
  );
}

app.whenReady().then(async () => {
  // Opened while its own update installs: the installer starts the new one (updater.ts).
  if (await openedMidInstall()) return app.exit(0);
  serveRenderer();
  ensureAppFolders();
  serveAddonMedia(PAGE_ORIGIN);
  serveLocalAudio(PAGE_ORIGIN);
  installHeaderRules();
  serveBridge();
  await serveDesktopSettings();
  // Avyra Connect: phones running Avyra on this network (connect/manager.ts).
  serveConnect(() => mainWindow, fromPage);

  // The app's own folder in the user's Music directory, and its JSON config.
  ipcMain.handle('avyra-app:get-root', (event) => (fromPage(event) ? ensureAppFolders() : null));
  ipcMain.handle('avyra-downloads:save', (event, name: unknown, extension: unknown, bytes: unknown, videoId: unknown, track: unknown) =>
    fromPage(event) ? saveDownload(name, extension, bytes, videoId, track) : null,
  );
  ipcMain.handle('avyra-downloads:list', (event) => (fromPage(event) ? listDownloads() : []));
  ipcMain.handle('avyra-downloads:remove', (event, videoId: unknown) => (fromPage(event) ? removeDownload(videoId) : false));
  // In-app updates from the project's GitHub releases (updater.ts).
  ipcMain.handle('avyra-update:state', (event) => (fromPage(event) ? updateState() : null));
  ipcMain.handle('avyra-update:check', (event) => (fromPage(event) ? checkForUpdates() : null));
  ipcMain.handle('avyra-update:install', (event) => (fromPage(event) ? installNow() : false));
  ipcMain.handle('avyra-local:ids', (event) => (fromPage(event) ? localIds() : null));
  // Local Music: the listener's own files (localLibrary.ts).
  ipcMain.handle('avyra-library:get', (event) => (fromPage(event) ? libraryGet() : null));
  ipcMain.handle('avyra-library:scan', (event) => (fromPage(event) ? libraryScan() : null));
  ipcMain.handle('avyra-library:add-folder', (event) => (fromPage(event) ? libraryAddFolder(mainWindow) : null));
  ipcMain.handle('avyra-library:remove-folder', (event, folder: unknown) => (fromPage(event) ? libraryRemoveFolder(folder) : null));
  ipcMain.handle('avyra-library:reveal', (event, videoId: unknown) => (fromPage(event) ? libraryReveal(videoId) : false));
  // Lyrics on this computer: a song's own (sidecar .lrc, tags) and imported ones (lyricsFiles.ts).
  ipcMain.handle('avyra-lyrics:file', (event, videoId: unknown) => (fromPage(event) ? fileLyrics(videoId) : null));
  ipcMain.handle('avyra-lyrics:imported', (event, videoId: unknown) => (fromPage(event) ? importedLyrics(videoId) : null));
  ipcMain.handle('avyra-lyrics:import', (event, videoId: unknown) => (fromPage(event) ? importLyrics(mainWindow, videoId) : null));
  ipcMain.handle('avyra-lyrics:remove-imported', (event, videoId: unknown) => (fromPage(event) ? removeImportedLyrics(videoId) : false));
  ipcMain.handle('avyra-lyrics:save', (event, videoId: unknown, text: unknown) => (fromPage(event) ? saveImportedLyrics(videoId, text) : false));
  ipcMain.handle('avyra-lyrics:export', (event, videoId: unknown, text: unknown, name: unknown) =>
    fromPage(event) ? exportLyrics(mainWindow, videoId, text, name) : false,
  );
  ipcMain.handle('avyra-cache:put', (event, videoId: unknown, extension: unknown, bytes: unknown) =>
    fromPage(event) ? putCached(videoId, extension, bytes) : false,
  );
  ipcMain.handle('avyra-cache:stats', (event) => (fromPage(event) ? cacheStats() : null));
  ipcMain.handle('avyra-cache:set-limit', (event, limit: unknown) => (fromPage(event) ? setCacheLimit(limit) : null));
  ipcMain.handle('avyra-cache:clear', (event) => (fromPage(event) ? clearCache() : null));
  ipcMain.handle('avyra-cache:image-size', (event) => (fromPage(event) ? imageCacheSize() : null));
  ipcMain.handle('avyra-cache:clear-images', (event) => (fromPage(event) ? clearImageCache() : null));
  ipcMain.handle('avyra-downloads:reveal', (event, path: unknown) => (fromPage(event) ? revealDownload(path) : false));
  ipcMain.handle('avyra-config:get', (event) => (fromPage(event) ? configGet() : null));
  ipcMain.handle('avyra-config:set', (event, patch: unknown) => {
    if (!fromPage(event)) return null;
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) configSet(patch as Record<string, unknown>);
    return configGet();
  });

  // Dedicated config/playback.json for resuming the last played song and its timestamp.
  ipcMain.handle('avyra-collections:get', (event) => (fromPage(event) ? collectionsGet() : null));
  ipcMain.handle('avyra-collections:set', (event, data: unknown) => (fromPage(event) ? collectionsSet(data) : false));
  ipcMain.handle('avyra-playback:get', (event) => (fromPage(event) ? playbackGet() : null));
  ipcMain.handle('avyra-playback:set', (event, state: unknown) => (fromPage(event) ? playbackSet(state) : null));
  ipcMain.on('avyra-playback:save-now', (event, state: unknown) => {
    if (fromPage(event)) playbackSaveNow(state);
  });

  // Windows taskbar hover controls (Previous / Play-Pause / Next).
  thumbar = setUpThumbar(() => mainWindow);
  ipcMain.on('avyra-playback:thumbar', (event, state: unknown) => {
    if (!fromPage(event)) return;
    thumbar?.update(state);
    updateTrayPlayback(state);
  });
  ipcMain.on('avyra-playback:tray', (event, state: unknown) => {
    if (fromPage(event)) updateTrayPlayback(state);
  });

  // Mini player: the same window, shrunk to a small player that can float above other apps.
  ipcMain.handle('avyra-window:set-mini', (event, options: unknown) => (fromPage(event) ? setMini(options) : null));

  // Window full screen, backed by the OS (Windows API) rather than the page's
  // document.fullscreenElement, so it remembers and restores the windowed bounds.
  ipcMain.handle('avyra-window:state', (event) => (!fromPage(event) ? null : {
    maximized: mainWindow?.isMaximized() ?? false,
    fullscreen: mainWindow?.isFullScreen() ?? false,
  }));
  ipcMain.handle('avyra-window:set-fullscreen', (event, on: unknown) => {
    if (!fromPage(event) || !mainWindow) return null;
    mainWindow.setFullScreen(!!on);
    return mainWindow.isFullScreen();
  });

  // Window control IPC for the frameless custom title bar.
  ipcMain.on('window:minimize', (event) => {
    if (fromPage(event)) mainWindow?.minimize();
  });
  ipcMain.on('window:maximize', (event) => {
    if (!fromPage(event) || !mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', (event) => {
    if (fromPage(event)) mainWindow?.close();
  });
  ipcMain.on('avyra-desktop:open-external', (event, url: unknown) => {
    if (fromPage(event) && typeof url === 'string') openExternally(url);
  });

  // Native Bit-Perfect audio engine: WASAPI Exclusive, Windows only.
  if (process.platform === 'win32') {
    onExclusiveState((state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('avyra-exclusive:state', state);
      }
    });
    ipcMain.handle('avyra-exclusive:supported', (event) => (fromPage(event) ? isExclusiveSupported() : false));
    ipcMain.handle('avyra-exclusive:capabilities', (event) => (fromPage(event) ? getExclusiveCapabilities() : null));
    ipcMain.handle('avyra-exclusive:devices', (event) => (fromPage(event) ? listExclusiveDevices() : []));
    ipcMain.handle('avyra-exclusive:state', (event) => (fromPage(event) ? getExclusivePlaybackState() : null));
    ipcMain.handle('avyra-exclusive:start', (event, options: unknown) => {
      if (!fromPage(event) || !options || typeof options !== 'object') return null;
      const opts = options as Record<string, unknown>;
      const desktopCfg = settingsNow();
      return startExclusivePlayback({
        path: typeof opts.path === 'string' ? opts.path : undefined,
        url: typeof opts.url === 'string' ? opts.url : undefined,
        bytes: ArrayBuffer.isView(opts.bytes) ? (opts.bytes as Uint8Array) : undefined,
        deviceId: 'deviceId' in opts ? (opts.deviceId as string | null) : desktopCfg.bitPerfectDeviceId,
        autoExternalOnly: true,
        startSec: typeof opts.startSec === 'number' ? opts.startSec : 0,
        paused: typeof opts.paused === 'boolean' ? opts.paused : false,
      });
    });
    ipcMain.handle('avyra-exclusive:pause', (event) => {
      if (fromPage(event)) pauseExclusivePlayback();
    });
    ipcMain.handle('avyra-exclusive:resume', (event) => {
      if (fromPage(event)) resumeExclusivePlayback();
    });
    ipcMain.handle('avyra-exclusive:seek', (event, sec: unknown) => {
      if (fromPage(event) && typeof sec === 'number') seekExclusivePlayback(sec);
    });
    ipcMain.handle('avyra-exclusive:stop', (event) => (fromPage(event) ? stopExclusivePlayback() : undefined));
  }

  if (isMac) Menu.setApplicationMenu(Menu.buildFromTemplate(macMenuTemplate()));
  createMainWindow();
  started = true;
  app.on('activate', showMainWindow);
  startUpdater(() => mainWindow?.webContents ?? null);
}).catch((error: unknown) => {
  // Never left running without a window (it would hold the single-instance lock): say why, then quit.
  dialog.showErrorBox('Avyra couldn’t start', `${error instanceof Error ? error.message : String(error)}

Please reinstall Avyra, or report this error.`);
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  // Each on its own: one failing write must not stop the others, or the quit.
  for (const flush of [disposeExclusiveSync, () => thumbar?.dispose(), playbackFlush, () => extensionStorage().flush(), flushDesktopSettings, configFlush, flushLocalAudio]) {
    try {
      flush();
    } catch (error) {
      console.error('Avyra: saving on quit', error);
    }
  }
});
