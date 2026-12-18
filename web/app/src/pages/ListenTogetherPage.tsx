import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, Lock, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import {
  ActivityList,
  AvatarStack,
  GuestAccess,
  InviteCode,
  LeaveActions,
  NowAndNext,
  PartyAvatar,
  PeopleList,
  PillButton,
  PRESET_LABELS,
  presetDetail,
  Section,
  StatusPill,
  YourAccess,
  partyUi,
} from '@/components/party/PartyParts';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { SegmentedPills } from '@/components/SegmentedPills';
import { Select } from '@/components/Select';
import { useSignedIn } from '@/data/music/queries';
import { cleanCode, CODE_LENGTH } from '@/party/invite';
import {
  createParty,
  joinParty,
  messageOf,
  party,
  partySettings,
  previewParty,
  savePartySettings,
  useParty,
} from '@/party/listenTogether';
import { PERMISSION_PRESETS, type PermissionPreset } from '@/party/models';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';

const page = 'mx-auto max-w-[calc(680px+2*var(--body-gutter))]';
const body = 'mx-(--body-gutter) mt-4 mb-[140px] max-w-[680px]';
const errorText = 'mt-3 text-center type-callout text-red';
const GUEST_PRESET_KEY = 'avyra:party-guest-preset';

/**
 * Listen Together. Out of a party: start one (choosing up front what guests
 * may do) or join by code. In one: the code to share, who's here and what each
 * of them may do, what's playing and who queued it, and the host's settings.
 * Reached from the player bar, the ⋯ menu, Settings and invite links
 * (`/invite/:code`), where joining waits for a tap so the browser lets audio start.
 */
export default function ListenTogetherPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const inviteCode = params.code ? cleanCode(params.code) : null;
  const state = useParty();
  const signedIn = useSignedIn();

  return (
    <div className={page}>
      <PageHeader title="Listen Together" back fallback="/" actions={state.code ? <StatusPill state={state} /> : undefined} />
      <div className={body}>
        {state.code ? (
          <InParty />
        ) : inviteCode ? (
          <InviteCard code={inviteCode} server={search.get('server')} signedIn={signedIn} />
        ) : (
          <StartOrJoin signedIn={signedIn} />
        )}
        {state.error && !state.code && <p className={errorText}>{state.error}</p>}
      </div>
    </div>
  );
}

function SignInFirst() {
  return (
    <p className="rounded-[14px] bg-key/10 px-4 py-3 type-callout text-primary">
      Listen Together uses your YouTube Music account for your name and picture. Sign in from the account button, then come back.
    </p>
  );
}

// ---- Out of a party -----------------------------------------------------------------

function storedPreset(): Exclude<PermissionPreset, 'custom'> {
  const saved = localStorage.getItem(GUEST_PRESET_KEY);
  return saved === 'listen' || saved === 'contribute' || saved === 'dj' ? saved : 'dj';
}

function StartOrJoin({ signedIn }: { signedIn: boolean }) {
  const navigate = useNavigate();
  const autoplay = usePlayer((s) => s.autoplay);
  const [preset, setPreset] = useState(storedPreset);
  const [code, setCode] = useState('');
  const create = useMutation({
    mutationFn: () => createParty({ autoplayEnabled: autoplay, guestPermissions: PERMISSION_PRESETS[preset] }),
  });
  const cleaned = cleanCode(code);

  return (
    <div className="flex flex-col gap-4">
      <Hero />
      {!signedIn && <SignInFirst />}

      <div className="grid gap-4 sm:grid-cols-[1.25fr_1fr]">
        <div className={`${partyUi.card} flex flex-col gap-3 p-5`}>
          <div>
            <h2 className="type-title-3-emphasized">Start a party</h2>
            <p className="mt-0.5 type-callout text-secondary">Whatever you’re playing comes with you.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="type-caption-2 font-semibold tracking-wide text-tertiary uppercase">Guests can</span>
            <SegmentedPills<Exclude<PermissionPreset, 'custom'>>
              label="What guests can do"
              value={preset}
              options={(['listen', 'contribute', 'dj'] as const).map((p) => ({ value: p, label: PRESET_LABELS[p] }))}
              onChange={(p) => (setPreset(p), localStorage.setItem(GUEST_PRESET_KEY, p))}
            />
            <p className="min-h-9 type-caption-2 text-secondary">{presetDetail(preset)} You can change this, or set it per person, later.</p>
          </div>
          <PillButton tone="key" disabled={!signedIn || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? 'Starting…' : 'Start Party'}
          </PillButton>
          {create.isError && <p className="type-callout text-red">{messageOf(create.error)}</p>}
        </div>

        <form
          className={`${partyUi.card} flex flex-col gap-3 p-5`}
          onSubmit={(e) => {
            e.preventDefault();
            if (cleaned) navigate(`/invite/${cleaned}`);
          }}
        >
          <div>
            <h2 className="type-title-3-emphasized">Join a party</h2>
            <p className="mt-0.5 type-callout text-secondary">Type the code a friend shared.</p>
          </div>
          <input
            className="w-full rounded-[12px] border-0 bg-quaternary px-3 py-2.5 text-center font-mono text-[22px] font-semibold tracking-[0.3em] text-primary uppercase outline-none placeholder:text-tertiary/60 focus-visible:ring-2 focus-visible:ring-key/60"
            value={code}
            maxLength={CODE_LENGTH + 1}
            placeholder="ABC123"
            aria-label="Party code"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setCode(e.currentTarget.value.toUpperCase())}
          />
          <PillButton type="submit" tone="key" disabled={!cleaned}>
            Join
          </PillButton>
        </form>
      </div>

      <Options />
    </div>
  );
}

function Hero() {
  return (
    <div className="relative overflow-hidden rounded-[22px] px-6 py-7 ring-1 ring-white/8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_140%_at_0%_0%,color-mix(in_srgb,var(--color-key)_32%,transparent),transparent_60%),radial-gradient(90%_120%_at_100%_100%,color-mix(in_srgb,var(--color-key)_14%,transparent),transparent_70%)]" />
      <div className="relative flex items-center gap-5">
        <span className="liquid-glass grid size-16 flex-none place-items-center rounded-[20px] text-key">
          <Users size={30} strokeWidth={1.8} />
        </span>
        <div className="min-w-0">
          <p className="type-title-2-emphasized">Hear it together</p>
          <p className="mt-1 type-body text-secondary">
            Everyone in the party hears the same song at the same moment, on a phone, a TV or a computer. You decide who can change it.
          </p>
        </div>
      </div>
    </div>
  );
}

function Options() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(partySettings);
  const update = (change: Partial<typeof settings>) => {
    savePartySettings(change);
    setSettings(partySettings());
  };
  const field =
    'w-[220px] flex-none rounded-[10px] border-0 bg-quaternary px-3 py-[7px] type-body text-primary outline-none placeholder:text-tertiary focus-visible:ring-2 focus-visible:ring-key/60';
  return (
    <div>
      <button type="button" className="mx-1 inline-flex items-center gap-1 type-callout-emphasized text-secondary hover:text-primary" onClick={() => setOpen(!open)} aria-expanded={open}>
        Options
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className={`${partyUi.card} mt-2 overflow-hidden`}>
          <label className="relative flex items-center justify-between gap-4 px-4 py-3 hairline-[16px]">
            <span className="flex flex-col">
              <span className="type-body">Your name in parties</span>
              <span className="type-caption-2 text-secondary">Empty uses your YouTube name.</span>
            </span>
            <input className={field} placeholder="Your YouTube name" value={settings.nickname} maxLength={80} onChange={(e) => update({ nickname: e.currentTarget.value })} />
          </label>
          <label className="relative flex items-center justify-between gap-4 px-4 py-3">
            <span className="flex flex-col">
              <span className="type-body">Party server</span>
              <span className="type-caption-2 text-secondary">Empty uses Avyra’s. Guests use the server the party is on.</span>
            </span>
            <input className={field} placeholder="Avyra’s server" value={settings.customServer} onChange={(e) => update({ customServer: e.currentTarget.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

/** An invite: whose party and who's in it, then a tap to join (the tap also lets the browser start audio). */
function InviteCard({ code, server, signedIn }: { code: string; server: string | null; signedIn: boolean }) {
  const preview = useQuery({ queryKey: ['party', 'preview', code, server], queryFn: () => previewParty(code, server), retry: false });
  const join = useMutation({ mutationFn: () => joinParty(code, server) });
  const data = preview.data;
  const closed = data?.isFull || data?.locked;
  return (
    <div className={`${partyUi.card} flex flex-col items-center gap-4 px-6 py-9 text-center`}>
      <p className="type-caption-2 font-semibold tracking-wide text-tertiary uppercase">You’re invited</p>
      <p className="font-mono text-[40px] leading-[48px] font-semibold tracking-[0.3em]" style={{ marginRight: '-0.3em' }}>
        {code}
      </p>
      {preview.isPending && <p className="type-callout text-secondary">Looking up the party…</p>}
      {preview.isError && <p className="type-callout text-red">{messageOf(preview.error)}</p>}
      {data && (
        <div className="flex flex-col items-center gap-2">
          {data.members.length > 0 && (
            <span className="inline-flex">
              {data.members.map((m, i) => (
                <span key={i} className="rounded-full ring-2 ring-(--color-page)" style={{ marginLeft: i ? -10 : 0 }}>
                  <PartyAvatar name={m.displayName} url={m.avatarUrl} size={40} />
                </span>
              ))}
            </span>
          )}
          <p className="type-title-3-emphasized">{data.hostName ? `${data.hostName}’s party` : 'A Listen Together party'}</p>
          {data.memberCount > 0 && (
            <p className="type-callout text-secondary">
              {data.memberCount} of {data.maxMembers} listening
            </p>
          )}
        </div>
      )}
      {!signedIn && <SignInFirst />}
      <PillButton tone="key" disabled={!signedIn || join.isPending || closed || preview.isError} onClick={() => join.mutate()}>
        {data?.locked ? (
          <>
            <Lock size={14} /> The host locked this party
          </>
        ) : data?.isFull ? (
          'This party is full'
        ) : join.isPending ? (
          'Joining…'
        ) : (
          'Join Party'
        )}
      </PillButton>
      {join.isError && <p className="type-callout text-red">{messageOf(join.error)}</p>}
    </div>
  );
}

// ---- In a party ---------------------------------------------------------------------

function InParty() {
  const state = useParty();
  const navigate = useNavigate();
  const isHost = state.you?.isHost === true;
  const openPanel = () => useUi.getState().toggleSidePanel('party');

  return (
    <div className="flex flex-col">
      <div className={`${partyUi.card} relative overflow-hidden px-6 pt-7 pb-6`}>
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(100%_90%_at_50%_0%,color-mix(in_srgb,var(--color-key)_22%,transparent),transparent_70%)]" />
        <div className="relative flex flex-col items-center gap-4">
          <AvatarStack members={state.members} max={6} size={30} />
          <InviteCode code={state.code!} />
          <p className="type-caption-2 text-tertiary">Read it out or send the link. O and I aren’t used, so an “oh” is a zero.</p>
        </div>
      </div>
      {state.error && <p className={errorText}>{state.error}</p>}

      <div className="mt-6 grid gap-6 md:grid-cols-2 md:gap-5 [&>section]:mt-0">
        <Section title="Playing" aside={<button className="hover:text-primary" onClick={openPanel}>Show beside the music</button>}>
          <NowAndNext />
        </Section>
        <Section title="People" aside={`${state.members.length} of ${state.maxMembers}`}>
          <PeopleList />
        </Section>
      </div>

      {isHost ? <HostSettings /> : (
        <Section title="What you can do">
          <YourAccess permissions={state.you?.permissions ?? PERMISSION_PRESETS.listen} />
          <p className="mx-1 mt-2 type-caption-2 text-tertiary">The host decides. Your own pause only pauses this device.</p>
        </Section>
      )}

      <ActivityList />

      <div className="mt-8">
        <LeaveActions onLeft={() => navigate('/listen-together')} />
      </div>
    </div>
  );
}

function HostSettings() {
  const state = useParty();
  const sizes = Array.from({ length: 9 }, (_, i) => i + 2).filter((n) => n >= state.members.length);
  return (
    <>
      <Section title="Guest access">
        <GuestAccess value={state.guestPermissions} onChange={party.setGuestPermissions} />
        <p className="mx-1 mt-2 type-caption-2 text-tertiary">To give one person different access, use ⋯ beside their name.</p>
      </Section>
      <Section title="Party">
        <div className={`${partyUi.card} overflow-hidden`}>
          <SettingRow label="AutoPlay" detail="Keep going with similar music when the queue runs out.">
            <LiquidSwitch checked={state.playback.autoplayEnabled} onChange={party.setAutoplay} />
          </SettingRow>
          <SettingRow label="Lock party" detail="Nobody new can join. People already here can rejoin.">
            <LiquidSwitch checked={state.locked} onChange={party.setLocked} />
          </SettingRow>
          <SettingRow label="Party size" detail="How many devices can be in the party." last>
            <Select label="Party size" value={state.maxMembers} options={sizes.map((n) => ({ value: n, label: `${n} devices` }))} onChange={party.setMaxMembers} />
          </SettingRow>
        </div>
      </Section>
    </>
  );
}

function SettingRow({ label, detail, children, last = false }: { label: string; detail: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`relative flex items-center gap-4 px-3.5 py-3 ${last ? '' : 'hairline-[14px]'}`}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body">{label}</span>
        <span className="type-caption-2 text-secondary">{detail}</span>
      </span>
      {children}
    </div>
  );
}
