import { useMutation } from '@tanstack/react-query';
import { desktop } from '@/desktop';
import { Expand, Link2, Users, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ActivityList,
  LeaveActions,
  NowAndNext,
  PeopleList,
  PillButton,
  PRESET_LABELS,
  Section,
  StatusPill,
  copyCode,
  copyInviteLink,
} from '@/components/party/PartyParts';
import { useSignedIn } from '@/data/music/queries';
import { cleanCode } from '@/party/invite';
import { createParty, messageOf, useParty } from '@/party/listenTogether';
import { PERMISSION_PRESETS, presetOf } from '@/party/models';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';

const iconButton = 'grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-quaternary hover:text-primary';

const hasWindowControls = Boolean(desktop?.windowControls && desktop.platform !== 'darwin');

/**
 * Listen Together beside the music (desktop and wide windows): the party
 * stays in view while the rest of the app is browsed, the way Up Next does.
 * The full page holds the host's settings; this holds what changes minute to
 * minute: who's here, what's playing, who queued what.
 */
export function PartyPanel() {
  const state = useParty();
  const navigate = useNavigate();
  const close = useUi((s) => s.closeSidePanel);
  const openPage = () => {
    close();
    navigate('/listen-together');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Below Windows' minimise/maximise/close, which sit over the panel's top edge; as Up Next does. */}
      <header className={`flex items-center gap-2 px-5 pb-3 ${hasWindowControls ? 'pt-[52px]' : 'pt-[23px]'}`}>
        <span className="min-w-0 flex-1">
          <span className="block type-title-2-emphasized">Listen Together</span>
          {state.code && (
            <span className="mt-1 block">
              <StatusPill state={state} />
            </span>
          )}
        </span>
        <button className={iconButton} aria-label="Open the full Listen Together page" title="Open full page" onClick={openPage}>
          <Expand size={15} />
        </button>
        <button className={iconButton} aria-label="Close" onClick={close}>
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 [scrollbar-width:thin]">
        {state.code ? (
          <>
            <div className="liquid-glass mb-5 flex items-center gap-2 rounded-[16px] px-3 py-2.5">
              <button
                className="min-w-0 flex-1 text-start font-mono text-[20px] font-semibold tracking-[0.24em]"
                title="Copy code"
                onClick={() => copyCode(state.code!)}
              >
                {state.code}
              </button>
              <button className={iconButton} aria-label="Copy invite link" title="Copy invite link" onClick={() => copyInviteLink(state.code!)}>
                <Link2 size={15} />
              </button>
            </div>
            <Section title="Playing">
              <NowAndNext limit={6} />
            </Section>
            <Section
              title="People"
              aside={
                state.you?.isHost ? (
                  <button className="hover:text-primary" onClick={openPage} title="Change what guests can do">
                    Guests: {PRESET_LABELS[presetOf(state.guestPermissions)]}
                  </button>
                ) : (
                  `${state.members.length} of ${state.maxMembers}`
                )
              }
            >
              <PeopleList />
            </Section>
            <ActivityList limit={4} />
            <div className="mt-6">
              <LeaveActions compact />
            </div>
          </>
        ) : (
          <NotInParty />
        )}
      </div>
    </div>
  );
}

function NotInParty() {
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const autoplay = usePlayer((s) => s.autoplay);
  const [code, setCode] = useState('');
  const saved = localStorage.getItem('avyra:party-guest-preset');
  const preset = saved === 'listen' || saved === 'contribute' ? saved : 'dj';
  const start = useMutation({ mutationFn: () => createParty({ autoplayEnabled: autoplay, guestPermissions: PERMISSION_PRESETS[preset] }) });
  const cleaned = cleanCode(code);
  return (
    <div className="flex flex-col gap-4 px-1 pt-2">
      <span className="liquid-glass grid size-12 place-items-center rounded-[16px] text-key">
        <Users size={22} />
      </span>
      <p className="type-body text-secondary">Listen to the same music at the same moment with friends, on any device.</p>
      <PillButton tone="key" disabled={!signedIn || start.isPending} onClick={() => start.mutate()}>
        {start.isPending ? 'Starting…' : 'Start a Party'}
      </PillButton>
      <p className="-mt-2 text-center type-caption-2 text-tertiary">Guests: {PRESET_LABELS[preset]}</p>
      {start.isError && <p className="type-callout text-red">{messageOf(start.error)}</p>}
      {!signedIn && <p className="type-callout text-secondary">Sign in to YouTube Music first.</p>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (cleaned) navigate(`/invite/${cleaned}`);
        }}
      >
        <input
          className="min-w-0 flex-1 rounded-pill border-0 bg-quaternary px-3.5 py-[7px] text-center font-mono type-body tracking-[0.2em] uppercase outline-none placeholder:text-tertiary focus-visible:ring-2 focus-visible:ring-key/60"
          value={code}
          placeholder="CODE"
          aria-label="Party code"
          maxLength={7}
          onChange={(e) => setCode(e.currentTarget.value.toUpperCase())}
        />
        <PillButton type="submit" disabled={!cleaned}>
          Join
        </PillButton>
      </form>
      <button className="type-callout text-key hover:underline" onClick={() => {
        useUi.getState().closeSidePanel();
        navigate('/listen-together');
      }}>
        More options
      </button>
    </div>
  );
}
