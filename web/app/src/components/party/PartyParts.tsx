import { Check, Copy, Crown, Link2, Lock, LogOut, MoreHorizontal, Power, UserMinus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Dialog, DialogButton } from '@/components/Dialog';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { SegmentedPills } from '@/components/SegmentedPills';
import { inviteUrl } from '@/party/invite';
import { DEFAULT_SERVER, leaveParty, party, partyServer, useParty, type PartyState } from '@/party/listenTogether';
import {
  PERMISSION_PRESETS,
  presetOf,
  type PartyCapability,
  type PartyMember,
  type PartyPermissions,
  type PartyTrack,
  type PermissionPreset,
} from '@/party/models';
import { partyUpcomingAfter } from '@/party/queueReading';
import { toast } from '@/state/toast';

/*
 * The pieces Listen Together is built from, shared by its page and the
 * desktop's side panel so both read the same way: people first, then what's
 * playing and coming up, then the host's settings.
 */

// ---- Words ----------------------------------------------------------------------

export const CAPABILITIES: { key: PartyCapability; label: string; detail: string }[] = [
  { key: 'playback', label: 'Play and pause', detail: 'Pause, resume and seek for everyone' },
  { key: 'skip', label: 'Skip', detail: 'Skip forward or back, or jump to a queued song' },
  { key: 'queue', label: 'Add songs', detail: 'Add songs to the end of the queue or play them next' },
  { key: 'manage', label: 'Edit the queue', detail: 'Reorder and remove queued songs' },
  { key: 'playNow', label: 'Play something new', detail: 'Start a song, album or playlist right away' },
];

export const PRESET_LABELS: Record<PermissionPreset, string> = {
  listen: 'Listen',
  contribute: 'Add songs',
  dj: 'DJ',
  custom: 'Custom',
};

const PRESET_DETAIL: Record<PermissionPreset, string> = {
  listen: 'Guests hear what you play. Only you change the music.',
  contribute: 'Guests can add songs to the queue. Only you play, skip or reorder.',
  dj: 'Everyone can play, skip, queue and pick what’s next.',
  custom: 'Your own mix of what guests can do.',
};

export function presetDetail(preset: PermissionPreset): string {
  return PRESET_DETAIL[preset];
}

/** How a member's access reads in a list: "Host", "DJ", "Can add songs"… */
export function roleOf(member: PartyMember): string {
  if (member.isHost) return 'Host';
  switch (presetOf(member.permissions)) {
    case 'listen':
      return 'Listening';
    case 'contribute':
      return 'Can add songs';
    case 'dj':
      return 'DJ';
    default:
      return 'Custom access';
  }
}

// ---- Avatars ----------------------------------------------------------------------

export function PartyAvatar({
  name,
  url,
  size = 28,
  connected,
  className = '',
}: {
  name: string;
  url: string | null;
  size?: number;
  /** Draws the presence dot; undefined draws none. */
  connected?: boolean;
  className?: string;
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  return (
    <span className={`relative inline-grid flex-none ${className}`} style={{ width: size, height: size }}>
      {url ? (
        <img className="rounded-full object-cover ring-1 ring-white/10" style={style} src={url} alt="" referrerPolicy="no-referrer" />
      ) : (
        <span className="grid place-items-center rounded-full bg-key/25 font-semibold text-key" style={style} aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      {connected !== undefined && (
        <span
          className="absolute -right-px -bottom-px size-[9px] rounded-full bg-tertiary ring-2 ring-(--color-page) data-on:bg-green"
          data-on={connected || undefined}
          aria-label={connected ? 'Connected' : 'Reconnecting'}
        />
      )}
    </span>
  );
}

/** Overlapping faces, the party at a glance (the player bar, the header). */
export function AvatarStack({ members, max = 4, size = 22 }: { members: PartyMember[]; max?: number; size?: number }) {
  const shown = members.slice(0, max);
  const more = members.length - shown.length;
  return (
    <span className="inline-flex items-center">
      {shown.map((m, i) => (
        <span key={m.memberId} className="rounded-full ring-2 ring-(--color-page)" style={{ marginLeft: i ? -size / 3 : 0, zIndex: max - i }}>
          <PartyAvatar name={m.displayName} url={m.avatarUrl} size={size} />
        </span>
      ))}
      {more > 0 && <span className="ms-1 type-caption-2 text-secondary">+{more}</span>}
    </span>
  );
}

// ---- Status -----------------------------------------------------------------------

export function connectionOf(state: PartyState): { tone: 'live' | 'busy' | 'off'; text: string } {
  if (state.connection === 'live') {
    return state.clockSynced ? { tone: 'live', text: `In sync · ${state.roundTripMs} ms` } : { tone: 'busy', text: 'Syncing…' };
  }
  return state.connection === 'connecting' ? { tone: 'busy', text: 'Reconnecting…' } : { tone: 'off', text: 'Offline' };
}

export function StatusPill({ state }: { state: PartyState }) {
  const { tone, text } = connectionOf(state);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-pill bg-quaternary/70 px-2.5 py-[3px] type-caption-2 font-medium text-secondary">
      <span
        className={`size-1.5 rounded-full ${tone === 'live' ? 'bg-green' : tone === 'busy' ? 'animate-pulse bg-key' : 'bg-red'}`}
        aria-hidden="true"
      />
      {text}
    </span>
  );
}

// ---- Invite -----------------------------------------------------------------------

export function partyInviteLink(code: string): string {
  const server = partyServer();
  return inviteUrl(code, server && server !== DEFAULT_SERVER ? server : null);
}

function copy(text: string, done: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast('Couldn’t copy'),
  );
}

export function copyInviteLink(code: string) {
  copy(partyInviteLink(code), 'Invite link copied');
}

export function copyCode(code: string) {
  copy(code, 'Party code copied');
}

/** The code, large and spaced to read aloud, with the two ways to pass it on. */
export function InviteCode({ code, size = 'large' }: { code: string; size?: 'large' | 'compact' }) {
  const large = size === 'large';
  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        className={`font-mono font-semibold tracking-[0.32em] text-primary tabular-nums transition-opacity hover:opacity-80 ${
          large ? 'text-[44px] leading-[52px]' : 'text-[26px] leading-8'
        }`}
        style={{ marginRight: '-0.32em' }}
        title="Copy code"
        onClick={() => copyCode(code)}
      >
        {code}
      </button>
      <div className="flex gap-2">
        <PillButton icon={<Link2 size={14} />} onClick={() => copyInviteLink(code)}>
          Copy Link
        </PillButton>
        <PillButton icon={<Copy size={14} />} onClick={() => copyCode(code)}>
          Copy Code
        </PillButton>
      </div>
    </div>
  );
}

export function PillButton({
  icon,
  children,
  onClick,
  tone = 'plain',
  disabled,
  type = 'button',
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  tone?: 'plain' | 'key' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const look =
    tone === 'key'
      ? 'bg-key-bg text-white hover:brightness-110'
      : tone === 'danger'
        ? 'bg-red/12 text-red hover:bg-red/20'
        : 'liquid-glass text-primary hover:brightness-125';
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 rounded-pill px-3.5 py-[7px] type-callout-emphasized transition-[filter,background-color] duration-150 disabled:opacity-45 ${look}`}
    >
      {icon}
      {children}
    </button>
  );
}

// ---- Sections ---------------------------------------------------------------------

export const partyUi = {
  card: 'rounded-[18px] bg-quinary ring-1 ring-white/8 shadow-[0_6px_24px_rgb(0_0_0/0.16)]',
  heading: 'mx-1 mb-2 flex items-baseline justify-between type-subhead-emphasized text-secondary',
  row: 'relative flex items-center gap-3 px-3.5 py-2.5 hairline-[52px]',
};

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className={partyUi.heading}>
        <span>{title}</span>
        {aside && <span className="type-caption-2 font-normal">{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

// ---- People -----------------------------------------------------------------------

export function PeopleList() {
  const state = useParty();
  const isHost = state.you?.isHost === true;
  const [menu, setMenu] = useState<{ member: PartyMember; anchor: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<PartyMember | null>(null);
  const [removing, setRemoving] = useState<PartyMember | null>(null);
  // Host first, then in the order they came.
  const members = [...state.members].sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.joinedAtMs - b.joinedAtMs);

  return (
    <>
      <div className={`${partyUi.card} overflow-hidden`}>
        {members.map((m) => {
          const you = m.memberId === state.you?.memberId;
          const editable = isHost && !you;
          return (
            <div key={m.memberId} className={partyUi.row}>
              <PartyAvatar name={m.displayName} url={m.avatarUrl} size={30} connected={m.connected} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5 truncate type-body-emphasized">
                  <span className="truncate">{m.displayName}</span>
                  {you && <span className="type-callout text-tertiary">You</span>}
                </span>
                <span className="flex items-center gap-1 type-caption-2 text-secondary">
                  {m.isHost && <Crown size={11} className="text-key" aria-hidden="true" />}
                  {roleOf(m)}
                  {m.customPermissions && <span className="text-tertiary">· just them</span>}
                </span>
              </span>
              {editable && (
                <button
                  type="button"
                  className="grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-quaternary hover:text-primary"
                  aria-label={`What ${m.displayName} can do`}
                  aria-haspopup="menu"
                  onClick={(e) => setMenu({ member: m, anchor: e.currentTarget })}
                >
                  <MoreHorizontal size={16} />
                </button>
              )}
            </div>
          );
        })}
        {state.members.length < state.maxMembers && (
          <div className="px-3.5 py-2.5 type-caption-2 text-tertiary">
            {state.locked ? (
              <span className="inline-flex items-center gap-1">
                <Lock size={11} /> Locked: nobody new can join
              </span>
            ) : (
              `${state.maxMembers - state.members.length} more can join`
            )}
          </div>
        )}
      </div>

      {menu && (
        <MemberMenu
          member={menu.member}
          anchor={menu.anchor}
          guest={state.guestPermissions}
          onClose={() => setMenu(null)}
          onCustom={() => (setEditing(menu.member), setMenu(null))}
          onRemove={() => (setRemoving(menu.member), setMenu(null))}
        />
      )}
      {editing && (
        <PermissionsDialog
          title={`What ${editing.displayName} can do`}
          description="Just for them. Everyone else keeps the party’s settings."
          value={editing.permissions}
          onClose={() => setEditing(null)}
          onSave={(p) => (party.setMemberPermissions(editing.memberId, p), setEditing(null))}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.displayName}?`}
          confirmLabel="Remove"
          onCancel={() => setRemoving(null)}
          onConfirm={() => (party.kick(removing.memberId), setRemoving(null))}
        >
          They leave the party now and can’t rejoin it from this device until tomorrow.
        </ConfirmDialog>
      )}
    </>
  );
}

function MemberMenu({
  member,
  anchor,
  guest,
  onClose,
  onCustom,
  onRemove,
}: {
  member: PartyMember;
  anchor: HTMLElement;
  guest: PartyPermissions;
  onClose: () => void;
  onCustom: () => void;
  onRemove: () => void;
}) {
  const current = member.customPermissions ? presetOf(member.permissions) : null;
  const set = (p: PartyPermissions | null) => (party.setMemberPermissions(member.memberId, p), onClose());
  return (
    <Menu anchor={anchor} onClose={onClose} label={`${member.displayName}’s access`} placement="below-end" panelClassName="w-[250px]">
      <MenuHeader>{member.displayName} can</MenuHeader>
      <MenuItem checked={current === null} description={PRESET_LABELS[presetOf(guest)]} onSelect={() => set(null)}>
        Same as everyone
      </MenuItem>
      {(['listen', 'contribute', 'dj'] as const).map((preset) => (
        <MenuItem key={preset} checked={current === preset} onSelect={() => set(PERMISSION_PRESETS[preset])}>
          {PRESET_LABELS[preset]}
        </MenuItem>
      ))}
      <MenuItem checked={current === 'custom'} onSelect={onCustom}>
        Custom…
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<Crown size={16} />} onSelect={() => (party.transferHost(member.memberId), onClose(), toast(`${member.displayName} is the host now`))}>
        Make Host
      </MenuItem>
      <MenuItem icon={<UserMinus size={16} />} destructive onSelect={onRemove}>
        Remove from Party
      </MenuItem>
    </Menu>
  );
}

// ---- Permissions -------------------------------------------------------------------

export function PermissionToggles({
  value,
  onChange,
  disabled,
}: {
  value: PartyPermissions;
  onChange: (p: PartyPermissions) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col">
      {CAPABILITIES.map(({ key, label, detail }) => (
        <div key={key} className="relative flex items-center gap-3 px-3.5 py-2.5 hairline-[14px]">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-body">{label}</span>
            <span className="type-caption-2 text-secondary">{detail}</span>
          </span>
          <LiquidSwitch checked={value[key]} disabled={disabled} onChange={(on) => onChange({ ...value, [key]: on })} />
        </div>
      ))}
    </div>
  );
}

function PermissionsDialog({
  title,
  description,
  value,
  onSave,
  onClose,
}: {
  title: string;
  description: string;
  value: PartyPermissions;
  onSave: (p: PartyPermissions) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      onSubmit={() => onSave(draft)}
      actions={
        <>
          <DialogButton onClick={onClose}>Cancel</DialogButton>
          <DialogButton tone="primary" type="submit">
            Save
          </DialogButton>
        </>
      }
    >
      <div className="-mx-1 overflow-hidden rounded-[14px] bg-quinary">
        <PermissionToggles value={draft} onChange={setDraft} />
      </div>
    </Dialog>
  );
}

/**
 * What every guest may do: three presets for the usual party, and the five
 * switches underneath for anything else.
 */
export function GuestAccess({ value, onChange }: { value: PartyPermissions; onChange: (p: PartyPermissions) => void }) {
  const preset = presetOf(value);
  const [customOpen, setCustomOpen] = useState(preset === 'custom');
  const showCustom = customOpen || preset === 'custom';
  return (
    <div className={`${partyUi.card} overflow-hidden`}>
      <div className="flex flex-col gap-2.5 px-3.5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="type-body-emphasized">Guests can</span>
          <SegmentedPills<PermissionPreset>
            label="What guests can do"
            value={preset}
            options={(['listen', 'contribute', 'dj', 'custom'] as const).map((p) => ({ value: p, label: PRESET_LABELS[p] }))}
            onChange={(p) => {
              if (p === 'custom') return setCustomOpen(true);
              setCustomOpen(false);
              onChange(PERMISSION_PRESETS[p]);
            }}
          />
        </div>
        <p className="type-caption-2 text-secondary">{presetDetail(preset)}</p>
      </div>
      {showCustom && (
        <div className="border-t-[0.5px] border-vibrant-divider">
          <PermissionToggles value={value} onChange={onChange} />
        </div>
      )}
    </div>
  );
}

/** A guest's own view: what they can and can't do, so nothing is a surprise. */
export function YourAccess({ permissions }: { permissions: PartyPermissions }) {
  return (
    <div className={`${partyUi.card} grid grid-cols-1 gap-x-4 gap-y-1.5 px-3.5 py-3 sm:grid-cols-2`}>
      {CAPABILITIES.map(({ key, label }) => (
        <span key={key} className={`inline-flex items-center gap-2 type-callout ${permissions[key] ? 'text-primary' : 'text-tertiary'}`}>
          {permissions[key] ? <Check size={14} className="text-green" /> : <X size={14} />}
          {label}
        </span>
      ))}
    </div>
  );
}

// ---- Queue ------------------------------------------------------------------------

export function TrackRow({ track, members, now = false }: { track: PartyTrack; members: PartyMember[]; now?: boolean }) {
  const adder = track.addedBy ? members.find((m) => m.memberId === track.addedBy) : null;
  const by = track.fromAutoplay ? 'AutoPlay' : (adder?.displayName ?? track.addedByName ?? null);
  return (
    <div className="flex items-center gap-3 px-3.5 py-2">
      {track.thumbnailUrl ? (
        <img className={`flex-none rounded-[6px] object-cover ${now ? 'size-11' : 'size-9'}`} src={track.thumbnailUrl} alt="" referrerPolicy="no-referrer" />
      ) : (
        <span className={`flex-none rounded-[6px] bg-quaternary ${now ? 'size-11' : 'size-9'}`} />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate ${now ? 'type-body-emphasized' : 'type-body'}`}>{track.title || track.videoId}</span>
        <span className="truncate type-caption-2 text-secondary">{track.artist}</span>
      </span>
      {by && (
        <span className="flex flex-none items-center gap-1.5 type-caption-2 text-tertiary" title={`Added by ${by}`}>
          {adder && <PartyAvatar name={adder.displayName} url={adder.avatarUrl} size={16} />}
          <span className="max-w-[72px] truncate">{by}</span>
        </span>
      )}
    </div>
  );
}

export function NowAndNext({ limit = 5 }: { limit?: number }) {
  const state = useParty();
  const track = state.playback.track;
  if (!track) {
    return <div className={`${partyUi.card} px-3.5 py-4 type-callout text-secondary`}>Nothing’s playing yet. Play something and everyone hears it.</div>;
  }
  const upcoming = partyUpcomingAfter(state.queue, state.playback, track.videoId);
  const shown = upcoming.slice(0, limit);
  return (
    <div className={`${partyUi.card} overflow-hidden py-1`}>
      <TrackRow track={track} members={state.members} now />
      {state.playback.startedByName && <p className="-mt-1 px-3.5 pb-1.5 ps-[70px] type-caption-2 text-tertiary">Started by {state.playback.startedByName}</p>}
      {shown.length > 0 && (
        <>
          <div className="mx-3.5 mt-1 border-t-[0.5px] border-vibrant-divider pt-2 pb-0.5 type-caption-2 font-semibold tracking-wide text-tertiary uppercase">
            Up next{upcoming.length > shown.length ? ` · ${upcoming.length}` : ''}
          </div>
          {shown.map((t, i) => (
            <TrackRow key={`${t.videoId}-${i}`} track={t} members={state.members} />
          ))}
        </>
      )}
    </div>
  );
}

// ---- Activity ---------------------------------------------------------------------

export function ActivityList({ limit = 6 }: { limit?: number }) {
  const activity = useParty((s) => s.activity);
  if (!activity.length) return null;
  return (
    <Section title="Activity">
      <ol className={`${partyUi.card} flex flex-col gap-0.5 px-3.5 py-2.5`}>
        {activity.slice(0, limit).map((a, i) => (
          <li key={i} className="flex items-baseline gap-2 type-callout">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold">{a.by}</span> <span className="text-secondary">{lowerFirst(a.detail || a.action)}</span>
            </span>
            <time className="flex-none type-caption-2 text-tertiary tabular-nums">
              {new Date(a.atMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </time>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function lowerFirst(text: string): string {
  return text ? text[0]!.toLowerCase() + text.slice(1) : text;
}

// ---- Leaving ----------------------------------------------------------------------

/** Leave, and for the host, End for Everyone, each behind a question. */
export function LeaveActions({ onLeft, compact = false }: { onLeft?: () => void; compact?: boolean }) {
  const isHost = useParty((s) => s.you?.isHost === true);
  const others = useParty((s) => s.members.length - 1);
  const [asking, setAsking] = useState<'leave' | 'end' | null>(null);
  return (
    <div className={`flex flex-wrap gap-2 ${compact ? '' : 'justify-center'}`}>
      <PillButton tone="danger" icon={<LogOut size={14} />} onClick={() => setAsking('leave')}>
        Leave
      </PillButton>
      {isHost && others > 0 && (
        <PillButton tone="danger" icon={<Power size={14} />} onClick={() => setAsking('end')}>
          End for Everyone
        </PillButton>
      )}
      {asking === 'leave' && (
        <ConfirmDialog
          title="Leave the party?"
          confirmLabel="Leave"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void leaveParty().then(onLeft);
          }}
        >
          {isHost && others > 0 ? 'The party carries on, and someone else becomes the host.' : 'Your own queue comes back as it was.'}
        </ConfirmDialog>
      )}
      {asking === 'end' && (
        <ConfirmDialog
          title="End the party for everyone?"
          confirmLabel="End Party"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void party.endParty().then(onLeft);
          }}
        >
          Everyone leaves, and the code stops working.
        </ConfirmDialog>
      )}
    </div>
  );
}

/**
 * How many are in the party, green while it's live. On the player's ⋯ (where
 * Listen Together lives) and on its menu row, so the party is easy to find.
 */
export function PartyCountBadge({ floating = false }: { floating?: boolean }) {
  const code = useParty((s) => s.code);
  const count = useParty((s) => s.members.length);
  const live = useParty((s) => s.connection === 'live');
  if (!code) return null;
  return (
    <span
      aria-hidden="true"
      className={`grid h-[14px] min-w-[14px] place-items-center rounded-pill px-[3px] text-[9px] leading-none font-bold text-white ${live ? 'bg-green' : 'bg-tertiary'} ${floating ? 'pointer-events-none absolute -top-1 -right-1.5' : ''}`}
    >
      {count}
    </span>
  );
}
