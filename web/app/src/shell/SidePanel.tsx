import { lazy, Suspense } from 'react';
import { useUi } from '@/state/ui';
import { PartyPanel } from './PartyPanel';
import { UpNext } from './UpNext';

// am-lyrics is large; it loads the first time the panel opens (prompt §3).
const LyricsPanel = lazy(() => import('./LyricsPanel').then((m) => ({ default: m.LyricsPanel })));

/** Up Next / Lyrics glass panel (report §7). */
export function SidePanel({ suppressed = false }: { suppressed?: boolean }) {
  const panel = useUi((s) => s.sidePanel);
  // Hidden under the full-screen player, which has its own lyrics: one am-lyrics at a time.
  const fullScreen = useUi((s) => s.fullScreen);
  if (!panel || fullScreen || suppressed) return null;

  return (
    <aside
      className="absolute inset-y-0 right-0 z-(--z-web-chrome) flex w-(--side-panel-width) sm:max-[999px]:bottom-[calc(var(--player-pill-height)+var(--player-bottom-offset)+12px)] sm:max-[999px]:rounded-bl-[18px] sm:max-[999px]:overflow-hidden animate-slide-in flex-col glass-material shadow-glass will-change-transform [contain:layout_style] max-sm:w-full"
      aria-label={panel === 'up-next' ? 'Up Next' : panel === 'party' ? 'Listen Together' : 'Lyrics'}
    >
      {panel === 'up-next' ? (
        <UpNext sidePanel />
      ) : panel === 'party' ? (
        <PartyPanel />
      ) : (
        <Suspense fallback={null}>
          <LyricsPanel />
        </Suspense>
      )}
    </aside>
  );
}
