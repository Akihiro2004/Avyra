import { useMutation, useQuery } from '@tanstack/react-query';
import type { Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { queryClient } from '@/lib/queryClient';

/**
 * The desktop app's own API (web/desktop/src/preload.ts), present only when
 * the site runs there. The bridge itself goes through window messages, as
 * with the extension; this is just the app's window behaviour.
 */
export interface DesktopSettings {
  /** Closing the window keeps Avyra running in the system tray (the menu bar on macOS). */
  closeToTray: boolean;
}

export interface SavedPlayback {
  accountId: string | null;
  track: Track;
  positionSec: number;
  durationSec: number;
  source: QueueSource | null;
  savedAt: number;
}

export interface DownloadEntry {
  videoId: string;
  file: string;
  bytes: number;
  savedAt: number;
  track: Track | null;
}

/** A song in Local Music: a Track, with where its file is. */
export type LocalTrack = Track & {
  local: { path: string; ext: string; year: number | null; albumArtist: string | null; addedAt: number };
};

export interface LocalLibrary {
  folders: string[];
  tracks: LocalTrack[];
  scannedAt: number;
  scanning: boolean;
}

/** Lyrics on this computer (web/desktop/src/lyricsFiles.ts): imported, a sidecar .lrc, or the song's tags. */
export interface LocalLyricsFile {
  text: string;
  from: 'imported' | 'sidecar' | 'tags';
}

/** The desktop app's updater (web/desktop/src/updater.ts): GitHub releases, checked by SHA-256. */
export interface UpdateState {
  current: string;
  supported: boolean;
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error';
  version: string | null;
  progress: number | null;
  error: string | null;
  notesUrl: string | null;
  checkedAt: number | null;
}

export interface CacheStats {
  bytes: number;
  count: number;
  /** 0 is off. */
  limit: number;
}

interface WindowControls {
  minimize(): void;
  maximize(): void;
  close(): void;
}

interface DesktopWindow {
  state(): Promise<{ maximized: boolean; fullscreen: boolean }>;
  setFullScreen(on: boolean): Promise<boolean>;
  onStateChange?(callback: (state: { maximized: boolean; fullscreen: boolean }) => void): () => void;
  /** The mini player: the window shrunk to a small player, floating above other apps when [onTop]. */
  setMini?(options: { on: boolean; onTop: boolean; lyrics: boolean }): Promise<{ mini: boolean; onTop: boolean } | null>;
}

/**
 * From the taskbar buttons and the tray menu: the five transport actions,
 * plus `repeat:off|all|one`, `volume:<0..1>`, `toggleMute` and `toggleMini`.
 */
export type ThumbarAction = string;

export interface ThumbarState {
  hasTrack: boolean;
  playing: boolean;
  hasNext: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  /** For the tray's menu and tooltip. */
  title: string;
  artist: string;
  volume: number;
  muted: boolean;
  mini: boolean;
}

interface DesktopApi {
  platform: string;
  settings: {
    get(): Promise<DesktopSettings>;
    set(change: Partial<DesktopSettings>): Promise<DesktopSettings>;
  };
  paths?: {
    root(): Promise<string>;
  };
  downloads?: {
    /**
     * Saves into Music/Avyra/downloads; the full path, or null when refused.
     * With [videoId] it's kept as that track's download and plays offline.
     */
    save(name: string, extension: string, bytes: Uint8Array, videoId?: string, track?: Track): Promise<string | null>;
    /** Shows a saved file in the file manager (the folder, given null). */
    reveal(path: string | null): Promise<boolean>;
    list?(): Promise<DownloadEntry[]>;
    remove?(videoId: string): Promise<boolean>;
  };
  local?: {
    /** Songs kept on this computer, id → file extension. */
    ids(): Promise<{ downloads: Record<string, string>; cached: Record<string, string>; library: Record<string, string> } | null>;
  };
  updates?: {
    state(): Promise<UpdateState | null>;
    check(): Promise<UpdateState | null>;
    install(): Promise<boolean>;
    onState(callback: (state: UpdateState) => void): () => void;
  };
  library?: {
    get(): Promise<LocalLibrary | null>;
    scan(): Promise<LocalLibrary | null>;
    addFolder(): Promise<LocalLibrary | null>;
    removeFolder(folder: string): Promise<LocalLibrary | null>;
    reveal(videoId: string): Promise<boolean>;
  };
  lyrics?: {
    file(videoId: string): Promise<LocalLyricsFile | null>;
    imported(videoId: string): Promise<LocalLyricsFile | null>;
    import(videoId: string): Promise<LocalLyricsFile | null>;
    removeImported(videoId: string): Promise<boolean>;
    /** The lyrics editor: save as this song's imported lyrics, or write an .lrc where the listener picks. */
    save?(videoId: string, text: string): Promise<boolean>;
    export?(videoId: string, text: string, name: string): Promise<boolean>;
  };
  cache?: {
    put(videoId: string, extension: string, bytes: Uint8Array): Promise<boolean>;
    stats(): Promise<CacheStats | null>;
    setLimit(limit: number): Promise<CacheStats | null>;
    clear(): Promise<CacheStats | null>;
    imageSize(): Promise<number | null>;
    clearImages(): Promise<number | null>;
  };
  config?: {
    get(): Promise<Record<string, unknown>>;
    set(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  /** The listener's own playlists and albums (data/music/collections.ts). */
  collections?: {
    get(): Promise<unknown>;
    set(data: unknown): Promise<boolean>;
  };
  playback?: {
    get(): Promise<SavedPlayback | null>;
    set(state: SavedPlayback): Promise<SavedPlayback | null>;
    saveNow(state: SavedPlayback): void;
    updateThumbar?(state: ThumbarState): void;
    onThumbarAction?(callback: (action: ThumbarAction) => void): () => void;
  };
  windowControls?: WindowControls;
  window?: DesktopWindow;
}

export const desktop: DesktopApi | null =
  typeof window !== 'undefined' ? ((window as { avyraDesktop?: DesktopApi }).avyraDesktop ?? null) : null;

const settingsKey = ['desktop', 'settings'] as const;

export function useDesktopSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: () => desktop!.settings.get(), enabled: !!desktop, staleTime: Infinity });
}

export function useSetDesktopSettings() {
  return useMutation({
    mutationFn: (change: Partial<DesktopSettings>) => desktop!.settings.set(change),
    onMutate: (change) => {
      const before = queryClient.getQueryData<DesktopSettings>(settingsKey);
      if (before) queryClient.setQueryData(settingsKey, { ...before, ...change });
      return before;
    },
    onSuccess: (settings) => queryClient.setQueryData(settingsKey, settings),
    onError: (_error, _change, before) => before && queryClient.setQueryData(settingsKey, before),
  });
}
