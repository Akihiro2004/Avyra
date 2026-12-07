import { create } from 'zustand';
import { desktop } from '@/desktop';
import { useUi } from '@/state/ui';

/**
 * The desktop app's mini player: the same window shrunk to a small player
 * (web/desktop/src/main.ts, setMini), so playback never moves anywhere. Its
 * two choices, floating above other apps and showing lyrics, are remembered.
 */
interface MiniPlayer {
  mini: boolean;
  onTop: boolean;
  lyrics: boolean;
}

const KEY = 'avyra:mini-player';

function saved(): Pick<MiniPlayer, 'onTop' | 'lyrics'> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<MiniPlayer>;
    return { onTop: v.onTop !== false, lyrics: v.lyrics === true };
  } catch {
    return { onTop: true, lyrics: false };
  }
}

export const useMiniPlayer = create<MiniPlayer>()(() => ({ mini: false, ...saved() }));

/** Only the desktop app can shrink its window. */
export const miniPlayerAvailable = () => !!desktop?.window?.setMini;

function apply(change: Partial<MiniPlayer>): void {
  const next = { ...useMiniPlayer.getState(), ...change };
  // The page draws the mini player first, then the window shrinks around it (and the other way back).
  useMiniPlayer.setState(next);
  localStorage.setItem(KEY, JSON.stringify({ onTop: next.onTop, lyrics: next.lyrics }));
  void desktop?.window?.setMini?.({ on: next.mini, onTop: next.onTop, lyrics: next.lyrics });
}

export const setMiniPlayer = (mini: boolean) => {
  if (!miniPlayerAvailable()) return;
  // The full-screen player belongs to the big window.
  if (mini && useUi.getState().fullScreen) useUi.getState().setFullScreen(false);
  apply({ mini });
};
export const toggleMiniPlayer = () => setMiniPlayer(!useMiniPlayer.getState().mini);
export const setMiniOnTop = (onTop: boolean) => apply({ onTop });
export const setMiniLyrics = (lyrics: boolean) => apply({ lyrics });
