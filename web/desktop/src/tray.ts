import { app, Menu, nativeImage, powerMonitor, Tray, type BrowserWindow } from 'electron';
import { checkForUpdates } from './updater';
import { join } from 'node:path';
import { FileStorage } from './storage';
import { configSet } from './configStore';

/**
 * Avyra sits in the system tray (the menu bar on macOS): a click brings the
 * window back, a right-click controls what's playing. Closing the window can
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
}

const NOTHING: TrayPlayback = {
  hasTrack: false, playing: false, hasNext: false, shuffle: false, repeat: 'off',
  title: '', artist: '', volume: 1, muted: false, mini: false,
};

export function normalizeTrayPlayback(raw: unknown): TrayPlayback {
  if (!raw || typeof raw !== 'object') return NOTHING;
  const v = raw as Partial<Record<keyof TrayPlayback, unknown>>;
  const text = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 200) : '');
  const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : 1;
  return {
    hasTrack: !!v.hasTrack, playing: !!v.playing, hasNext: !!v.hasNext, shuffle: !!v.shuffle,
    repeat: v.repeat === 'one' || v.repeat === 'all' ? v.repeat : 'off',
    title: text(v.title), artist: text(v.artist), volume, muted: !!v.muted, mini: !!v.mini,
  };
}

/** Windows cuts a tray tooltip at 127 characters; foobar2000's "title / artist" lines. */
export function trayTooltip(p: TrayPlayback): string {
  if (!p.hasTrack || !p.title) return 'Avyra';
  const lines = [p.title, p.artist, p.playing ? 'Avyra' : 'Avyra · Paused'].filter(Boolean).join('\n');
  return lines.length <= 127 ? lines : `${lines.slice(0, 126)}…`;
}

const VOLUME_STEPS = [1, 0.75, 0.5, 0.25] as const;

/** The right-click menu: the song, its controls, then the app. Rebuilt as playback changes. */
export function trayMenuTemplate(
  p: TrayPlayback,
  act: (action: string) => void,
  app: { show: () => void; updates: () => void; quit: () => void },
): Electron.MenuItemConstructorOptions[] {
  const song: Electron.MenuItemConstructorOptions[] = p.hasTrack
    ? [
        { label: p.title || 'Unknown song', enabled: false },
        ...(p.artist ? [{ label: p.artist, enabled: false }] : []),
        { type: 'separator' },
      ]
    : [{ label: 'Nothing playing', enabled: false }, { type: 'separator' }];
  return [
    ...song,
    { label: p.playing ? 'Pause' : 'Play', enabled: p.hasTrack, click: () => act('togglePlay') },
    { label: 'Previous', enabled: p.hasTrack, click: () => act('previous') },
    { label: 'Next', enabled: p.hasNext, click: () => act('next') },
    { type: 'separator' },
    { label: 'Shuffle', type: 'checkbox', checked: p.shuffle, click: () => act('toggleShuffle') },
    {
      label: 'Repeat',
      submenu: (['off', 'all', 'one'] as const).map((mode) => ({
        label: mode === 'off' ? 'Off' : mode === 'all' ? 'All' : 'One',
        type: 'radio' as const,
        checked: p.repeat === mode,
        click: () => act(`repeat:${mode}`),
      })),
    },
    {
      label: p.muted ? 'Volume (muted)' : `Volume (${Math.round(p.volume * 100)}%)`,
      submenu: [
        { label: 'Mute', type: 'checkbox', checked: p.muted, click: () => act('toggleMute') },
        { type: 'separator' },
        ...VOLUME_STEPS.map((level) => ({
          label: `${level * 100}%`,
          type: 'radio' as const,
          checked: !p.muted && Math.abs(p.volume - level) < 0.005,
          click: () => act(`volume:${level}`),
        })),
      ],
    },
    { type: 'separator' },
    { label: 'Mini Player', type: 'checkbox', checked: p.mini, click: () => act('toggleMini') },
    { label: 'Show Avyra', click: app.show },
    { label: 'Check for Updates…', click: app.updates },
    { type: 'separator' },
    { label: 'Quit Avyra', click: app.quit },
  ];
}

let playback: TrayPlayback = NOTHING;
let menuFor: (() => void) | null = null;

/** The page's playback changed: the menu and tooltip follow. */
export function updateTrayPlayback(raw: unknown): void {
  const next = normalizeTrayPlayback(raw);
  if (JSON.stringify(next) === JSON.stringify(playback)) return;
  playback = next;
  menuFor?.();
}

function buildTray(getWindow: () => BrowserWindow | null, create: () => void): Tray {
  const icon = new Tray(trayImage());
  const act = (action: string) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send('avyra-playback:thumbar-action', action);
  };
  const refresh = () => {
    icon.setToolTip(trayTooltip(playback));
    icon.setContextMenu(
      Menu.buildFromTemplate(
        trayMenuTemplate(playback, act, {
          show: () => showWindow(getWindow(), create),
          updates: () => void checkForUpdates(true),
          quit: () => app.quit(),
        }),
      ),
    );
  };
  menuFor = refresh;
  refresh();
  // Windows and most Linux trays: a click brings the window back; a right-click opens the menu. (macOS opens the menu.)
  icon.on('click', () => showWindow(getWindow(), create));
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
