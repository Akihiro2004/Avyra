import { contextBridge, ipcRenderer } from 'electron';
import {
  BRIDGE_CHANNEL,
  errorResponse,
  isBridgeRequest,
  type BridgeEvent,
  type BridgeEventMessage,
} from '@avyra/shared/bridge';

/**
 * The desktop app's half of the bridge's relay transport, the one the
 * Firefox extension's content script (web/extension/entrypoints/relay.content.ts)
 * provides: the page's window messages go to the main process over IPC, and
 * the answers and pushes come back as window messages. The page's own code
 * (detectExtension, relayBridge) is unchanged.
 *
 * It runs in an isolated world, so the page can't reach ipcRenderer.
 */

/**
 * Tells the site it's the desktop app (web/app/src/config.ts), so it doesn't
 * ask for the extension, and gives its Settings page the app's own settings
 * (web/app/src/desktop.ts).
 */
contextBridge.exposeInMainWorld('avyraDesktop', {
  platform: process.platform,
  settings: {
    get: () => ipcRenderer.invoke('avyra-desktop:settings'),
    set: (change: unknown) => ipcRenderer.invoke('avyra-desktop:set-settings', change),
  },
  paths: {
    root: () => ipcRenderer.invoke('avyra-app:get-root'),
  },
  downloads: {
    save: (name: string, extension: string, bytes: Uint8Array, videoId?: string, track?: unknown) =>
      ipcRenderer.invoke('avyra-downloads:save', name, extension, bytes, videoId, track),
    reveal: (path: string | null) => ipcRenderer.invoke('avyra-downloads:reveal', path),
    list: () => ipcRenderer.invoke('avyra-downloads:list'),
    remove: (videoId: string) => ipcRenderer.invoke('avyra-downloads:remove', videoId),
  },
  local: {
    ids: () => ipcRenderer.invoke('avyra-local:ids'),
  },
  updates: {
    state: () => ipcRenderer.invoke('avyra-update:state'),
    check: () => ipcRenderer.invoke('avyra-update:check'),
    install: () => ipcRenderer.invoke('avyra-update:install'),
    onState: (callback: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => callback(state);
      ipcRenderer.on('avyra-update:state', handler);
      return () => ipcRenderer.removeListener('avyra-update:state', handler);
    },
  },
  library: {
    get: () => ipcRenderer.invoke('avyra-library:get'),
    scan: () => ipcRenderer.invoke('avyra-library:scan'),
    addFolder: () => ipcRenderer.invoke('avyra-library:add-folder'),
    removeFolder: (folder: string) => ipcRenderer.invoke('avyra-library:remove-folder', folder),
    reveal: (videoId: string) => ipcRenderer.invoke('avyra-library:reveal', videoId),
  },
  lyrics: {
    file: (videoId: string) => ipcRenderer.invoke('avyra-lyrics:file', videoId),
    imported: (videoId: string) => ipcRenderer.invoke('avyra-lyrics:imported', videoId),
    import: (videoId: string) => ipcRenderer.invoke('avyra-lyrics:import', videoId),
    removeImported: (videoId: string) => ipcRenderer.invoke('avyra-lyrics:remove-imported', videoId),
    save: (videoId: string, text: string) => ipcRenderer.invoke('avyra-lyrics:save', videoId, text),
    export: (videoId: string, text: string, name: string) => ipcRenderer.invoke('avyra-lyrics:export', videoId, text, name),
  },
  cache: {
    put: (videoId: string, extension: string, bytes: Uint8Array) => ipcRenderer.invoke('avyra-cache:put', videoId, extension, bytes),
    stats: () => ipcRenderer.invoke('avyra-cache:stats'),
    setLimit: (limit: number) => ipcRenderer.invoke('avyra-cache:set-limit', limit),
    clear: () => ipcRenderer.invoke('avyra-cache:clear'),
    imageSize: () => ipcRenderer.invoke('avyra-cache:image-size'),
    clearImages: () => ipcRenderer.invoke('avyra-cache:clear-images'),
  },
  config: {
    get: () => ipcRenderer.invoke('avyra-config:get'),
    set: (patch: unknown) => ipcRenderer.invoke('avyra-config:set', patch),
  },
  collections: {
    get: () => ipcRenderer.invoke('avyra-collections:get'),
    set: (data: unknown) => ipcRenderer.invoke('avyra-collections:set', data),
  },
  playback: {
    get: () => ipcRenderer.invoke('avyra-playback:get'),
    set: (state: unknown) => ipcRenderer.invoke('avyra-playback:set', state),
    saveNow: (state: unknown) => ipcRenderer.send('avyra-playback:save-now', state),
    // The taskbar buttons and the tray menu (title, artist, volume and the mini player are the tray's).
    updateThumbar: (state: unknown) => ipcRenderer.send('avyra-playback:thumbar', state),
    onThumbarAction: (callback: (action: string) => void) => {
      const handler = (_event: unknown, action: unknown) => {
        if (typeof action === 'string') callback(action);
      };
      ipcRenderer.on('avyra-playback:thumbar-action', handler);
      return () => ipcRenderer.removeListener('avyra-playback:thumbar-action', handler);
    },
    updateTray: (state: {
      hasTrack: boolean;
      playing: boolean;
      hasNext: boolean;
      shuffle: boolean;
      repeat: 'off' | 'all' | 'one';
      muted: boolean;
      canRate: boolean;
      canRadio?: boolean;
      radioActive?: boolean;
      liked: boolean;
      title: string | null;
      artist: string | null;
      artworkUrl: string | null;
    }) => ipcRenderer.send('avyra-playback:tray', state),
    onTrayAction: (
      callback: (
        action:
          | 'togglePlay'
          | 'previous'
          | 'next'
          | 'toggleShuffle'
          | 'cycleRepeat'
          | 'repeatOff'
          | 'repeatAll'
          | 'repeatOne'
          | 'toggleMute'
          | 'toggleLike'
          | 'startRadio'
          | 'openArtist'
          | 'openSong',
      ) => void,
    ) => {
      const handler = (
        _event: unknown,
        action:
          | 'togglePlay'
          | 'previous'
          | 'next'
          | 'toggleShuffle'
          | 'cycleRepeat'
          | 'repeatOff'
          | 'repeatAll'
          | 'repeatOne'
          | 'toggleMute'
          | 'toggleLike'
          | 'startRadio'
          | 'openArtist'
          | 'openSong',
      ) => callback(action);
      ipcRenderer.on('avyra-playback:tray-action', handler);
      return () => ipcRenderer.removeListener('avyra-playback:tray-action', handler);
    },
    onTrayRpc: (
      callback: (request: { id: number; type: 'getPlaylists' } | { id: number; type: 'addToPlaylist'; playlistId: string }) => void,
    ) => {
      const handler = (
        _event: unknown,
        request: { id: number; type: 'getPlaylists' } | { id: number; type: 'addToPlaylist'; playlistId: string },
      ) => callback(request);
      ipcRenderer.on('avyra-playback:tray-rpc', handler);
      return () => ipcRenderer.removeListener('avyra-playback:tray-rpc', handler);
    },
    sendTrayRpcResult: (result: {
      id: number;
      ok: boolean;
      playlists?: { playlistId: string; title: string }[];
      error?: string;
    }) => ipcRenderer.send('avyra-playback:tray-rpc-result', result),
  },
  connect: {
    snapshot: () => ipcRenderer.invoke('avyra-connect:snapshot'),
    set: (change: unknown) => ipcRenderer.invoke('avyra-connect:set', change),
    pair: (id: string) => ipcRenderer.invoke('avyra-connect:pair', id),
    cancelPairing: () => ipcRenderer.invoke('avyra-connect:cancel-pairing'),
    forget: (id: string) => ipcRenderer.invoke('avyra-connect:forget', id),
    rescan: () => ipcRenderer.invoke('avyra-connect:rescan'),
    send: (id: string, message: unknown) => ipcRenderer.invoke('avyra-connect:send', id, message),
    onEvent: (callback: (event: unknown) => void) => {
      const handler = (_event: unknown, value: unknown) => callback(value);
      ipcRenderer.on('avyra-connect:event', handler);
      return () => ipcRenderer.removeListener('avyra-connect:event', handler);
    },
  },
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
  },
  window: {
    state: () => ipcRenderer.invoke('avyra-window:state'),
    setFullScreen: (on: boolean) => ipcRenderer.invoke('avyra-window:set-fullscreen', on),
    setMini: (options: { on: boolean; onTop: boolean; lyrics: boolean }) => ipcRenderer.invoke('avyra-window:set-mini', options),
    onStateChange: (callback: (state: { maximized: boolean; fullscreen: boolean }) => void) => {
      const handler = (_event: unknown, value: { maximized: boolean; fullscreen: boolean }) => callback(value);
      ipcRenderer.on('avyra-desktop:window-state', handler);
      return () => ipcRenderer.removeListener('avyra-desktop:window-state', handler);
    },
  },
  openExternal: (url: string) => ipcRenderer.send('avyra-desktop:open-external', url),
  // Bit-Perfect (WASAPI Exclusive) is Windows-only: elsewhere the page sees no bridge and keeps shared output.
  exclusiveAudio: process.platform !== 'win32' ? undefined : {
    supported: () => ipcRenderer.invoke('avyra-exclusive:supported'),
    capabilities: () => ipcRenderer.invoke('avyra-exclusive:capabilities'),
    listDevices: () => ipcRenderer.invoke('avyra-exclusive:devices'),
    state: () => ipcRenderer.invoke('avyra-exclusive:state'),
    start: (options: unknown) => ipcRenderer.invoke('avyra-exclusive:start', options),
    pause: () => ipcRenderer.invoke('avyra-exclusive:pause'),
    resume: () => ipcRenderer.invoke('avyra-exclusive:resume'),
    seek: (sec: number) => ipcRenderer.invoke('avyra-exclusive:seek', sec),
    stop: () => ipcRenderer.invoke('avyra-exclusive:stop'),
    onStateChange: (callback: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => callback(state);
      ipcRenderer.on('avyra-exclusive:state', handler);
      return () => ipcRenderer.removeListener('avyra-exclusive:state', handler);
    },
  },
});

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (!isBridgeRequest(event.data)) return;
  const request = event.data;
  ipcRenderer
    .invoke('avyra-bridge:call', request)
    .then((response: unknown) => {
      if (response) window.postMessage(response, location.origin);
    })
    .catch((error: unknown) => window.postMessage(errorResponse(request.id, 'internal', String(error)), location.origin));
});

ipcRenderer.on('avyra-bridge:event', (_event, payload: BridgeEvent) => {
  const message: BridgeEventMessage = { channel: BRIDGE_CHANNEL, direction: 'event', payload };
  window.postMessage(message, location.origin);
});
