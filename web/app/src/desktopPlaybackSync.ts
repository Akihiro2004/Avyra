import type { DetectedExtension } from '@avyra/shared/bridge';
import { useEffect, useRef } from 'react';
import {
  addToPlaylist,
  fetchLastPlayedFromYouTube,
  fetchLikeStatus,
  fetchPlaylistOptions,
  type LikeStatus,
  setTrackLiked,
} from '@/data/music/api';
import { LIKED_MUSIC_PLAYLIST } from '@/data/music/library';
import { likeQuery, setLikedNow } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { desktop, type SavedPlayback } from '@/desktop';
import { extensionQueryKey } from '@/extension/useExtension';
import { useYtAuth, ytAuthSnapshot } from '@/extension/useYtAuth';
import { artistCredits } from '@/lib/artistCredits';
import { artworkAtPixels } from '@/lib/artwork';
import { queryClient } from '@/lib/queryClient';
import type { QueueSource } from '@/playback/queue/timeline';
import { trackLog } from '@/playback/trackLog';
import { artistPageFor, resolveAlbumHref } from '@/shell/nowPlayingLinks';
import {
  getAudio,
  getPlayhead,
  isApplyingPrefetch,
  onUserSeek,
  prefetchRestoredTrack,
  restoreLastPlayback,
  usePlayer,
} from '@/state/player';
import { toggleMiniPlayer, useMiniPlayer } from '@/state/miniPlayer';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';

const SAVE_INTERVAL_MS = 5_000;
const RESYNC_MIN_INTERVAL_MS = 5_000;
const MAX_RECENT_LOCAL_IDS = 12;
const RECENT_SOURCE: QueueSource = { title: 'Recently Played', type: 'other' };

function appendRecentIds(current: readonly string[], ids: readonly (string | undefined)[]): string[] {
  const next: string[] = [];
  for (const id of ids) {
    if (id && !next.includes(id)) next.push(id);
  }
  for (const id of current) {
    if (id && !next.includes(id)) next.push(id);
    if (next.length >= MAX_RECENT_LOCAL_IDS) break;
  }
  return next.slice(0, MAX_RECENT_LOCAL_IDS);
}

export interface ResumeChoice {
  track: Track;
  positionSec: number;
  source?: QueueSource | null;
  lastYtVideoId?: string | null;
}

/**
 * Chooses the track to display on the miniplayer when signed in to YouTube:
 * - Keeps local config/playback.json + position when it matches YouTube's latest track
 *   or when YouTube history is still pointing to the older track already seen before
 *   the local track was played on this device.
 * - Uses YouTube's latest played track when another device played something newer
 *   (or no matching local track exists).
 * - Falls back to local config/playback.json if YouTube history has no track.
 */
export function chooseSignedInResume(
  ytTrack: Track | null,
  localSaved: SavedPlayback | null,
  activeAccountId: string | null,
): ResumeChoice | null {
  const localMatchesAccount =
    localSaved !== null && (localSaved.accountId === activeAccountId || localSaved.accountId === null);

  if (ytTrack) {
    if (localMatchesAccount) {
      const sameTrackAsYt =
        localSaved.track.videoId === ytTrack.videoId ||
        Boolean(localSaved.aliasVideoIds?.includes(ytTrack.videoId));
      if (sameTrackAsYt) {
        return {
          track:
            localSaved.track.videoId === ytTrack.videoId
              ? {
                  ...ytTrack,
                  durationSec: ytTrack.durationSec ?? localSaved.track.durationSec,
                  thumbnail: ytTrack.thumbnail ?? localSaved.track.thumbnail,
                }
              : localSaved.track,
          positionSec: localSaved.positionSec,
          source: localSaved.source,
          lastYtVideoId: ytTrack.videoId,
        };
      }
      const ytSeenLocallyBefore =
        (localSaved.lastYtVideoId && localSaved.lastYtVideoId === ytTrack.videoId) ||
        Boolean(localSaved.recentVideoIds?.includes(ytTrack.videoId));
      if (ytSeenLocallyBefore) {
        return {
          track: localSaved.track,
          positionSec: localSaved.positionSec,
          source: localSaved.source,
          lastYtVideoId: ytTrack.videoId,
        };
      }
    }
    return {
      track: ytTrack,
      positionSec: 0,
      source: RECENT_SOURCE,
      lastYtVideoId: ytTrack.videoId,
    };
  }

  if (localMatchesAccount) {
    return {
      track: localSaved.track,
      positionSec: localSaved.positionSec,
      source: localSaved.source,
      lastYtVideoId: localSaved.lastYtVideoId ?? null,
    };
  }

  return null;
}

function trackFromNowPlaying(): Track | null {
  const { queue, index, nowPlaying } = usePlayer.getState();
  if (!nowPlaying) return null;
  const entry = queue[index];
  const baseTrack = entry?.track.videoId === nowPlaying.videoId ? entry.track : null;
  if (baseTrack) {
    return {
      ...baseTrack,
      title: baseTrack.title || nowPlaying.title,
      thumbnail: baseTrack.thumbnail ?? nowPlaying.artworkUrl,
      durationSec: baseTrack.durationSec ?? (nowPlaying.durationSec > 0 ? nowPlaying.durationSec : null),
    };
  }
  return {
    videoId: nowPlaying.videoId,
    title: nowPlaying.title,
    artists: nowPlaying.artist ? [{ name: nowPlaying.artist, id: null }] : [],
    album: null,
    durationSec: nowPlaying.durationSec > 0 ? nowPlaying.durationSec : null,
    explicit: false,
    thumbnail: nowPlaying.artworkUrl,
    index: null,
    plays: null,
  };
}

function capturePlaybackSnapshot(
  lastYtHead: { accountId: string | null; videoId: string } | null,
  previousSaved: SavedPlayback | null,
  authSettled: boolean,
  recentLocalIds: readonly string[],
): SavedPlayback | null {
  const { queue, index, nowPlaying } = usePlayer.getState();
  const track = trackFromNowPlaying();
  if (!nowPlaying || !track) return null;
  const entry = queue[index];
  const playhead = getPlayhead();
  const positionSec = playhead ? Math.max(0, playhead.sec) : 0;
  const durationSec = nowPlaying.durationSec > 0 ? nowPlaying.durationSec : (track.durationSec ?? 0);
  const auth = ytAuthSnapshot();
  // Avoid poisoning a signed-in snapshot with 'anonymous' while startup auth check is still running.
  const accountId = !authSettled
    ? (previousSaved?.accountId ?? null)
    : auth.signedIn && auth.active
      ? auth.active.id
      : 'anonymous';
  const matchesAccount = (savedId: string | null) => accountId === null || savedId === accountId || savedId === null;
  const lastYtVideoId =
    lastYtHead && matchesAccount(lastYtHead.accountId)
      ? lastYtHead.videoId
      : previousSaved?.lastYtVideoId && matchesAccount(previousSaved.accountId)
        ? previousSaved.lastYtVideoId
        : null;
  const rawAliases =
    nowPlaying.aliasVideoIds ??
    entry?.aliasVideoIds ??
    (previousSaved?.track.videoId === track.videoId ? previousSaved.aliasVideoIds : undefined);
  const aliasVideoIds = rawAliases?.length ? rawAliases : undefined;
  const ownIds = new Set([track.videoId, ...(aliasVideoIds ?? [])]);
  const recentVideoIds = recentLocalIds.filter((id) => id && !ownIds.has(id)).slice(0, MAX_RECENT_LOCAL_IDS);
  return {
    accountId,
    track,
    ...(aliasVideoIds && { aliasVideoIds }),
    ...(recentVideoIds.length > 0 && { recentVideoIds }),
    positionSec,
    durationSec,
    source: entry?.source ?? null,
    lastYtVideoId,
    savedAt: Date.now(),
  };
}

/**
 * Desktop-only track sync & persistence:
 * 1. Immediately shows the last song from config/playback.json on the miniplayer
 *    so startup never waits on the network.
 * 2. Saves the playing/paused track to config/playback.json during playback and
 *    before close.
 * 3. When signed in, fetches the latest track from YouTube Music history on
 *    launch and when returning from tray/background, updating the miniplayer
 *    and config/playback.json if a newer track was played on another device.
 */
export function useDesktopPlaybackSync(onNavigate?: (to: string) => void): void {
  const authStatus = useYtAuth();
  const authReady = authStatus.state !== 'checking';
  const signedIn = authStatus.state === 'ready' && authStatus.auth.signedIn;
  const activeId = signedIn ? (authStatus.auth.active?.id ?? null) : null;
  const syncSong = usePlayer((s) => s.syncSong);

  const authReadyRef = useRef(authReady);
  authReadyRef.current = authReady;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const syncedKeyRef = useRef<string | null>(null);
  const restoredVideoRef = useRef<string | null>(null);
  const restoringRef = useRef(false);
  const lastYtVideoRef = useRef<{ accountId: string | null; videoId: string } | null>(null);
  const lastYtSyncAtRef = useRef<number>(0);
  const userInteractedRef = useRef(false);
  const localSavedRef = useRef<SavedPlayback | null>(null);
  const recentLocalIdsRef = useRef<string[]>([]);

  const applyRestore = (choice: ResumeChoice, replace: boolean): boolean => {
    const previousRestored = restoredVideoRef.current;
    restoredVideoRef.current = choice.track.videoId;
    restoringRef.current = true;
    try {
      if (!restoreLastPlayback({ ...choice, replace })) {
        restoredVideoRef.current = previousRestored;
        return false;
      }
      return true;
    } finally {
      restoringRef.current = false;
    }
  };

  // Immediate local restore + playback persistence (runs at mount without waiting for auth/network).
  useEffect(() => {
    const playbackApi = desktop?.playback;
    if (!playbackApi) return;

    let cancelled = false;
    void playbackApi
      .get()
      .then((localSaved) => {
        if (localSaved && !localSavedRef.current) localSavedRef.current = localSaved;
        if (localSaved?.lastYtVideoId && !lastYtVideoRef.current) {
          lastYtVideoRef.current = { accountId: localSaved.accountId, videoId: localSaved.lastYtVideoId };
        }
        if (localSaved?.recentVideoIds?.length && recentLocalIdsRef.current.length === 0) {
          recentLocalIdsRef.current = localSaved.recentVideoIds.slice(0, MAX_RECENT_LOCAL_IDS);
        }
        if (cancelled || !localSaved || userInteractedRef.current || usePlayer.getState().nowPlaying !== null) return;
        if (
          applyRestore(
            {
              track: localSaved.track,
              positionSec: localSaved.positionSec,
              source: localSaved.source,
            },
            false,
          )
        ) {
          void prefetchRestoredTrack();
        }
      })
      .catch(() => {});

    const push = () => {
      if (!userInteractedRef.current) return;
      const snapshot = capturePlaybackSnapshot(
        lastYtVideoRef.current,
        localSavedRef.current,
        authReadyRef.current,
        recentLocalIdsRef.current,
      );
      if (snapshot) {
        localSavedRef.current = snapshot;
        void playbackApi.set(snapshot);
      }
    };
    const saveNow = () => {
      if (!userInteractedRef.current) return;
      const snapshot = capturePlaybackSnapshot(
        lastYtVideoRef.current,
        localSavedRef.current,
        authReadyRef.current,
        recentLocalIdsRef.current,
      );
      if (snapshot) {
        localSavedRef.current = snapshot;
        playbackApi.saveNow(snapshot);
      }
    };

    let boundAudio: HTMLAudioElement | null = null;
    const bindAudioSeek = () => {
      const audio = getAudio();
      if (audio === boundAudio) return;
      boundAudio?.removeEventListener('seeked', push);
      boundAudio = audio;
      boundAudio?.addEventListener('seeked', push);
    };
    bindAudioSeek();

    const unsub = usePlayer.subscribe((state, prev) => {
      bindAudioSeek();
      if (isApplyingPrefetch()) {
        if (state.nowPlaying && !userInteractedRef.current) restoredVideoRef.current = state.nowPlaying.videoId;
        return;
      }
      if (restoringRef.current) return;
      if (
        prev.nowPlaying &&
        state.nowPlaying?.videoId !== prev.nowPlaying.videoId &&
        (userInteractedRef.current || state.status === 'playing' || state.status === 'loading')
      ) {
        recentLocalIdsRef.current = appendRecentIds(recentLocalIdsRef.current, [
          prev.nowPlaying.videoId,
          ...(prev.nowPlaying.aliasVideoIds ?? []),
        ]);
      }
      if (
        state.status === 'playing' ||
        state.status === 'loading' ||
        state.deck !== prev.deck ||
        (state.nowPlaying && state.nowPlaying.videoId !== restoredVideoRef.current)
      ) {
        userInteractedRef.current = true;
      }
      if (
        state.nowPlaying?.videoId !== prev.nowPlaying?.videoId ||
        state.status !== prev.status ||
        state.deck !== prev.deck
      ) {
        push();
      }
    });

    const unsubSeek = onUserSeek(() => {
      userInteractedRef.current = true;
      push();
    });

    const timer = setInterval(() => {
      if (usePlayer.getState().status === 'playing') push();
    }, SAVE_INTERVAL_MS);

    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    window.addEventListener('beforeunload', saveNow);
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', onHide);

    // If local/synced restore landed before the extension ping settled, pre-fetch as soon as it becomes ready.
    const unsubQuery = queryClient.getQueryCache().subscribe((event) => {
      if (cancelled || userInteractedRef.current) return;
      if (event?.query.queryKey[0] !== extensionQueryKey[0]) return;
      const detected = queryClient.getQueryData<DetectedExtension | null>(extensionQueryKey);
      if (!detected?.info.capabilities.includes('yt')) return;
      const { nowPlaying, status } = usePlayer.getState();
      if (nowPlaying && status === 'paused') void prefetchRestoredTrack();
    });

    return () => {
      cancelled = true;
      saveNow();
      unsub();
      unsubSeek();
      unsubQuery();
      boundAudio?.removeEventListener('seeked', push);
      clearInterval(timer);
      window.removeEventListener('beforeunload', saveNow);
      window.removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  // Windows taskbar thumbnail preview controls (Shuffle / Previous / Play-Pause / Next / Repeat).
  useEffect(() => {
    const playbackApi = desktop?.playback;
    if (!playbackApi?.updateThumbar || !playbackApi?.onThumbarAction) return;

    // Also the tray's menu and tooltip (web/desktop/src/tray.ts): the song, volume and mini player.
    const pushThumbar = () => {
      const s = usePlayer.getState();
      playbackApi.updateThumbar?.({
        hasTrack: s.nowPlaying !== null,
        playing: s.status === 'playing' || s.status === 'buffering',
        hasNext: s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0),
        shuffle: s.shuffle,
        repeat: s.repeat,
        title: s.nowPlaying?.title ?? '',
        artist: s.nowPlaying?.artist ?? '',
        volume: s.volume,
        muted: s.muted,
        mini: useMiniPlayer.getState().mini,
        artworkUrl: s.nowPlaying?.artworkUrl ? artworkAtPixels(s.nowPlaying.artworkUrl, 120) : null,
        canLike: likeable() !== null,
        liked: likedNow(),
      });
    };
    // Like, for the tray's popup: signed in and a YouTube song (not an addon row or a local file).
    const likeable = () => {
      const id = usePlayer.getState().nowPlaying?.videoId;
      return id && !id.startsWith('src:') && ytAuthSnapshot().signedIn ? id : null;
    };
    const likedNow = () => {
      const id = likeable();
      return !!id && queryClient.getQueryData(likeQuery(id).queryKey) === 'LIKE';
    };
    const fetchLike = () => {
      const id = likeable();
      if (id) void queryClient.prefetchQuery(likeQuery(id));
    };
    fetchLike();
    const unsubLikes = queryClient.getQueryCache().subscribe((event) => {
      const [scope, kind] = event.query.queryKey as unknown[];
      if (event.type === 'updated' && ((scope === 'music' && kind === 'like') || (scope === 'yt' && kind === 'auth'))) {
        if (scope === 'yt') fetchLike();
        pushThumbar();
      }
    });

    pushThumbar();
    const unsubPlayer = usePlayer.subscribe((s, prev) => {
      if (
        s.nowPlaying?.title !== prev.nowPlaying?.title ||
        s.nowPlaying?.artist !== prev.nowPlaying?.artist ||
        (s.nowPlaying !== null) !== (prev.nowPlaying !== null) ||
        s.status !== prev.status ||
        s.index !== prev.index ||
        s.queue.length !== prev.queue.length ||
        s.repeat !== prev.repeat ||
        s.shuffle !== prev.shuffle ||
        s.autoplay !== prev.autoplay ||
        s.volume !== prev.volume ||
        s.muted !== prev.muted ||
        s.nowPlaying?.videoId !== prev.nowPlaying?.videoId ||
        s.nowPlaying?.artworkUrl !== prev.nowPlaying?.artworkUrl
      ) {
        if (s.nowPlaying?.videoId !== prev.nowPlaying?.videoId) fetchLike();
        pushThumbar();
      }
    });
    const unsubMini = useMiniPlayer.subscribe((s, prev) => s.mini !== prev.mini && pushThumbar());

    const unsubAction = playbackApi.onThumbarAction((action) => {
      const player = usePlayer.getState();
      if (action === 'toggleShuffle') player.toggleShuffle();
      else if (action === 'previous') player.previous();
      else if (action === 'togglePlay') player.togglePlay();
      else if (action === 'next') player.next();
      else if (action === 'cycleRepeat') player.cycleRepeat();
      else if (action === 'toggleMute') player.toggleMute();
      else if (action === 'toggleMini') toggleMiniPlayer();
      else if (action === 'toggleLike') {
        const id = likeable();
        if (id) setLikedNow(id, !likedNow());
      }
      else if (action.startsWith('volume:')) {
        const level = Number(action.slice('volume:'.length));
        if (Number.isFinite(level)) player.setVolume(level);
      } else if (action.startsWith('repeat:')) {
        const want = action.slice('repeat:'.length);
        // Off → all → one: at most two steps to any mode.
        for (let i = 0; i < 3 && usePlayer.getState().repeat !== want; i++) usePlayer.getState().cycleRepeat();
      }
    });

    return () => {
      unsubLikes();
      unsubMini();
      unsubPlayer();
      unsubAction();
    };
  }, []);

  // Fast YouTube track sync + background audio prefetch when auth/extension is ready and Sync Song is on.
  useEffect(() => {
    const playbackApi = desktop?.playback;
    if (!playbackApi) return;

    if (!syncSong) {
      syncedKeyRef.current = null;
      lastYtVideoRef.current = null;
      if (!userInteractedRef.current && usePlayer.getState().nowPlaying !== null) {
        void prefetchRestoredTrack();
      }
      return;
    }

    if (!authReady) return;

    if (!signedIn) {
      if (!userInteractedRef.current && usePlayer.getState().nowPlaying !== null) {
        void prefetchRestoredTrack();
      }
      return;
    }

    const key = `yt:${activeId ?? 'unknown'}`;
    let cancelled = false;

    const cacheChoice = (choice: ResumeChoice) => {
      const head = lastYtVideoRef.current;
      const lastYtVideoId = choice.lastYtVideoId ?? (head && head.accountId === activeId ? head.videoId : null);
      recentLocalIdsRef.current = [];
      const next: SavedPlayback = {
        accountId: activeId,
        track: choice.track,
        positionSec: choice.positionSec,
        durationSec: choice.track.durationSec ?? 0,
        source: choice.source ?? RECENT_SOURCE,
        lastYtVideoId,
        savedAt: Date.now(),
      };
      localSavedRef.current = next;
      void playbackApi.set(next);
    };

    const syncFromYouTube = async (isInitial: boolean) => {
      const now = Date.now();
      if (!isInitial && now - lastYtSyncAtRef.current < RESYNC_MIN_INTERVAL_MS) return;
      lastYtSyncAtRef.current = now;

      let ytOk = true;
      const [localSaved, ytTrack] = await Promise.all([
        localSavedRef.current !== null ? Promise.resolve(localSavedRef.current) : playbackApi.get().catch(() => null),
        fetchLastPlayedFromYouTube().catch((error: unknown) => {
          ytOk = false;
          trackLog.w(`sync: failed reading YouTube history: ${String(error)}`);
          return null;
        }),
      ]);
      if (cancelled) return;
      if (localSaved && !localSavedRef.current) localSavedRef.current = localSaved;

      const latestSaved = localSavedRef.current ?? localSaved;
      const player = usePlayer.getState();
      const activelyPlaying = player.status === 'playing' || player.status === 'loading';
      const currentVideoId = player.nowPlaying?.videoId ?? null;
      const runInitial = isInitial || syncedKeyRef.current !== key;

      const backfillLocalHead = (ytVideoId: string) => {
        const current = localSavedRef.current;
        if (!current) return;
        if (current.accountId !== activeId && current.accountId !== null) return;
        if (current.accountId === activeId && current.lastYtVideoId === ytVideoId) return;
        const updated: SavedPlayback = { ...current, accountId: activeId, lastYtVideoId: ytVideoId };
        localSavedRef.current = updated;
        void playbackApi.set(updated);
      };

      if (runInitial) {
        if (!ytOk) {
          if (!activelyPlaying && currentVideoId !== null && !userInteractedRef.current) void prefetchRestoredTrack();
          return;
        }
        syncedKeyRef.current = key;
        if (!ytTrack) {
          if (!activelyPlaying && currentVideoId !== null && !userInteractedRef.current) void prefetchRestoredTrack();
          return;
        }
        lastYtVideoRef.current = { accountId: activeId, videoId: ytTrack.videoId };

        if (activelyPlaying || userInteractedRef.current || (currentVideoId !== null && restoredVideoRef.current === null)) {
          backfillLocalHead(ytTrack.videoId);
          return;
        }

        const choice = chooseSignedInResume(ytTrack, latestSaved, activeId);
        if (!choice) return;
        if (currentVideoId === choice.track.videoId) {
          backfillLocalHead(ytTrack.videoId);
          void prefetchRestoredTrack();
          return;
        }
        if (applyRestore(choice, currentVideoId !== null)) {
          cacheChoice(choice);
          void prefetchRestoredTrack();
        }
        return;
      }

      if (!ytOk || !ytTrack) return;
      const previousYtVideo = lastYtVideoRef.current?.accountId === activeId ? lastYtVideoRef.current.videoId : null;
      lastYtVideoRef.current = { accountId: activeId, videoId: ytTrack.videoId };

      if (activelyPlaying) {
        backfillLocalHead(ytTrack.videoId);
        return;
      }

      const ytChanged = previousYtVideo !== null && ytTrack.videoId !== previousYtVideo;
      const matchesCurrent =
        currentVideoId !== null &&
        (ytTrack.videoId === currentVideoId ||
          Boolean(player.nowPlaying?.aliasVideoIds?.includes(ytTrack.videoId)) ||
          recentLocalIdsRef.current.includes(ytTrack.videoId));
      if (currentVideoId === null || (ytChanged && !matchesCurrent)) {
        const choice: ResumeChoice = {
          track: ytTrack,
          positionSec: 0,
          source: RECENT_SOURCE,
          lastYtVideoId: ytTrack.videoId,
        };
        if (applyRestore(choice, currentVideoId !== null)) {
          cacheChoice(choice);
          void prefetchRestoredTrack();
        }
      } else {
        backfillLocalHead(ytTrack.videoId);
      }
    };

    if (syncedKeyRef.current !== key) {
      void syncFromYouTube(true);
    }

    const onReturn = () => {
      if (document.visibilityState === 'visible') void syncFromYouTube(false);
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [syncSong, authReady, signedIn, activeId]);
}
