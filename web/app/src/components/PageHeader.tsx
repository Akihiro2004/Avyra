import type { ReactNode } from 'react';
import { BackButton } from './BackButton';

/**
 * The page title row (report §1, `.header-nav`), with a way back on sub-pages.
 * It stays at the top as the page scrolls, on a frosted band that fades in
 * (styles/global.css, .page-header).
 */
/** [actions]: buttons beside the title (All Playlists' New Playlist). */
export function PageHeader({ title, back = false, fallback, actions }: { title: string; back?: boolean; fallback?: string; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div className="page-header-band" aria-hidden="true" />
      <div className="relative mx-(--body-gutter) flex items-center gap-3 pt-8">
        {back && <BackButton fallback={fallback} />}
        <h1 className="page-header-title min-w-0 type-header-emphasized">{title}</h1>
        {actions}
      </div>
    </div>
  );
}
