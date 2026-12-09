import type { NavigateFunction } from 'react-router';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { can, createParty, messageOf, useParty } from './listenTogether';
import { PERMISSION_PRESETS } from './models';

/*
 * What song, album and playlist menus say about Listen Together. Out of a party
 * they offer to start one with the thing under the pointer. In one, the
 * familiar actions keep their place but say where they now act (the party),
 * and anything the host hasn't allowed is shown greyed out rather than
 * failing after the click. The actions themselves don't change: this device's
 * player is mirrored onto the party (partySync.ts), and the server checks.
 */

export const NOT_ALLOWED = 'The host hasn’t allowed this';
export const GUEST_PRESET_KEY = 'avyra:party-guest-preset';

export function storedGuestPreset(): 'listen' | 'contribute' | 'dj' {
  const saved = localStorage.getItem(GUEST_PRESET_KEY);
  return saved === 'listen' || saved === 'contribute' ? saved : 'dj';
}

export interface PartyMenu {
  inParty: boolean;
  /** "Party ABC123 · 3 listening", or null outside a party. */
  line: string | null;
  canQueue: boolean;
  canPlayNow: boolean;
}

export function usePartyMenu(): PartyMenu {
  const code = useParty((s) => s.code);
  const count = useParty((s) => s.members.length);
  const canQueue = useParty((s) => can('queue', s));
  const canPlayNow = useParty((s) => can('playNow', s));
  return { inParty: !!code, line: code ? `Party ${code} · ${count} listening` : null, canQueue, canPlayNow };
}

/** Labels for the play and queue actions, in or out of a party. */
export const partyLabels = (inParty: boolean) => ({
  play: inParty ? 'Play for everyone' : 'Play',
  shuffle: inParty ? 'Shuffle for everyone' : 'Shuffle',
  playNext: inParty ? 'Play next in party' : 'Play next',
  addToQueue: inParty ? 'Add to party queue' : 'Add to queue',
  queued: inParty ? 'Added to the party queue' : 'Added to queue',
  next: inParty ? 'Playing next in the party' : 'Playing next',
});

/** The party beside the music on a wide window, its page on a narrow one. */
export function openParty(navigate: NavigateFunction): void {
  const ui = useUi.getState();
  ui.setFullScreen(false);
  if (window.matchMedia('(max-width: 999px)').matches) navigate('/listen-together');
  else if (ui.sidePanel !== 'party') ui.toggleSidePanel('party');
}

/** Plays [play] here, then starts a party around it with the guest access last chosen. */
export async function startPartyWith(play: (() => void) | null, navigate: NavigateFunction): Promise<void> {
  play?.();
  try {
    await createParty({
      autoplayEnabled: usePlayer.getState().autoplay,
      guestPermissions: PERMISSION_PRESETS[storedGuestPreset()],
    });
    toast('Party started. Share the code to invite friends.');
    openParty(navigate);
  } catch (error) {
    toast(messageOf(error));
  }
}
