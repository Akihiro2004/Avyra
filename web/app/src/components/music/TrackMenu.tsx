import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Minus, MoreHorizontal, Plus, SlidersHorizontal, Smartphone, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  AddToPlaylistIcon,
  AlbumIcon,
  ArtistIcon,
  AutomixIcon,
  CopyLogIcon,
  DislikeFilledIcon,
  DislikeIcon,
  DownloadIcon,
  DownloadedIcon,
  DownloadProgressRing,
  HistoryIcon,
  InfoIcon,
  LikeFilledIcon,
  LikeIcon,
  MusicNoteIcon,
  PlayLastIcon,
  PlayNextIcon,
  RadioIcon,
  RemoveFromPlaylistIcon,
  ShareIcon,
  SleepTimerIcon,
  SlidersIcon,
  UpgradeIcon,
  VideoIcon,
} from '@/components/icons/MenuIcons';
import {
  Menu,
  MenuHeader,
  MenuItem,
  MenuQuickAction,
  MenuQuickActions,
  MenuSeparator,
  useMenuClose,
  type MenuPlacement,
} from '@/components/Menu';
import {
  useAddToPlaylist,
  useLikeStatus,
  usePlaylistOptions,
  useRemoveFromHistory,
  useRemoveFromPlaylist,
  useSetDisliked,
  useSetLiked,
  useSignedIn,
} from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { ensureAddonsLoaded, useAddons } from '@/addons/store';
import { useUpgrades } from '@/addons/upgrade';
import { config } from '@/config';
import { useParty } from '@/party/listenTogether';
import { PartyCountBadge } from '@/components/party/PartyParts';
import { NOT_ALLOWED, openParty, partyLabels, startPartyWith, usePartyMenu } from '@/party/partyMenu';
import { downloadTrack, removeDownload, useDownloads } from '@/playback/download';
import { isLocalMusicKey, useIsDownloaded } from '@/playback/localAudio';
import { isLocalPlaylistId } from '@/data/music/collections';
import { PlaylistPicker } from './PlaylistPicker';
import { DevicesPanel } from '@/connect/DevicesButton';
import { useConnect } from '@/connect/session';
import { desktop } from '@/desktop';
import type { QueueSource } from '@/playback/queue/timeline';
import {
  formatLyricsOffset,
  LYRICS_OFFSET_STEP_MS,
  MAX_LYRICS_OFFSET_MS,
  MIN_LYRICS_OFFSET_MS,
  useLyricsSettings,
} from '@/lyrics/settings';
import {
  cancelSleepTimer,
  CUSTOM_MAX,
  CUSTOM_MIN,
  CUSTOM_STEP,
  formatCountdown,
  setCustomMinutes,
  setSleepFadeOut,
  sleepAfterThisSong,
  sleepDuration,
  SLEEP_PRESETS,
  startSleepTimer,
  useSleepTimer,
} from '@/playback/sleepTimer';
import { useTrackLog } from '@/playback/trackLog';
import { useVersionSwitch, versionsOf } from '@/playback/versionSwitch';
import { PillLoader } from '@/components/PillLoader';
import { describeStream } from '@/shell/NerdStats';
import { albumPageFor, artistPageFor } from '@/shell/nowPlayingLinks';
import { openSongInfo } from '@/shell/SongInfoDialog';
import { convertVersion, revertToOriginal, upgradeQuality, usePlayer } from '@/state/player';
import { copyText, toast } from '@/state/toast';
import { useUi } from '@/state/ui';

export type TrackMenuVariant = 'outside' | 'now-playing';
/** The menu's page: the full list, or straight to one of its sub-lists (the player shortcuts open those). */
export type TrackMenuView = 'main' | 'playlists' | 'sleep-timer' | 'lyrics-offset' | 'devices';

const isAddonKey = (videoId: string) => videoId.startsWith('src:');

/** The link YouTube Music's own Share gives. */
export const shareUrl = (videoId: string) => `https://music.youtube.com/watch?v=${videoId}`;

/** "12:04 left", ticking while the submenu is open. */
function useSleepRemaining(): number | null {
  const endsAt = useSleepTimer((s) => s.endsAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt === null ? null : endsAt - now;
}

/** Android's SleepTimerPicker: presets, After this song, Custom, Fade out, and Turn off while one runs. */
function SleepTimerChoices({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const afterTrack = useSleepTimer((s) => s.afterTrack);
  const fadeOut = useSleepTimer((s) => s.fadeOut);
  const customMinutes = useSleepTimer((s) => s.customMinutes);
  const remaining = useSleepRemaining();
  const running = remaining !== null || afterTrack;
  const choose = (minutes: number) => {
    startSleepTimer(minutes);
    toast(`Sleep timer set for ${sleepDuration(minutes)}`);
    onDone();
  };

  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <MenuHeader>
        {remaining !== null ? `Sleep timer · ${formatCountdown(remaining)} left` : afterTrack ? 'Sleep timer · after this song' : 'Sleep timer'}
      </MenuHeader>
      <MenuItem
        checked={afterTrack}
        onSelect={() => {
          sleepAfterThisSong();
          toast('Playback will stop after this song');
          onDone();
        }}
      >
        After this song
      </MenuItem>
      {SLEEP_PRESETS.map((minutes) => (
        <MenuItem key={minutes} checked={false} onSelect={() => choose(minutes)}>
          {sleepDuration(minutes)}
        </MenuItem>
      ))}
      <div className="flex items-center gap-2 rounded-[9px] px-2 py-1">
        <span className="inline-grid w-3.5 flex-none" />
        <button
          className="min-w-0 flex-1 truncate rounded-[7px] py-0.5 text-start type-body text-primary hover:bg-quinary"
          onClick={() => choose(customMinutes)}
        >
          Custom · {sleepDuration(customMinutes)}
        </button>
        <button
          className="grid size-6 flex-none place-items-center rounded-full text-secondary hover:bg-quinary hover:text-primary disabled:opacity-40"
          aria-label="Shorter"
          disabled={customMinutes <= CUSTOM_MIN}
          onClick={() => setCustomMinutes(customMinutes - CUSTOM_STEP)}
        >
          <Minus size={13} />
        </button>
        <button
          className="grid size-6 flex-none place-items-center rounded-full text-secondary hover:bg-quinary hover:text-primary disabled:opacity-40"
          aria-label="Longer"
          disabled={customMinutes >= CUSTOM_MAX}
          onClick={() => setCustomMinutes(customMinutes + CUSTOM_STEP)}
        >
          <Plus size={13} />
        </button>
      </div>
      <MenuSeparator />
      <MenuItem checked={fadeOut} description="Lowers the volume over the last 30 seconds" onSelect={() => setSleepFadeOut(!fadeOut)}>
        Fade out
      </MenuItem>
      {running && (
        <MenuItem
          destructive
          onSelect={() => {
            cancelSleepTimer();
            toast('Sleep timer off');
            onDone();
          }}
        >
          Turn off timer
        </MenuItem>
      )}
    </>
  );
}

/** Android's LyricsOffsetSheet as a subpage of the player's three-dot menu. */
function LyricsOffsetChoices({ onBack }: { onBack: () => void }) {
  const offsetMs = useLyricsSettings((s) => s.offsetMs);
  const setOffsetMs = useLyricsSettings((s) => s.setOffsetMs);
  const [dragging, setDragging] = useState(false);

  const fraction =
    (offsetMs - MIN_LYRICS_OFFSET_MS) / (MAX_LYRICS_OFFSET_MS - MIN_LYRICS_OFFSET_MS);

  const updateFromClientX = (clientX: number, rect: DOMRect) => {
    if (rect.width <= 0) return;
    const f = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = MIN_LYRICS_OFFSET_MS + f * (MAX_LYRICS_OFFSET_MS - MIN_LYRICS_OFFSET_MS);
    setOffsetMs(Math.round(raw / LYRICS_OFFSET_STEP_MS) * LYRICS_OFFSET_STEP_MS);
  };

  return (
    <>
      <MenuItem icon={<ChevronLeft size={14} />} onSelect={onBack}>
        Back
      </MenuItem>
      <MenuSeparator />
      <div className="px-2.5 pt-1 pb-2">
        <div className="type-[700_15px/19px] text-primary">Lyrics offset</div>
        <p className="mt-0.5 type-caption-1 text-secondary">Positive values show lyrics later</p>

        <div className="mt-3 rounded-[14px] bg-quinary px-2.5 py-3 text-center">
          <div className="type-[600_21px/26px] tabular-nums text-primary" data-testid="lyrics-offset-readout">
            {formatLyricsOffset(offsetMs)}
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              className="grid size-7 flex-none place-items-center rounded-full text-primary/85 transition-colors hover:bg-quaternary disabled:opacity-25"
              aria-label="Decrease lyrics offset"
              disabled={offsetMs <= MIN_LYRICS_OFFSET_MS}
              onClick={() => setOffsetMs(offsetMs - LYRICS_OFFSET_STEP_MS)}
            >
              <Minus size={14} strokeWidth={2.2} />
            </button>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Lyrics offset"
              aria-valuemin={MIN_LYRICS_OFFSET_MS}
              aria-valuemax={MAX_LYRICS_OFFSET_MS}
              aria-valuenow={offsetMs}
              aria-valuetext={formatLyricsOffset(offsetMs)}
              data-dragging={dragging || undefined}
              className="group/offset flex h-7 flex-1 cursor-pointer touch-none items-center outline-none"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                setDragging(true);
                updateFromClientX(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerMove={(e) => {
                if (dragging) updateFromClientX(e.clientX, e.currentTarget.getBoundingClientRect());
              }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.stopPropagation();
                  e.preventDefault();
                  setOffsetMs(offsetMs - LYRICS_OFFSET_STEP_MS);
                } else if (e.key === 'ArrowRight') {
                  e.stopPropagation();
                  e.preventDefault();
                  setOffsetMs(offsetMs + LYRICS_OFFSET_STEP_MS);
                } else if (e.key === 'Home') {
                  e.stopPropagation();
                  e.preventDefault();
                  setOffsetMs(MIN_LYRICS_OFFSET_MS);
                } else if (e.key === 'End') {
                  e.stopPropagation();
                  e.preventDefault();
                  setOffsetMs(MAX_LYRICS_OFFSET_MS);
                }
              }}
            >
              <div className="relative h-1.5 w-full overflow-hidden rounded-pill bg-quaternary transition-[height] duration-120 ease-out group-hover/offset:h-2.5 group-data-dragging/offset:h-2.5">
                <div
                  className="h-full rounded-pill bg-primary/90"
                  style={{ width: `${Math.max(4, fraction * 100)}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              className="grid size-7 flex-none place-items-center rounded-full text-primary/85 transition-colors hover:bg-quaternary disabled:opacity-25"
              aria-label="Increase lyrics offset"
              disabled={offsetMs >= MAX_LYRICS_OFFSET_MS}
              onClick={() => setOffsetMs(offsetMs + LYRICS_OFFSET_STEP_MS)}
            >
              <Plus size={14} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            disabled={offsetMs === 0}
            className={`rounded-pill px-4 py-1.5 type-caption-1 font-medium transition-colors ${
              offsetMs === 0
                ? 'cursor-default text-primary/35'
                : 'cursor-pointer text-primary/85 hover:bg-quinary'
            }`}
            onClick={() => setOffsetMs(0)}
          >
            Reset
          </button>
        </div>
      </div>
    </>
  );
}

function QuickActionsGroup({ track, signedIn, nowPlaying }: { track: Track; signedIn: boolean; nowPlaying: boolean }) {
  const ownSong = !isAddonKey(track.videoId);
  const status = useLikeStatus(signedIn && ownSong ? track.videoId : null);
  const setLiked = useSetLiked();
  const setDisliked = useSetDisliked();
  const liked = status.data === 'LIKE';
  const disliked = status.data === 'DISLIKE';
  const rated = signedIn && ownSong;

  return (
    <MenuQuickActions>
      {rated && (
        <MenuQuickAction
          icon={liked ? <LikeFilledIcon size={20} /> : <LikeIcon size={20} />}
          label={liked ? 'Liked' : 'Like'}
          active={liked}
          disabled={status.isPending || setLiked.isPending}
          onSelect={() =>
            setLiked.mutate(
              { videoId: track.videoId, liked: !liked },
              { onError: () => toast('Couldn’t update your likes') },
            )
          }
        />
      )}
      {rated && (
        <MenuQuickAction
          icon={disliked ? <DislikeFilledIcon size={20} /> : <DislikeIcon size={20} />}
          label={disliked ? 'Disliked' : 'Dislike'}
          active={disliked}
          disabled={status.isPending || setDisliked.isPending}
          onSelect={() => {
            setDisliked.mutate(
              { videoId: track.videoId, disliked: !disliked },
              { onError: () => toast('Couldn’t update your rating') },
            );
            // The phone's rule: disliking the song that's playing moves on from it.
            if (!disliked && nowPlaying && usePlayer.getState().nowPlaying?.videoId === track.videoId) {
              usePlayer.getState().next();
            }
          }}
        />
      )}
      <MenuQuickAction
        icon={<ShareIcon size={20} />}
        label="Share"
        disabled={!ownSong}
        onSelect={() => void copyText(shareUrl(track.videoId), 'Link copied')}
      />
    </MenuQuickActions>
  );
}

/**
 * The playing song's own rows: which copy ("Revert to Original" over an
 * addon's, "Upgrade Quality" over YouTube's) and which cut ("Convert to Audio"
 * / "Convert to Video").
 */
function NowPlayingItems({ track, onClose }: { track: Track; onClose: () => void }) {
  const stream = usePlayer((s) => (s.nowPlaying?.videoId === track.videoId ? s.nowPlaying.stream : null));
  const current = usePlayer((s) => s.nowPlaying?.videoId === track.videoId);
  const addonsOn = useAddons((s) => s.playFromAddons && s.sources.some((source) => source.enabled));
  const upgrading = useUpgrades((s) => s.upgrading.includes(track.videoId));
  const noBetter = useUpgrades((s) => s.noBetter?.videoId === track.videoId);
  const inParty = useParty((s) => !!s.code);
  const ownSong = !isAddonKey(track.videoId);
  // The addon list loads lazily; the row needs it to know addons are set up.
  useEffect(() => void ensureAddonsLoaded(), []);
  const versions = useQuery({
    queryKey: ['versions', track.videoId],
    queryFn: () => versionsOf(track),
    enabled: current && ownSong && !inParty,
    staleTime: Infinity,
    retry: false,
  });
  const switching = useVersionSwitch((s) => s.switching === track.videoId);
  const missing = useVersionSwitch((s) => s.missing.includes(track.videoId));
  if (!current || !ownSong) return null;

  const isVideo = versions.data?.isVideo ?? !track.album;
  const onAddon = stream?.mode === 'addon';
  const copyRow = config.desktop && (addonsOn || onAddon);
  const versionRow = !inParty;
  if (!copyRow && !versionRow) return null;

  const upgrade = async () => {
    onClose();
    toast('Looking for a better copy…');
    const upgraded = await upgradeQuality();
    if (upgraded === true) toast('Upgraded to the addon’s copy');
    else if (upgraded === false) toast('No better copy found');
    else toast('Nothing to upgrade right now');
  };

  return (
    <>
      <MenuSeparator />
      {copyRow &&
        (onAddon ? (
          <MenuItem
            icon={<UpgradeIcon size={17} />}
            description={stream?.client ? `Playing from ${stream.client}` : null}
            onSelect={() => {
              onClose();
              toast(revertToOriginal() ? 'Back to YouTube’s original' : 'Couldn’t revert right now');
            }}
          >
            Revert to Original
          </MenuItem>
        ) : (
          <MenuItem
            icon={<UpgradeIcon size={17} />}
            description={isVideo ? 'Music videos play from YouTube' : stream ? null : 'Waiting for the stream…'}
            disabled={upgrading || noBetter || isVideo || !stream}
            onSelect={() => void upgrade()}
          >
            {upgrading ? 'Upgrading Quality…' : noBetter ? 'No Better Copy Found' : 'Upgrade Quality'}
          </MenuItem>
        ))}
      {versionRow && (
        <MenuItem
          icon={switching ? <PillLoader size={17} /> : isVideo ? <MusicNoteIcon size={17} /> : <VideoIcon size={17} />}
          disabled={versions.isPending || switching || missing}
          onSelect={() => (onClose(), void convertVersion())}
        >
          {switching
            ? 'Converting…'
            : missing
              ? isVideo
                ? 'No Audio Version'
                : 'No Video Version'
              : isVideo
                ? 'Convert to Audio'
                : 'Convert to Video'}
        </MenuItem>
      )}
    </>
  );
}

/** The phone's Copy log: this track's log lines, then its stats for nerds. */
function copyLog(track: Track) {
  const np = usePlayer.getState().nowPlaying;
  const ids = new Set([track.videoId, ...(np?.videoId === track.videoId ? (np.aliasVideoIds ?? []) : [])]);
  const lines = useTrackLog.getState().lines.filter((line) => line.about && ids.has(line.about));
  const text = [
    `${track.title} — ${track.artists.map((a) => a.name).join(', ')} (${track.videoId})`,
    ...lines.map((line) => `+${(line.t / 1000).toFixed(3)}s ${line.level.toUpperCase()[0]} ${line.message}`),
  ];
  if (np && np.videoId === track.videoId) {
    text.push('', '— Stats for nerds —');
    const stream = describeStream(np);
    if (stream) text.push(`Stream: ${stream}`);
    if (np.streamInfo) text.push(`Info: ${np.streamInfo}`);
    if (np.format) text.push(`Format: ${np.format}`);
    if (np.loudnessDb != null) text.push(`Loudness: ${np.loudnessDb.toFixed(1)} dB`);
  }
  void copyText(text.join('\n'), `Copied ${lines.length} log line${lines.length === 1 ? '' : 's'}`);
}

/**
 * Listen Together in a song's menu. Out of a party: start one with this song.
 * In one: play it for everyone (if the host allows), or, for the song already
 * playing, open the party.
 */
function ListenTogetherItem({ track, nowPlaying, onClose }: { track: Track; nowPlaying: boolean; onClose: () => void }) {
  const party = usePartyMenu();
  const navigate = useNavigate();
  const playHere = () => usePlayer.getState().playTracks([track], 0, { title: track.title, type: 'other', id: track.videoId });
  if (!party.inParty) {
    return (
      <MenuItem
        icon={<Users size={17} />}
        description={nowPlaying ? 'Listen in sync with friends' : 'Play it with friends, in sync'}
        onSelect={() => (onClose(), void startPartyWith(nowPlaying ? null : playHere, navigate))}
      >
        Start Listen Together
      </MenuItem>
    );
  }
  if (nowPlaying) {
    return (
      <MenuItem icon={<Users size={17} />} description={party.line} trailing={<PartyCountBadge />} onSelect={() => (onClose(), openParty(navigate))}>
        Open Listen Together
      </MenuItem>
    );
  }
  return (
    <MenuItem
      icon={<Users size={17} />}
      disabled={!party.canPlayNow}
      description={party.canPlayNow ? party.line : NOT_ALLOWED}
      onSelect={() => (onClose(), playHere(), toast('Playing for everyone'))}
    >
      Play for everyone
    </MenuItem>
  );
}

/** The ⋯ menu's list; also what right-clicking a song shows (shell/ContextMenuHost.tsx). */
export function TrackMenuItems({
  track,
  variant,
  source,
  onClose,
  initialView = 'main',
  lead,
}: {
  track: Track;
  variant: TrackMenuVariant;
  source?: QueueSource | null;
  onClose: () => void;
  initialView?: TrackMenuView;
  /** The right-clicked place's own items (Up Next's), above the song's. */
  lead?: ReactNode;
}) {
  const [view, setView] = useState<TrackMenuView>(initialView);
  const signedIn = useSignedIn();
  const automix = usePlayer((s) => s.automix);
  const lyricsOffsetMs = useLyricsSettings((s) => s.offsetMs);
  const sleepEndsAt = useSleepTimer((s) => s.endsAt);
  const sleepAfterTrack = useSleepTimer((s) => s.afterTrack);
  const downloading = useDownloads((s) => s.active[track.videoId]);
  const downloaded = useIsDownloaded(track.videoId);
  const navigate = useNavigate();
  const removeFromPlaylist = useRemoveFromPlaylist();
  const removeFromHistory = useRemoveFromHistory();
  const party = usePartyMenu();
  // Avyra Connect: offered once it's on, or while a phone is the one playing.
  const connectOn = useConnect((s) => s.snapshot?.enabled ?? false);
  const remoteName = useConnect((s) => (s.remote ? (s.snapshot?.devices.find((d) => d.id === s.remote)?.name ?? 'phone') : null));

  if (view === 'playlists') {
    return <PlaylistPicker tracks={[track]} onDone={onClose} onBack={() => setView('main')} />;
  }
  if (view === 'sleep-timer') {
    return <SleepTimerChoices onBack={() => setView('main')} onDone={onClose} />;
  }
  if (view === 'lyrics-offset') {
    return <LyricsOffsetChoices onBack={() => setView('main')} />;
  }
  if (view === 'devices') {
    return (
      <>
        <MenuItem icon={<ChevronLeft size={14} />} onSelect={() => setView('main')}>
          Back
        </MenuItem>
        <MenuSeparator />
        <DevicesPanel onDone={onClose} />
      </>
    );
  }

  const { playNext, addToQueue, startRadio } = usePlayer.getState();
  const labels = partyLabels(party.inParty);
  const nowPlaying = variant === 'now-playing';
  const isAddonTrack = isAddonKey(track.videoId);
  // A playlist on this computer is always the listener's to edit; YouTube's only signed in.
  const removal =
    !nowPlaying && track.removal && (isLocalPlaylistId(track.removal.playlistId) || (signedIn && !isAddonTrack)) ? track.removal : null;
  const historyToken =
    !nowPlaying && signedIn && !isAddonTrack && (track.historyToken ?? null) && (!source || source.type === 'library')
      ? track.historyToken!
      : null;
  const artistNames = track.artists.map((a) => a.name).filter(Boolean).join(', ');
  const showAlbum = !isAddonTrack && Boolean(track.album?.id || track.album?.name || nowPlaying);
  const showArtist = !isAddonTrack && track.artists.length > 0;
  const fallbackQuery = [track.title, artistNames].filter(Boolean).join(' ');

  /** Opens a page whose address may need a lookup first; the full player closes as the route changes. */
  const go = (resolve: () => Promise<string>) => {
    onClose();
    resolve()
      .then((href) => {
        useUi.getState().setFullScreen(false);
        navigate(href);
      })
      .catch(() => toast('Couldn’t open that page'));
  };

  return (
    <>
      {lead && (
        <>
          {lead}
          <MenuSeparator />
        </>
      )}
      <QuickActionsGroup track={track} signedIn={signedIn} nowPlaying={nowPlaying} />

      {nowPlaying && <NowPlayingItems track={track} onClose={onClose} />}

      {!track.unavailable && (
        <>
          <MenuSeparator />
          <MenuItem icon={<AddToPlaylistIcon size={17} />} trailing={<ChevronRight size={14} />} onSelect={() => setView('playlists')}>
            Add to playlist
          </MenuItem>
          {removal && (
            <MenuItem
              icon={<RemoveFromPlaylistIcon size={17} />}
              onSelect={() => {
                onClose();
                removeFromPlaylist.mutate(
                  { playlistId: removal.playlistId, entries: [{ videoId: track.videoId, setVideoId: removal.setVideoId }] },
                  {
                    onSuccess: () => toast('Removed from playlist'),
                    onError: () => toast('Couldn’t remove it from the playlist'),
                  },
                );
              }}
            >
              Remove from this playlist
            </MenuItem>
          )}
        </>
      )}

      <MenuSeparator />
      {!isAddonTrack && (
        <MenuItem
          icon={<RadioIcon size={17} />}
          onSelect={() => {
            onClose();
            startRadio(track).catch(() => toast('Couldn’t start a radio for this song'));
          }}
        >
          Start radio
        </MenuItem>
      )}
      <MenuItem
        icon={<PlayNextIcon size={17} />}
        disabled={!party.canQueue}
        description={party.canQueue ? null : NOT_ALLOWED}
        onSelect={() => (onClose(), playNext([track]), toast(labels.next))}
      >
        {labels.playNext}
      </MenuItem>
      <MenuItem
        icon={<PlayLastIcon size={17} />}
        disabled={!party.canQueue}
        description={party.canQueue ? null : NOT_ALLOWED}
        onSelect={() => (onClose(), addToQueue([track]), toast(labels.queued))}
      >
        {labels.addToQueue}
      </MenuItem>
      <ListenTogetherItem track={track} nowPlaying={nowPlaying} onClose={onClose} />
      {isLocalMusicKey(track.videoId) ? (
        <MenuItem icon={<InfoIcon size={17} />} description="On this computer" onSelect={() => (onClose(), void desktop?.library?.reveal(track.videoId))}>
          Show in folder
        </MenuItem>
      ) : downloaded ? (
        <MenuItem icon={<RemoveFromPlaylistIcon size={17} />} description="Plays offline" onSelect={() => (onClose(), void removeDownload(track))}>
          Remove download
        </MenuItem>
      ) : (
        <MenuItem
          icon={<DownloadIcon size={17} />}
          disabled={downloading !== undefined}
          description={downloading !== undefined ? `Downloading… ${Math.round(downloading * 100)}%` : null}
          onSelect={() => (onClose(), void downloadTrack(track))}
        >
          Download
        </MenuItem>
      )}
      {historyToken && (
        <MenuItem
          icon={<HistoryIcon size={17} />}
          onSelect={() => {
            onClose();
            removeFromHistory.mutate({ token: historyToken }, {
              onSuccess: () => toast('Removed from history'),
              onError: () => toast('Couldn’t remove it from history'),
            });
          }}
        >
          Remove from history
        </MenuItem>
      )}

      <MenuSeparator />
      {showAlbum && (
        <MenuItem
          icon={<AlbumIcon size={17} />}
          description={track.album?.name ?? null}
          onSelect={() => go(() => albumPageFor(track.videoId, track.album, fallbackQuery))}
        >
          Open album
        </MenuItem>
      )}
      {showArtist && (
        <MenuItem
          icon={<ArtistIcon size={17} />}
          description={artistNames || null}
          onSelect={() => go(() => artistPageFor(track.videoId, track.artists[0]!))}
        >
          Open artist
        </MenuItem>
      )}
      <MenuItem icon={<InfoIcon size={17} />} onSelect={() => (onClose(), openSongInfo(track))}>
        Song Info
      </MenuItem>
      {config.desktop && (
        <MenuItem icon={<SlidersHorizontal size={17} />} onSelect={() => go(async () => '/settings/sound')}>
          Equalizer
        </MenuItem>
      )}

      {nowPlaying && (
        <>
          <MenuSeparator />
          {(connectOn || remoteName) && (
            <MenuItem
              icon={<Smartphone size={17} strokeWidth={1.75} />}
              description={remoteName ? `Playing on ${remoteName}` : null}
              trailing={<ChevronRight size={14} />}
              onSelect={() => setView('devices')}
            >
              Devices
            </MenuItem>
          )}
          <MenuItem
            icon={<SlidersIcon size={17} />}
            description={lyricsOffsetMs !== 0 ? formatLyricsOffset(lyricsOffsetMs) : null}
            trailing={<ChevronRight size={14} />}
            onSelect={() => setView('lyrics-offset')}
          >
            Lyrics offset
          </MenuItem>
          <MenuItem
            icon={<SleepTimerIcon size={17} />}
            description={sleepEndsAt !== null ? 'On' : sleepAfterTrack ? 'After this song' : null}
            trailing={<ChevronRight size={14} />}
            onSelect={() => setView('sleep-timer')}
          >
            Sleep timer
          </MenuItem>
          {automix && (
            <MenuItem icon={<AutomixIcon size={17} />} onSelect={() => (onClose(), useUi.getState().setAutomixOverviewOpen(true))}>
              Automix overview
            </MenuItem>
          )}
          <MenuItem icon={<CopyLogIcon size={17} />} onSelect={() => (onClose(), copyLog(track))}>
            Copy log
          </MenuItem>
        </>
      )}
    </>
  );
}

/**
 * The ⋯ button for a track: `'now-playing'` (miniplayer & full-screen player)
 * or `'outside'` (track rows, cards, and search results), matching Android's
 * SongActionsMenu without "Remove from cache".
 */
/** The items, closing with the menu's shrink back into the ⋯ button rather than vanishing. */
function ShrinkingItems(props: Parameters<typeof TrackMenuItems>[0]) {
  const menuClose = useMenuClose();
  // Desktop only: the website's menu still closes at once.
  const shrink = config.desktop ? menuClose : null;
  return <TrackMenuItems {...props} onClose={shrink ? () => shrink() : props.onClose} />;
}

export function TrackMenu({
  track,
  className,
  placement,
  variant = 'outside',
  source,
  onOpenChange,
  initialView,
  icon,
  label,
}: {
  track: Track;
  className?: string;
  /** Where the menu opens from the button; the player's sit at the bottom of the window. */
  placement?: MenuPlacement;
  /** Now Playing (PlayerBar + FullScreenPlayer) vs Outside Playing Now (rows/cards/search). */
  variant?: TrackMenuVariant;
  /** Optional container context for playlist/history-specific actions. */
  source?: QueueSource | null;
  /** Told when the menu opens and closes; most mounts don't need to know. */
  onOpenChange?: (open: boolean) => void;
  /** Opens on a sub-list instead of the full menu, behind a button of its own. */
  initialView?: TrackMenuView;
  icon?: ReactNode;
  label?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  useEffect(() => {
    onOpenChange?.(anchor !== null);
  }, [anchor, onOpenChange]);

  return (
    <>
      <button
        className={`${className ?? ''} ${variant === 'now-playing' ? 'relative' : ''}`}
        aria-label={label ?? `More options for ${track.title}`}
        title={label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        data-open={anchor !== null || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setAnchor(anchor ? null : event.currentTarget);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {icon ?? <MoreHorizontal size={18} strokeWidth={2} />}
        {variant === 'now-playing' && <PartyCountBadge floating />}
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          placement={placement}
          onClose={close}
          label={track.title}
          panelClassName="w-[252px]"
        >
          <ShrinkingItems track={track} variant={variant} source={source} onClose={close} initialView={initialView} />
        </Menu>
      )}
    </>
  );
}
