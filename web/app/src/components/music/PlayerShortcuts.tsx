import { create } from 'zustand';
import type { ReactNode } from 'react';
import { AddToPlaylistIcon, DownloadIcon, RadioIcon, ShareIcon, SleepTimerIcon } from '@/components/icons/MenuIcons';
import { StarIcon } from '@/components/icons/Transport';
import { useSignedIn } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { isAddonKey } from '@/addons/resolve';
import { downloadTrack, useDownloads } from '@/playback/download';
import { isLocalMusicKey, useIsDownloaded } from '@/playback/localAudio';
import { usePlayer } from '@/state/player';
import { copyText, toast } from '@/state/toast';
import { FavoriteButton } from './FavoriteButton';
import { shareUrl, TrackMenu } from './TrackMenu';

/*
 * Player shortcuts, as on the phone (PlayerShortcut.kt): up to two buttons of
 * the listener's choosing beside the player's ⋯, Favorite by default.
 */

export const PLAYER_SHORTCUTS = ['favorite', 'download', 'add-to-playlist', 'start-radio', 'share', 'sleep-timer'] as const;
export type PlayerShortcut = (typeof PLAYER_SHORTCUTS)[number];
export const MAX_SHORTCUTS = 2;
const DEFAULT: PlayerShortcut[] = ['favorite'];
const KEY = 'avyra:player-shortcuts';

export const SHORTCUT_INFO: Record<PlayerShortcut, { label: string; icon: (size: number) => ReactNode }> = {
  favorite: { label: 'Favorite', icon: (size) => <StarIcon size={size} /> },
  download: { label: 'Download', icon: (size) => <DownloadIcon size={size} /> },
  'add-to-playlist': { label: 'Add to playlist', icon: (size) => <AddToPlaylistIcon size={size} /> },
  'start-radio': { label: 'Start radio', icon: (size) => <RadioIcon size={size} /> },
  share: { label: 'Share', icon: (size) => <ShareIcon size={size} /> },
  'sleep-timer': { label: 'Sleep timer', icon: (size) => <SleepTimerIcon size={size} /> },
};

/** Stored list → shortcuts: nothing stored is the default, unknown names and repeats drop, at most two. */
export function parseShortcuts(stored: string | null): PlayerShortcut[] {
  if (stored === null) return DEFAULT;
  let list: unknown;
  try {
    list = JSON.parse(stored);
  } catch {
    return DEFAULT;
  }
  if (!Array.isArray(list)) return DEFAULT;
  return [...new Set(list)].filter((s): s is PlayerShortcut => PLAYER_SHORTCUTS.includes(s)).slice(0, MAX_SHORTCUTS);
}

/** Adds [s] at the end or removes it; a tap with the row full does nothing. */
export function toggleShortcut(current: PlayerShortcut[], s: PlayerShortcut): PlayerShortcut[] {
  if (current.includes(s)) return current.filter((c) => c !== s);
  return current.length >= MAX_SHORTCUTS ? current : [...current, s];
}

export const usePlayerShortcuts = create<PlayerShortcut[]>()(() => parseShortcuts(localStorage.getItem(KEY)));
export function setPlayerShortcuts(list: PlayerShortcut[]): void {
  localStorage.setItem(KEY, JSON.stringify(list));
  usePlayerShortcuts.setState(list, true);
}

function DownloadButton({ track, className, size }: { track: Track; className?: string; size: number }) {
  const progress = useDownloads((s) => s.active[track.videoId]);
  const downloaded = useIsDownloaded(track.videoId);
  const busy = progress !== undefined;
  if (downloaded) {
    // Kept: the button says so; the ⋯ menu removes it.
    return (
      <button className={`${className ?? ''} text-key`} aria-label="Downloaded" title="Downloaded: plays offline" aria-pressed disabled>
        <DownloadIcon size={size} />
      </button>
    );
  }
  return (
    <button
      className={className}
      aria-label={busy ? `Downloading ${Math.round(progress * 100)}%` : 'Download'}
      title={busy ? `Downloading… ${Math.round(progress * 100)}%` : 'Download'}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        void downloadTrack(track);
      }}
    >
      <DownloadIcon size={size} />
    </button>
  );
}

/** The chosen shortcuts for the playing [track], in the listener's order. */
export function PlayerShortcuts({ track, className, size = 18 }: { track: Track | null; className?: string; size?: number }) {
  const shortcuts = usePlayerShortcuts();
  const signedIn = useSignedIn();
  if (!track) return null;
  const addon = isAddonKey(track.videoId);
  const button = (s: PlayerShortcut, onClick: () => void) => (
    <button
      key={s}
      className={className}
      aria-label={SHORTCUT_INFO[s].label}
      title={SHORTCUT_INFO[s].label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {SHORTCUT_INFO[s].icon(size)}
    </button>
  );
  const menu = (s: PlayerShortcut, view: 'playlists' | 'sleep-timer') => (
    <TrackMenu
      key={s}
      track={track}
      className={className}
      placement="above-end"
      variant="now-playing"
      initialView={view}
      icon={SHORTCUT_INFO[s].icon(size)}
      label={SHORTCUT_INFO[s].label}
    />
  );

  return shortcuts.map((s) => {
    switch (s) {
      case 'favorite':
        return <FavoriteButton key={s} videoId={track.videoId} className={className} size={size} />;
      case 'download':
        return isLocalMusicKey(track.videoId) ? null : <DownloadButton key={s} track={track} className={className} size={size} />;
      case 'add-to-playlist':
        return signedIn && !addon ? menu(s, 'playlists') : null;
      case 'start-radio':
        return addon
          ? null
          : button(s, () => usePlayer.getState().startRadio(track).catch(() => toast('Couldn’t start a radio for this song')));
      case 'share':
        return addon ? null : button(s, () => void copyText(shareUrl(track.videoId), 'Link copied'));
      case 'sleep-timer':
        return menu(s, 'sleep-timer');
    }
  });
}
