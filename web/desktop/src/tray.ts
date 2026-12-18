import { app, BrowserWindow, ipcMain, nativeImage, powerMonitor, screen, Tray, type Rectangle } from 'electron';
import { join } from 'node:path';
import { FileStorage } from './storage';
import { configSet } from './configStore';

/**
 * Avyra sits in the system tray (the menu bar on macOS): a click brings the
 * window back, a right-click opens a small player (tray.html, after BitChord PC's). Closing the window can
 * keep it running there, still playing; on by default, the site's Settings
 * page turns that off (web/app/src/desktop.ts).
 */

export interface DesktopSettings {
  closeToTray: boolean;
  /** Bit-Perfect: WASAPI Exclusive output on Windows (exclusiveAudio.ts). */
  bitPerfectAudio: boolean;
  bitPerfectDeviceId: string | null;
  bitPerfectAutoExternalOnly: boolean;
}

const DEFAULTS: DesktopSettings = {
  closeToTray: true,
  bitPerfectAudio: false,
  bitPerfectDeviceId: null,
  bitPerfectAutoExternalOnly: true,
};

let store: FileStorage | null = null;
function settingsStore(): FileStorage {
  store ??= new FileStorage(join(app.getPath('userData'), 'avyra-desktop.json'));
  return store;
}

export async function desktopSettings(): Promise<DesktopSettings> {
  const stored = (await settingsStore().get('settings')).settings as Partial<DesktopSettings> | undefined;
  return { ...DEFAULTS, ...stored };
}

let current: DesktopSettings = { ...DEFAULTS };
/** The settings as last read, for the window's close handler (which can't wait). */
export const settingsNow = () => current;

export function flushDesktopSettings(): void {
  store?.flush();
}

// ---- The tray icon -----------------------------------------------------------

let tray: Tray | null = null;
let quitting = false;

/** Set once the app is really quitting, so the close handler lets the window go. */
export const isQuitting = () => quitting;
const letGo = () => {
  quitting = true;
};
app.on('before-quit', letGo);
// A hidden window that refused to close would hold up shutting down or logging off.
app.whenReady().then(() => powerMonitor.on('shutdown', letGo));
export const onSessionEnd = letGo;

/**
 * tray.png, with tray@2x.png and tray@3x.png picked up for high-density screens. On macOS the
 * glyph alone (trayTemplate.png), which the menu bar recolours for light and dark (scripts/icon.mjs).
 */
const trayImage = () => {
  const mac = process.platform === 'darwin';
  const image = nativeImage.createFromPath(join(__dirname, '..', 'build', mac ? 'trayTemplate.png' : 'tray.png'));
  if (mac) image.setTemplateImage(true);
  return image;
};

function showWindow(window: BrowserWindow | null, create: () => void): void {
  if (!window || window.isDestroyed()) return create();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

// ---- What's playing, for the tray's menu and tooltip --------------------------------

/** The page's playback, as the taskbar buttons get it plus the song itself (preload's updateThumbar). */
export interface TrayPlayback {
  hasTrack: boolean;
  playing: boolean;
  hasNext: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  title: string;
  artist: string;
  volume: number;
  muted: boolean;
  mini: boolean;
  artworkUrl: string | null;
  /** Signed in and a YouTube song, so Like means something. */
  canLike: boolean;
  liked: boolean;
}

const NOTHING: TrayPlayback = {
  hasTrack: false, playing: false, hasNext: false, shuffle: false, repeat: 'off',
  title: '', artist: '', volume: 1, muted: false, mini: false, artworkUrl: null, canLike: false, liked: false,
};

const httpUrl = (x: unknown) => (typeof x === 'string' && /^https?:\/\//.test(x) ? x.slice(0, 2000) : null);

export function normalizeTrayPlayback(raw: unknown): TrayPlayback {
  if (!raw || typeof raw !== 'object') return NOTHING;
  const v = raw as Partial<Record<keyof TrayPlayback, unknown>>;
  const text = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 200) : '');
  const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : 1;
  return {
    hasTrack: !!v.hasTrack, playing: !!v.playing, hasNext: !!v.hasNext, shuffle: !!v.shuffle,
    repeat: v.repeat === 'one' || v.repeat === 'all' ? v.repeat : 'off',
    title: text(v.title), artist: text(v.artist), volume, muted: !!v.muted, mini: !!v.mini,
    artworkUrl: httpUrl(v.artworkUrl), canLike: !!v.canLike, liked: !!v.canLike && !!v.liked,
  };
}

/** Windows cuts a tray tooltip at 127 characters; foobar2000's "title / artist" lines. */
export function trayTooltip(p: TrayPlayback): string {
  if (!p.hasTrack || !p.title) return 'Avyra';
  const lines = [p.title, p.artist, p.playing ? 'Avyra' : 'Avyra · Paused'].filter(Boolean).join('\n');
  return lines.length <= 127 ? lines : `${lines.slice(0, 126)}…`;
}

let playback: TrayPlayback = NOTHING;
let popup: BrowserWindow | null = null;
let popupShownAt = 0;
let refreshTray: (() => void) | null = null;

const POPUP_WIDTH = 268;
let popupHeight = 300;

/** Above or below the icon, whichever way the taskbar is, kept on its screen. */
export function popupBounds(icon: Rectangle, cursor: { x: number; y: number }, area: Rectangle, width: number, height: number): Rectangle {
  const known = icon.width > 0 && icon.height > 0;
  const ax = known ? icon.x + icon.width / 2 : cursor.x;
  const ay = known ? icon.y + icon.height / 2 : cursor.y;
  const x = Math.min(area.x + area.width - width - 6, Math.max(area.x + 6, Math.round(ax - width / 2)));
  const below = ay < area.y + area.height / 2;
  const y = below ? (known ? icon.y + icon.height : cursor.y) + 8 : (known ? icon.y : cursor.y) - height - 8;
  return { x, y: Math.min(area.y + area.height - height - 4, Math.max(area.y + 4, Math.round(y))), width, height };
}

/** The page's playback changed: the popup and tooltip follow. */
export function updateTrayPlayback(raw: unknown): void {
  const next = normalizeTrayPlayback(raw);
  if (JSON.stringify(next) === JSON.stringify(playback)) return;
  playback = next;
  refreshTray?.();
}

function buildTray(getWindow: () => BrowserWindow | null, create: () => void): Tray {
  const icon = new Tray(trayImage());
  const window = () => {
    const w = getWindow();
    return w && !w.isDestroyed() ? w : null;
  };
  const visible = () => {
    const w = window();
    return !!w && w.isVisible() && !w.isMinimized();
  };
  const state = () => ({ ...playback, windowVisible: visible() });
  const isPopup = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => !!popup && event.sender === popup.webContents;

  refreshTray = () => {
    icon.setToolTip(trayTooltip(playback));
    if (popup && !popup.isDestroyed()) popup.webContents.send('avyra-tray:state', state());
  };

  ipcMain.handle('avyra-tray:get-state', (event) => (isPopup(event) ? state() : null));
  ipcMain.on('avyra-tray:resize', (event, height: unknown) => {
    if (!isPopup(event) || typeof height !== 'number' || !Number.isFinite(height)) return;
    const next = Math.max(120, Math.min(480, Math.round(height)));
    // Every state push reports the height; moving a shown see-through window blinks it on Windows.
    if (next === popupHeight) return;
    popupHeight = next;
    if (popup?.isVisible()) place();
    else popup?.setSize(POPUP_WIDTH, popupHeight);
  });
  ipcMain.on('avyra-tray:action', (event, action: unknown) => {
    if (!isPopup(event) || typeof action !== 'string') return;
    if (action === 'show') {
      popup?.hide();
      showWindow(getWindow(), create);
    } else if (action === 'hide') {
      popup?.hide();
      window()?.hide();
    } else if (action === 'quit') {
      popup?.hide();
      app.quit();
    } else if (action === 'dismiss') {
      popup?.hide();
    } else if (['togglePlay', 'previous', 'next', 'toggleShuffle', 'cycleRepeat', 'toggleMute', 'toggleMini', 'toggleLike'].includes(action)) {
      window()?.webContents.send('avyra-playback:thumbar-action', action);
    }
  });

  const ensurePopup = () => {
    if (popup && !popup.isDestroyed()) return popup;
    const p = new BrowserWindow({
      width: POPUP_WIDTH, height: popupHeight, show: false, frame: false, transparent: true,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: join(__dirname, 'trayPreload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    p.setAlwaysOnTop(true, 'pop-up-menu');
    // A click anywhere else closes it, as a menu would (not the click on the icon that opened it).
    p.on('blur', () => Date.now() - popupShownAt > 150 && p.hide());
    p.on('closed', () => (popup = null));
    void p.loadFile(join(__dirname, 'tray.html'));
    popup = p;
    return p;
  };
  const place = () => {
    if (!popup || popup.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = icon.getBounds();
    const area = screen.getDisplayNearestPoint(bounds.width > 0 ? { x: bounds.x, y: bounds.y } : cursor).workArea;
    const next = popupBounds(bounds, cursor, area, POPUP_WIDTH, popupHeight);
    const now = popup.getBounds();
    if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) popup.setBounds(next);
  };
  const togglePopup = () => {
    const p = ensurePopup();
    if (p.isVisible()) return p.hide();
    refreshTray?.();
    place();
    popupShownAt = Date.now();
    p.show();
    p.focus();
  };

  refreshTray();
  ensurePopup();
  // Windows and most Linux trays: a click brings the window back, a right-click opens the popup. macOS: a click opens it.
  icon.on('click', () => {
    if (process.platform === 'darwin') return togglePopup();
    popup?.hide();
    showWindow(getWindow(), create);
  });
  icon.on('right-click', togglePopup);
  return icon;
}

function syncTray(getWindow: () => BrowserWindow | null, create: () => void): void {
  // Always in the notification area, like foobar2000's; "close to tray" only decides what the X does.
  tray ??= buildTray(getWindow, create);
}

/**
 * Reads the settings, puts up the tray icon if they ask for it, and returns
 * the setter the page's Settings toggle calls.
 */
export async function setUpTray(
  getWindow: () => BrowserWindow | null,
  create: () => void,
): Promise<(change: Partial<DesktopSettings>) => Promise<DesktopSettings>> {
  current = await desktopSettings();
  syncTray(getWindow, create);
  return async (change) => {
    current = {
      ...current,
      ...(typeof change.closeToTray === 'boolean' && { closeToTray: change.closeToTray }),
      ...(typeof change.bitPerfectAudio === 'boolean' && { bitPerfectAudio: change.bitPerfectAudio }),
      ...(typeof change.bitPerfectAutoExternalOnly === 'boolean' && {
        bitPerfectAutoExternalOnly: change.bitPerfectAutoExternalOnly,
      }),
      ...('bitPerfectDeviceId' in change && {
        bitPerfectDeviceId:
          typeof change.bitPerfectDeviceId === 'string' && change.bitPerfectDeviceId.trim()
            ? change.bitPerfectDeviceId.trim()
            : null,
      }),
    };
    await settingsStore().set({ settings: current });
    configSet({ desktop: current });
    syncTray(getWindow, create);
    return current;
  };
}

/**
 * The window's close: hidden instead when the tray keeps the app running.
 * The first time, Windows says where it went.
 */
export function closeToTray(window: BrowserWindow, event: Electron.Event): void {
  if (quitting || !current.closeToTray || !tray) return;
  event.preventDefault();
  window.hide();
  void (async () => {
    const seen = (await settingsStore().get('trayHintShown')).trayHintShown === true;
    if (seen || process.platform !== 'win32' || !tray) return;
    tray.displayBalloon({
      iconType: 'info',
      title: 'Avyra is still running',
      content: 'Music keeps playing. Click the tray icon to bring Avyra back, or right-click it to quit.',
    });
    await settingsStore().set({ trayHintShown: true });
  })();
}
