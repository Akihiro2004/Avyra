import { PageHeader } from '@/components/PageHeader';
import { CircleLockup, SquareLockup } from '@/components/music/Lockups';
import { ShelfTitle, TrackShelf } from '@/components/music/ShelfView';
import { EmptyState, NeedsExtension } from '@/components/music/States';
import { shelfSection } from '@/components/shelf';
import { useLibrary, useSignedIn, useYouTubeReady } from '@/data/music/queries';
import { useYtAuth } from '@/extension/useYtAuth';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';

const SONGS_SOURCE = { title: 'Songs', type: 'library' as const, id: 'songs' };

/**
 * A wrapping grid that shows at most two rows, however wide the window: rows
 * past the second are sized to nothing and clipped. The full list is a title away.
 */
const twoRows = 'mx-(--body-gutter) grid grid-rows-[auto_auto] auto-rows-[0] overflow-hidden gap-x-5 *:pb-6';
// Literal, so Tailwind finds them.
const albumGrid = `${twoRows} grid-cols-[repeat(auto-fill,minmax(150px,1fr))]`;
const artistGrid = `${twoRows} grid-cols-[repeat(auto-fill,minmax(112px,1fr))]`;

/**
 * Artists, Albums and Songs on one page, each in its
 * own shape (songs in rows, albums as covers, artists as circles), two rows of
 * each at most. Each title opens the full list.
 */
export default function CollectionPage() {
  const { missing } = useYouTubeReady();
  const auth = useYtAuth();
  const signedIn = useSignedIn();
  const artists = useLibrary('artists');
  const albums = useLibrary('albums');
  const songs = useLibrary('songs');

  if (missing) return <NeedsExtension what="your library" />;
  if (auth.state === 'ready' && !signedIn) {
    return (
      <>
        <PageHeader title="Collection" />
        <EmptyState
          title="Sign in to see your collection"
          detail="Avyra uses the YouTube Music account this browser is signed in to. Sign in on music.youtube.com, then come back."
        />
      </>
    );
  }

  const artistItems = artists.data?.pages[0]?.data.grid ?? [];
  const albumItems = albums.data?.pages[0]?.data.grid ?? [];
  const songItems = songs.data?.pages[0]?.data.tracks ?? [];
  const loaded = artists.data && albums.data && songs.data;
  if (!loaded) {
    return (
      <>
        <PageHeader title="Collection" />
        <ShelfSkeleton kind="tracks" />
        <ShelfSkeleton kind="square" />
        <ShelfSkeleton kind="circle" />
      </>
    );
  }
  if (!artistItems.length && !albumItems.length && !songItems.length) {
    return (
      <>
        <PageHeader title="Collection" />
        <EmptyState title="Nothing here yet" detail="Songs you like, albums you save and artists you follow show up here." />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Collection" />

      {songItems.length > 0 && (
        <TrackShelf title="Recently Liked Songs" to="/library/songs" tracks={songItems.slice(0, 32)} source={SONGS_SOURCE} />
      )}

      {albumItems.length > 0 && (
        <section className={shelfSection} aria-label="Albums">
          <ShelfTitle title="Albums" to="/library/albums" />
          <ul className={albumGrid}>
            {albumItems.map((item, i) => (
              <li key={`${item.id}-${i}`} className="min-w-0">
                <SquareLockup item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {artistItems.length > 0 && (
        <section className={`${shelfSection} pb-10`} aria-label="Artists">
          <ShelfTitle title="Artists" to="/library/artists" />
          <ul className={artistGrid}>
            {artistItems.map((item, i) => (
              <li key={`${item.id}-${i}`} className="min-w-0">
                <CircleLockup item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
