/**
 * The party server's wire format, one-for-one (PartyModels.kt). The server
 * speaks camelCase and `backend/README.md` is the contract: rename a field on
 * both sides, never paper over it here.
 */

/** A song as the party knows it: enough to name and show it. How each device plays it is its own business. */
export interface PartyTrack {
  videoId: string;
  title: string;
  artist: string;
  thumbnailUrl: string | null;
  durationMs: number | null;
  /** Preserves the queue's shared manual/AutoPlay boundary. */
  fromAutoplay: boolean;
  /** Who queued it (server-set); null for AutoPlay and older servers. */
  addedBy?: string | null;
  addedByName?: string | null;
}

/** What a guest may do to the music (party/permissions.go). The host may always do everything. */
export interface PartyPermissions {
  playback: boolean;
  skip: boolean;
  queue: boolean;
  manage: boolean;
  playNow: boolean;
}

export type PartyCapability = keyof PartyPermissions;

export const ALL_PERMISSIONS: PartyPermissions = { playback: true, skip: true, queue: true, manage: true, playNow: true };
export const NO_PERMISSIONS: PartyPermissions = { playback: false, skip: false, queue: false, manage: false, playNow: false };

/** The three shapes most parties want, and "custom" for anything else. */
export const PERMISSION_PRESETS = {
  listen: NO_PERMISSIONS,
  contribute: { ...NO_PERMISSIONS, queue: true },
  dj: ALL_PERMISSIONS,
} as const;

export type PermissionPreset = keyof typeof PERMISSION_PRESETS | 'custom';

export function presetOf(p: PartyPermissions): PermissionPreset {
  for (const [name, preset] of Object.entries(PERMISSION_PRESETS)) {
    if ((Object.keys(preset) as PartyCapability[]).every((k) => preset[k] === p[k])) return name as PermissionPreset;
  }
  return 'custom';
}

export function permissionsOf(raw: Partial<PartyPermissions> | null | undefined, fallback: PartyPermissions): PartyPermissions {
  if (!raw) return fallback;
  return {
    playback: !!raw.playback,
    skip: !!raw.skip,
    queue: !!raw.queue,
    manage: !!raw.manage,
    playNow: !!raw.playNow,
  };
}

export interface PartyMember {
  memberId: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  isHost: boolean;
  /** Holding a socket right now, not whether they are still in. */
  connected: boolean;
  joinedAtMs: number;
  lastSeenMs: number;
  /** What they may do right now (everything for the host). */
  permissions: PartyPermissions;
  /** The host gave them their own set rather than the party's. */
  customPermissions: boolean;
}

/**
 * Where the party is, as of a server timestamp: [positionMs] at [anchorMs].
 * It becomes a current position only once the reader adds the time since.
 */
export interface PartyPlayback {
  /** Only climbs; a state not newer than the one applied is dropped. */
  seq: number;
  track: PartyTrack | null;
  queueSeq: number;
  queueLength: number;
  queueIndex: number;
  isPlaying: boolean;
  positionMs: number;
  anchorMs: number;
  /** The server's own reading at the instant it sent the frame. */
  effectivePositionMs: number;
  updatedBy: string | null;
  startedBy: string | null;
  startedByName: string | null;
  autoplayEnabled: boolean;
  updatedAtMs: number;
}

export interface PartyQueue {
  seq: number;
  index: number;
  items: PartyTrack[];
}

export interface PartySnapshot {
  code: string;
  createdAtMs: number;
  maxMembers: number;
  hostOnlyControl: boolean;
  guestPermissions: PartyPermissions;
  locked: boolean;
  members: PartyMember[];
  playback: PartyPlayback;
  queue: PartyQueue;
  serverMs: number;
}

export interface PartyPreview {
  code: string;
  hostName: string;
  memberCount: number;
  maxMembers: number;
  isFull: boolean;
  locked?: boolean;
  members: { displayName: string; avatarUrl: string | null; isHost: boolean }[];
}

export interface PartyMembership {
  code: string;
  token: string;
  you: PartyMember;
  party: PartySnapshot;
  serverMs: number;
}

/** A compact local-only record of a live party action. */
export interface PartyActivity {
  action: string;
  by: string;
  atMs: number;
  detail: string;
}

export interface JoinRequest {
  userId: string;
  deviceId: string;
  displayName: string;
  avatarUrl?: string | null;
  maxMembers?: number;
  autoplayEnabled?: boolean;
  guestPermissions?: PartyPermissions;
}

export const EMPTY_PLAYBACK: PartyPlayback = {
  seq: 0,
  track: null,
  queueSeq: 0,
  queueLength: 0,
  queueIndex: -1,
  isPlaying: false,
  positionMs: 0,
  anchorMs: 0,
  effectivePositionMs: 0,
  updatedBy: null,
  startedBy: null,
  startedByName: null,
  autoplayEnabled: false,
  updatedAtMs: 0,
};

export const EMPTY_QUEUE: PartyQueue = { seq: 0, index: -1, items: [] };

/** Fills what an older server leaves out, as kotlinx's defaults do. */
export function playbackOf(raw: Partial<PartyPlayback> | null | undefined): PartyPlayback {
  return { ...EMPTY_PLAYBACK, ...raw, track: raw?.track ? trackOf(raw.track) : null };
}

export function queueOf(raw: Partial<PartyQueue> | null | undefined): PartyQueue {
  return { ...EMPTY_QUEUE, ...raw, items: (raw?.items ?? []).map(trackOf) };
}

export function trackOf(raw: Partial<PartyTrack>): PartyTrack {
  return {
    videoId: raw.videoId ?? '',
    title: raw.title ?? '',
    artist: raw.artist ?? '',
    thumbnailUrl: raw.thumbnailUrl ?? null,
    durationMs: raw.durationMs ?? null,
    fromAutoplay: raw.fromAutoplay ?? false,
    addedBy: raw.addedBy ?? null,
    addedByName: raw.addedByName ?? null,
  };
}

export function memberOf(raw: Partial<PartyMember>): PartyMember {
  return {
    memberId: raw.memberId ?? '',
    userId: raw.userId ?? '',
    displayName: raw.displayName ?? '',
    avatarUrl: raw.avatarUrl ?? null,
    isHost: raw.isHost ?? false,
    connected: raw.connected ?? false,
    joinedAtMs: raw.joinedAtMs ?? 0,
    lastSeenMs: raw.lastSeenMs ?? 0,
    // An older server sends none: the host may do anything, and so, then, may everyone.
    permissions: raw.isHost ? ALL_PERMISSIONS : permissionsOf(raw.permissions, ALL_PERMISSIONS),
    customPermissions: raw.customPermissions ?? false,
  };
}

export function snapshotOf(raw: Partial<PartySnapshot>): PartySnapshot {
  return {
    code: raw.code ?? '',
    createdAtMs: raw.createdAtMs ?? 0,
    maxMembers: raw.maxMembers ?? 5,
    hostOnlyControl: raw.hostOnlyControl ?? false,
    guestPermissions: permissionsOf(raw.guestPermissions, raw.hostOnlyControl ? NO_PERMISSIONS : ALL_PERMISSIONS),
    locked: raw.locked ?? false,
    members: (raw.members ?? []).map(memberOf),
    playback: playbackOf(raw.playback),
    queue: queueOf(raw.queue),
    serverMs: raw.serverMs ?? 0,
  };
}
