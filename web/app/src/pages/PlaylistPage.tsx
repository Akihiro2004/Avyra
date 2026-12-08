import { useCallback } from 'react';
import { useParams } from 'react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { DetailHeader, detailButton } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { EmptyState } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { isLocalPlaylistId } from '@/data/music/collections';
import { openCollectionDialog } from '@/shell/CollectionDialogs';
import { usePlaylist, useYouTubeReady } from '@/data/music/queries';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { detailFooter } from './pageStyles';

/** A playlist (report §14): header, then the artwork track list, loading on as you scroll. */
export default function PlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const playlist = usePlaylist(id);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const onNearEnd = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (missing && !isLocalPlaylistId(id)) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const tracks = playlist.data.pages.flatMap((page) => page.tracks);
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  const own = isLocalPlaylistId(id);
  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={tracks.length > 0}
        onPlay={() => playList(tracks, 0, context)}
        onShuffle={() => shuffleList(tracks, context)}
        extra={
          own && (
            <>
              <button type="button" className={detailButton.circle} aria-label="Edit playlist" title="Edit" onClick={() => openCollectionDialog({ kind: 'edit-playlist', id })}>
                <Pencil size={15} />
              </button>
              <button type="button" className={detailButton.circle} aria-label="Delete playlist" title="Delete" onClick={() => openCollectionDialog({ kind: 'delete-playlist', id })}>
                <Trash2 size={15} />
              </button>
            </>
          )
        }
        download={{
          id: `playlist:${id}`,
          tracks,
          complete: !hasNextPage,
          loadAll: async () => {
            // Every page, not only those scrolled to.
            let pages = playlist.data?.pages ?? [];
            for (let more = hasNextPage; more; ) {
              const next = await fetchNextPage();
              if (next.isError) break;
              pages = next.data?.pages ?? pages;
              more = next.hasNextPage;
            }
            return pages.flatMap((page) => page.tracks);
          },
        }}
      />
      {own && !tracks.length && (
        <EmptyState title="No songs yet" detail="Right-click any song, or a selection, and choose Add to playlist. Your Local Music files can go here too." />
      )}
      {(tracks.length > 0 || !own) && <TrackList tracks={tracks} variant="playlist" onNearEnd={onNearEnd} source={context.source} />}
      {isFetchingNextPage && <div className="flex justify-center py-5 type-callout text-secondary">Loading more songs…</div>}
      {playlist.isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
      <footer className={detailFooter}>
        <p>{header.meta}</p>
      </footer>
    </>
  );
}
