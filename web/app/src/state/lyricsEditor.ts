import { create } from 'zustand';
import { useUi } from './ui';

/** The song the lyrics editor is open on (shell/LyricsEditor.tsx), or null. Its code loads on first open. */
export interface LyricsEditorTarget {
  videoId: string;
  title: string;
  artist: string;
}

export const useLyricsEditor = create<{ target: LyricsEditorTarget | null }>()(() => ({ target: null }));

export function openLyricsEditor(target: LyricsEditorTarget): void {
  // It takes the whole window; the full-screen player steps aside.
  useUi.getState().setFullScreen(false);
  useLyricsEditor.setState({ target });
}

export const closeLyricsEditor = () => useLyricsEditor.setState({ target: null });
