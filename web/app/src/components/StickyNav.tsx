import type { CSSProperties } from 'react';
import { BackButton } from './BackButton';

/**
 * The bar that stays at the top of a detail page (album, playlist, artist),
 * as Apple's collapsing navigation bar does: the back button is always there;
 * once the page's own big title has scrolled away ([from]→[to] pixels of
 * scrolling), a frosted bar with a hairline fades in behind it and a compact
 * copy of the title slides in beside it. Scroll-driven, in CSS
 * (styles/global.css, .sticky-nav): nothing runs as you scroll.
 */
export function StickyNav({
  title,
  from,
  to,
  overlay = false,
  className = '',
}: {
  title: string;
  /** Scroll offsets, in px, over which the bar and title appear. */
  from: number;
  to: number;
  /** Over a photograph: the frosted-glass back button. */
  overlay?: boolean;
  className?: string;
}) {
  return (
    <div className={`sticky-nav ${className}`} style={{ '--nav-from': `${from}px`, '--nav-to': `${to}px` } as CSSProperties}>
      <div className="sticky-nav-band" aria-hidden="true" />
      <div className="relative mx-(--body-gutter) flex h-full items-center gap-3">
        <BackButton variant={overlay ? 'overlay' : 'default'} />
        <span className="sticky-nav-title min-w-0 truncate type-title-3-emphasized" aria-hidden="true">
          {title}
        </span>
      </div>
    </div>
  );
}
