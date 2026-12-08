import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { create } from 'zustand';
import type { MusicItem, Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';

/**
 * Right-click menus (shell/ContextMenuHost.tsx). An item says what it is with
 * [openContextMenu]; empty space has no menu, and text fields and selected
 * text keep the system's Cut / Copy / Paste (desktop main.ts).
 */
export type ContextTarget =
  /** A song anywhere: the same list as its ⋯ button. */
  | { kind: 'track'; track: Track; source?: QueueSource | null; nowPlaying?: boolean; lead?: ReactNode; play?: () => void }
  /** An album, playlist or artist card. */
  | { kind: 'item'; item: MusicItem }
  /** Several selected songs (state/trackSelection.ts). */
  | { kind: 'tracks'; tracks: Track[]; source: QueueSource | null };

interface ContextMenuState {
  at: { x: number; y: number } | null;
  target: ContextTarget | null;
  /** Bumped per open, so a second right-click replaces the menu rather than morphing the old one. */
  id: number;
}

export const useContextMenu = create<ContextMenuState>()(() => ({ at: null, target: null, id: 0 }));

/** An item's onContextMenu: its menu at the pointer, in place of the app's. */
export function openContextMenu(event: ReactMouseEvent | MouseEvent, target: ContextTarget): void {
  event.preventDefault();
  event.stopPropagation();
  useContextMenu.setState((s) => ({ at: { x: event.clientX, y: event.clientY }, target, id: s.id + 1 }));
}

export const closeContextMenu = () => useContextMenu.setState({ at: null, target: null });
