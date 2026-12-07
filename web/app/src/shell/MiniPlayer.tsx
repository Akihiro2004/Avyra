import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Maximize2, Pin, PinOff, X } from 'lucide-react';
import { BackwardIcon, ForwardIcon, LyricsActiveIcon, LyricsIcon, PlayPauseIcon } from '@/components/icons/Transport';
import { desktop } from '@/desktop';
import { sizedArtwork } from '@/lib/artwork';
import { useLyricsOffset } from '@/lyrics/local';
import { useLyrics } from '@/lyrics/useLyrics';
import { setMiniLyrics, setMiniOnTop, setMiniPlayer, useMiniPlayer } from '@/state/miniPlayer';
import { getPlayhead, usePlayer } from '@/state/player';
import { clock } from './useScrubber';

const drag = { WebkitAppRegion: 'drag' } as CSSProperties;
const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties;

const chip =
  'inline-grid size-7 place-items-center rounded-full text-white/70 transition-colors duration-150 hover:bg-white/12 hover:text-white aria-pressed:text-white';
const transport =
  'inline-grid size-8 place-items-center rounded-full text-white transition-[background-color,transform] duration-150 hover:bg-white/12 active:scale-90 disabled:opacity-35';

/** The song's position, a few times a second: enough for the bar and the lyric line. */
function usePosition(): number {
  const [sec, setSec] = useState(() => getPlayhead()?.sec ?? 0);
  useEffect(() => {
    const id = setInterval(() => setSec(getPlayhead()?.sec ?? 0), 200);
    return () => clearInterval(id);
  }, []);
  return sec;
}

/**
 * The desktop mini player (state/miniPlayer.ts): artwork, the song, three
 * controls and a thin progress line, over the artwork's own colours. Pinning
 * floats it above other apps; the lyrics button grows it to show the line
 * being sung. The window itself is the drag handle.
 */
export function MiniPlayer() {
  const onTop = useMiniPlayer((s) => s.onTop);
  const showLyrics = useMiniPlayer((s) => s.lyrics);
  const now = usePlayer((s) => s.nowPlaying);
  const playing = usePlayer((s) => s.status === 'playing');
  const loading = usePlayer((s) => s.status === 'loading' || s.status === 'buffering');
  const hasNext = usePlayer((s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0));
  const { togglePlay, previous, next, seek } = usePlayer.getState();
  const prevPulse = usePlayer((s) => s.prevPulse);
  const nextPulse = usePlayer((s) => s.nextPulse);
  const sec = usePosition();
  const duration = now?.durationSec ?? 0;
  const art = now?.artworkUrl ?? null;

  return (
    <div className="group/mini relative flex h-full flex-col overflow-hidden bg-black text-white select-none" style={drag}>
      {/* The artwork, blurred, is the whole background, as in the full-screen player. */}
      {art && (
        <img
          src={sizedArtwork(art, 120)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full scale-150 object-cover opacity-70 blur-2xl saturate-150"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-black/45" aria-hidden="true" />

      <div className="relative flex min-h-0 shrink-0 items-center gap-3 p-3 pb-2">
        <div className="size-16 shrink-0 overflow-hidden rounded-(--radius-artwork-medium) bg-white/10 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
          {art && <img src={sizedArtwork(art, 64)} alt="" className="size-full object-cover" draggable={false} />}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {/* Title and window chips share one row, so a long title truncates before the chips, never under them. */}
          <div className="flex min-w-0 items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate type-callout-emphasized">{now?.title ?? 'Nothing playing'}</div>
              <div className="truncate type-callout-medium text-white/65">{now?.artist ?? 'Avyra'}</div>
            </div>
            <div
              className="-me-1 -mt-1 flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity duration-150 group-hover/mini:opacity-100"
              style={noDrag}
            >
              <button className={chip} aria-label="Lyrics" aria-pressed={showLyrics} title="Lyrics" onClick={() => setMiniLyrics(!showLyrics)}>
                {showLyrics ? <LyricsActiveIcon size={15} /> : <LyricsIcon size={15} />}
              </button>
              <button
                className={chip}
                aria-label="Keep on top"
                aria-pressed={onTop}
                title={onTop ? 'Floating above other apps' : 'Keep on top'}
                onClick={() => setMiniOnTop(!onTop)}
              >
                {onTop ? <Pin size={14} strokeWidth={2} /> : <PinOff size={14} strokeWidth={2} />}
              </button>
              <button className={chip} aria-label="Back to Avyra" title="Back to Avyra" onClick={() => setMiniPlayer(false)}>
                <Maximize2 size={14} strokeWidth={2} />
              </button>
              <button className={`${chip} hover:bg-red`} aria-label="Close" title="Close" onClick={() => desktop?.windowControls?.close()}>
                <X size={15} strokeWidth={2} />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1" style={noDrag}>
            <button className={transport} disabled={!now} aria-label="Previous" onClick={previous}>
              <BackwardIcon size={20} pulse={prevPulse} />
            </button>
            <button className={transport} disabled={!now} aria-label={loading ? 'Loading' : playing ? 'Pause' : 'Play'} onClick={togglePlay}>
              <PlayPauseIcon playing={playing} size={22} />
            </button>
            <button className={transport} disabled={!now || !hasNext} aria-label="Next" onClick={next}>
              <ForwardIcon size={20} pulse={nextPulse} />
            </button>
            <span className="ms-auto shrink-0 type-callout-medium text-white/55 tabular-nums">
              {clock(sec)}
              {duration > 0 && ` / ${clock(duration)}`}
            </span>
          </div>
        </div>

      </div>

      {showLyrics && <MiniLyrics sec={sec} />}

      {/* Progress: a hairline along the bottom edge, which seeks when clicked. */}
      <div
        className="group/bar absolute inset-x-0 bottom-0 h-2 cursor-pointer"
        style={noDrag}
        data-scrubber
        onClick={(e) => {
          if (!duration) return;
          const box = e.currentTarget.getBoundingClientRect();
          seek(((e.clientX - box.left) / box.width) * duration);
        }}
      >
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15 transition-[height] group-hover/bar:h-[5px]">
          <div className="h-full bg-white/85" style={{ width: duration ? `${Math.min(100, (sec / duration) * 100)}%` : '0%' }} />
        </div>
      </div>
    </div>
  );
}

/** The line being sung and the one after it; plain lyrics scroll as text. */
function MiniLyrics({ sec }: { sec: number }) {
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? null);
  const offset = useLyricsOffset(videoId);
  const { data, isLoading } = useLyrics();
  const lines = useMemo(() => (data?.lines ?? []).filter((l) => l.text.trim()), [data]);
  const synced = lines.some((l) => l.timeMs > 0);
  const at = sec * 1000 - offset;
  let index = -1;
  if (synced) for (let i = 0; i < lines.length && lines[i]!.timeMs <= at; i++) index = i;
  const current = lines[index];
  const upcoming = lines[index + 1];

  const message = isLoading ? 'Looking for lyrics…' : lines.length ? null : 'No lyrics for this song';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col justify-center gap-1.5 px-4 pb-4 text-center" style={drag}>
      {message ? (
        <p className="type-callout-medium text-white/55">{message}</p>
      ) : synced ? (
        <>
          <p key={index} className="animate-zoom type-title-3 leading-tight font-bold text-balance text-white">
            {current?.text ?? '•••'}
          </p>
          {upcoming && <p className="type-callout-medium text-balance text-white/50">{upcoming.text}</p>}
        </>
      ) : (
        <div className="min-h-0 overflow-y-auto py-1 type-callout-medium text-white/80" style={noDrag}>
          {lines.map((l, i) => (
            <p key={i}>{l.text}</p>
          ))}
        </div>
      )}
    </div>
  );
}
