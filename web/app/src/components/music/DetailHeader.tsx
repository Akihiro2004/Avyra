import { Check, Plus, Shuffle, Square } from 'lucide-react';
import { NOT_ALLOWED, partyLabels, usePartyMenu } from '@/party/partyMenu';
import { useState } from 'react';
import { StickyNav } from '@/components/StickyNav';
import { PrefetchLink } from '@/components/PrefetchLink';
import { DownloadIcon } from '@/components/icons/MenuIcons';
import { PlayIcon } from '@/components/icons/Transport';
import { desktop } from '@/desktop';
import { downloadAll, useDownloads } from '@/playback/download';
import { useLocalAudio } from '@/playback/localAudio';
import { useSetListSaved, useSignedIn } from '@/data/music/queries';
import type { QueueSource } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import type { AppleMotion } from '@/data/apple/motionArt';
import type { HeaderInfo, Track } from '@/data/music/types';
import { HIGHEST_SQUARE_SIZE } from '@/lib/artwork';
import { Artwork } from './Artwork';
import { DescriptionText } from './DescriptionText';
import { ExplicitBadge } from './ExplicitBadge';
import { MotionArtwork } from './MotionArtwork';
import { isQueueSourceCurrent } from './nowPlayingMatch';
import { PlayingIndicator } from './PlayingIndicator';
import { artistHref } from './links';

interface DetailHeaderProps {
  info: HeaderInfo;
  onPlay: () => void;
  onShuffle: () => void;
  canPlay: boolean;
  /** More actions after the library toggle (a Spotify playlist's Import). */
  extra?: React.ReactNode;
  /** Actions aligned on the right side of the header actions bar, parallel to the artwork. */
  rightActions?: React.ReactNode;
  /** Apple's motion artwork for an album, over the cover once it plays. */
  motion?: AppleMotion | null;
  /** Queue context source for showing the now-playing badge on this playlist/album header. */
  source?: QueueSource;
  /** Download all (desktop app): the list's songs, and every page of them when [complete] is false. */
  download?: { id: string; tracks: Track[]; complete: boolean; loadAll: () => Promise<Track[]> };
}

/** Shuffle (circle) · Play (pill), report §14; also the Spotify playlist's Import button. */
export const detailButton = {
  pill: 'inline-flex h-9 min-w-[150px] items-center justify-center gap-1.5 rounded-pill bg-pill-bg px-3 type-title-3-emphasized text-pill disabled:opacity-40 enabled:hover:opacity-90',
  circle:
    'grid size-9 place-items-center rounded-full border-[0.75px] border-quaternary bg-quinary text-primary disabled:opacity-40 enabled:hover:bg-quaternary',
};

/**
 * Album and playlist header (report §3, §14): artwork with its glow, title,
 * artist, metadata, a three-line description, then Shuffle · Play.
 */
export function DetailHeader({ info, onPlay, onShuffle, canPlay, extra, rightActions, motion, source, download }: DetailHeaderProps) {
  const party = usePartyMenu();
  const labels = partyLabels(party.inParty);
  const [expanded, setExpanded] = useState(false);
  const signedIn = useSignedIn();
  const setSaved = useSetListSaved();
  const library = signedIn ? info.library : null;
  // The full-screen player covers the page: its motion artwork holds still under it.
  const covered = useUi((s) => s.fullScreen);
  const isCurrent = usePlayer((s) => {
    if (!s.nowPlaying || !source || (source.type !== 'playlist' && source.type !== 'album')) return false;
    const activeSource = s.queue[s.index]?.source ?? null;
    return isQueueSourceCurrent(activeSource, source.type, source.id);
  });
  const isPlaying = usePlayer((s) => isCurrent && (s.status === 'playing' || s.status === 'buffering'));
  return (
    <>
      {/* The back button stays; the album's name joins it in a frosted bar once the big title scrolls away. */}
      <StickyNav title={info.title} from={110} to={170} className="mt-2" />
      {/* Artwork beside the headings, description and actions; stacked and centred below 768px. */}
      <div className="mx-(--body-gutter) mb-10 grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_1fr_auto] gap-x-[34px] pt-1 [grid-template-areas:'artwork_headings'_'artwork_description'_'artwork_actions'] max-md:grid-cols-[1fr] max-md:grid-rows-[auto] max-md:justify-items-center max-md:pt-3 max-md:text-center max-md:[grid-template-areas:'artwork'_'headings'_'actions'_'description']">
        <div className="relative w-[270px] self-start rounded-artwork-lg shadow-[0_10px_20px_0_var(--radiosityShadowColor)] [grid-area:artwork] max-lg:w-[220px] max-md:w-[min(270px,70vw)]">
          {info.thumbnail && (
            // A blurred copy behind the artwork: Apple's radiosity glow.
            <div className="absolute inset-0 -z-1 scale-88 opacity-30 blur-[20px] saturate-200" aria-hidden="true">
              <Artwork src={info.thumbnail} displayWidth={80} radius="var(--radius-artwork-large)" />
            </div>
          )}
          <Artwork src={info.thumbnail} displayWidth={HIGHEST_SQUARE_SIZE} radius="var(--radius-artwork-large)" eager />
          {/* Apple's motion artwork, over the cover once it's playing. */}
          {motion && (
            <MotionArtwork
              key={motion.url}
              motion={motion}
              className="absolute inset-0 size-full rounded-artwork-lg object-cover opacity-0 transition-opacity duration-600 ease-in data-ready:opacity-100"
              playing={!covered}
            />
          )}
          {isCurrent && (
            <PlayingIndicator playing={isPlaying} className="pointer-events-none absolute right-3 bottom-3 z-2" />
          )}
        </div>
        <div className="flex flex-col pt-[37px] [grid-area:headings] max-md:items-center max-md:pt-5">
          <h1 className="flex items-center type-large-title-emphasized leading-[30px] max-md:justify-center">
            {info.title}
            {info.explicit && <ExplicitBadge size={16} />}
          </h1>
          {info.artists.length > 0 && (
            <div className="type-large-title leading-[30px] text-primary">
              {info.artists.map((artist, i) => {
                const href = artistHref(artist.id);
                return (
                  <span key={`${artist.name}-${i}`}>
                    {i > 0 && ', '}
                    {href ? (
                      <PrefetchLink to={href} className="hover:underline">
                        {artist.name}
                      </PrefetchLink>
                    ) : (
                      artist.name
                    )}
                  </span>
                );
              })}
            </div>
          )}
          <div className="mt-1 type-callout-emphasized text-secondary">{[info.subtitle, info.meta].filter(Boolean).join(' · ')}</div>
        </div>
        {info.description && (
          <div className="mt-[38px] flex max-w-[440px] items-end type-body-tall text-secondary [grid-area:description] max-md:mt-5">
            <p className={expanded ? 'min-w-0 whitespace-pre-line' : 'min-w-0 line-clamp-3'}>
              <DescriptionText text={info.description} />
            </p>
            {!expanded && info.description.length > 180 && (
              <button className="shrink-0 ps-[5px] type-subhead-emphasized text-primary" onClick={() => setExpanded(true)}>
                MORE
              </button>
            )}
          </div>
        )}
        <div className="mt-3.5 flex flex-wrap items-center gap-3.5 self-end [grid-area:actions] max-md:mt-5 max-md:justify-center">
          <button
            className={detailButton.circle}
            aria-label={labels.shuffle}
            title={party.canPlayNow ? labels.shuffle : NOT_ALLOWED}
            onClick={onShuffle}
            disabled={!canPlay || !party.canPlayNow}
          >
            <Shuffle size={18} strokeWidth={2.2} />
          </button>
          <button
            className={detailButton.pill}
            title={party.canPlayNow ? undefined : NOT_ALLOWED}
            onClick={onPlay}
            disabled={!canPlay || !party.canPlayNow}
          >
            <PlayIcon size={18} />
            <span>{labels.play}</span>
          </button>
          {library && (
            <button
              className={detailButton.circle}
              aria-label={library.saved ? 'Remove from Library' : 'Add to Library'}
              aria-pressed={library.saved}
              title={library.saved ? 'In your library' : 'Add to Library'}
              disabled={setSaved.isPending}
              onClick={() => setSaved.mutate({ playlistId: library.playlistId, saved: !library.saved })}
            >
              {library.saved ? <Check size={18} strokeWidth={2.4} /> : <Plus size={18} strokeWidth={2.4} />}
            </button>
          )}
          {download && <DownloadAllButton {...download} />}
          {extra}
          {rightActions && <div className="flex items-center gap-2.5 md:ml-auto">{rightActions}</div>}
        </div>
      </div>
    </>
  );
}

/** Download all, beside Play: a ring fills as the songs save; pressed again, it stops. */
function DownloadAllButton({ id: listKey, tracks, complete, loadAll }: NonNullable<DetailHeaderProps['download']>) {
  const batch = useDownloads((s) => (s.batch?.key === listKey ? s.batch : null));
  const kept = useLocalAudio((s) => s.downloads);
  if (!desktop?.downloads) return null;
  const wanted = tracks.filter((t) => !t.unavailable && !t.videoId.startsWith('src:local::'));
  const allKept = complete && wanted.length > 0 && wanted.every((t) => t.videoId in kept);
  if (batch) {
    const fraction = batch.total ? batch.done / batch.total : 0;
    return (
      <button
        className={`${detailButton.circle} relative text-key`}
        aria-label="Stop downloading"
        title={batch.total ? `Downloading ${batch.done + 1} of ${batch.total} · press to stop` : 'Getting the songs…'}
        onClick={() => void downloadAll(listKey, loadAll)}
      >
        <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(fraction, 0.04) * 100.53} 100.53`}
            className="transition-[stroke-dasharray] duration-300"
          />
        </svg>
        <Square size={11} fill="currentColor" strokeWidth={0} />
      </button>
    );
  }
  return (
    <button
      className={`${detailButton.circle} ${allKept ? 'text-key' : ''}`}
      aria-label={allKept ? 'Downloaded' : 'Download all'}
      title={allKept ? 'Downloaded: plays offline' : 'Download all'}
      disabled={allKept || !wanted.length}
      onClick={() => void downloadAll(listKey, loadAll)}
    >
      <DownloadIcon size={18} />
    </button>
  );
}
