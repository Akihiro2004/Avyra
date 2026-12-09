import { Users } from 'lucide-react';
import { useParty } from '@/party/listenTogether';
import { useUi } from '@/state/ui';

/**
 * Listen Together in the player bar: opens the party beside the music. In a
 * party it shows how many are listening, green while the party is live.
 */
export function PartyButton({ className = '' }: { className?: string }) {
  const open = useUi((s) => s.sidePanel === 'party');
  const toggle = useUi((s) => s.toggleSidePanel);
  const code = useParty((s) => s.code);
  const count = useParty((s) => s.members.length);
  const live = useParty((s) => s.connection === 'live');
  return (
    <button
      className={`relative ${className} ${code ? 'text-key' : ''}`}
      aria-label={code ? `Listen Together, ${count} listening` : 'Listen Together'}
      title={code ? `Listen Together · ${count} listening (J)` : 'Listen Together (J)'}
      aria-pressed={open}
      onClick={() => toggle('party')}
    >
      <Users size={18} strokeWidth={2} />
      {code && (
        <span
          className={`absolute -top-1 -right-1.5 grid h-[14px] min-w-[14px] place-items-center rounded-pill px-[3px] text-[9px] leading-none font-bold text-white ${live ? 'bg-green' : 'bg-tertiary'}`}
        >
          {count}
        </span>
      )}
    </button>
  );
}
