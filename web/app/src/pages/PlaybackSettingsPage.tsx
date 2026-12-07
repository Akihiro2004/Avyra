import { AudioLines, AudioWaveform, Gauge, ListMusic } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { CROSSFADE_CHOICES, usePlayer } from '@/state/player';
import { AUTOMIX_BARS } from '@/playback/automix/choices';
import { useTurnOnAutomix } from '@/shell/AutomixWarning';
import { Select } from '@/components/Select';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';
import {
  MAX_SHORTCUTS,
  PLAYER_SHORTCUTS,
  setPlayerShortcuts,
  SHORTCUT_INFO,
  toggleShortcut,
  usePlayerShortcuts,
} from '@/components/music/PlayerShortcuts';

/** Up to two buttons beside the player's ⋯, numbered in the order they appear. */
function PlayerShortcutsSection() {
  const shortcuts = usePlayerShortcuts();
  const full = shortcuts.length >= MAX_SHORTCUTS;
  return (
    <>
      <h2 className={settingsUi.sectionHeader}>Player Shortcuts</h2>
      <section className={settingsUi.group}>
        {PLAYER_SHORTCUTS.map((s) => {
          const at = shortcuts.indexOf(s);
          const disabled = at < 0 && full;
          return (
            <button
              key={s}
              type="button"
              className={`${settingsUi.row} w-full gap-4 text-left ${disabled ? 'opacity-50' : ''}`}
              aria-pressed={at >= 0}
              disabled={disabled}
              onClick={() => setPlayerShortcuts(toggleShortcut(shortcuts, s))}
            >
              <span className={settingsUi.rowIcon} aria-hidden="true">
                {SHORTCUT_INFO[s].icon(18)}
              </span>
              <span className="flex-1">{SHORTCUT_INFO[s].label}</span>
              {at >= 0 && (
                <span className="grid size-6 place-items-center rounded-full bg-key type-caption-1-emphasized text-white">{at + 1}</span>
              )}
            </button>
          );
        })}
      </section>
      <p className={settingsUi.footer}>
        Pick up to {MAX_SHORTCUTS} buttons to show beside ⋯ in the player. {shortcuts.length === 0 && 'None picked: only ⋯ shows.'}
      </p>
    </>
  );
}

/** Playback settings: autoplay, crossfade, automix, nerd stats. */
export default function PlaybackSettingsPage() {
  const autoplay = usePlayer((s) => s.autoplay);
  const crossfadeSec = usePlayer((s) => s.crossfadeSec);
  const automix = usePlayer((s) => s.automix);
  const automixBars = usePlayer((s) => s.automixBars);
  const showNerdStats = usePlayer((s) => s.showNerdStats);
  const { setAutoplay, setCrossfade, setAutomixBars, setShowNerdStats } = usePlayer.getState();
  const automixWarning = useTurnOnAutomix();

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Playback" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label="AutoPlay"
            detail="When the queue ends, keep playing similar music."
            icon={<ListMusic size={18} />}
            checked={autoplay}
            onChange={setAutoplay}
          />
          <label className={settingsUi.controlRow}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <AudioLines size={18} />
            </span>
            <span className={settingsUi.rowLabel}>Crossfade</span>
            <Select<number | 'automix'>
              label="Crossfade"
              value={automix ? 'automix' : crossfadeSec}
              options={[
                ...CROSSFADE_CHOICES.map((seconds) => ({ value: seconds, label: seconds === 0 ? 'Off' : `${seconds} seconds` })),
                { value: 'automix', label: 'Automix' },
              ]}
              onChange={(value) => (value === 'automix' ? automixWarning.turnOn() : setCrossfade(value))}
            />
          </label>
          {automixWarning.dialog}
          {automix && (
            <label className={settingsUi.controlRow}>
              <span className={settingsUi.rowIcon} aria-hidden="true">
                <AudioWaveform size={18} />
              </span>
              <span className={settingsUi.rowLabel}>Blend Length</span>
              <Select
                label="Blend Length"
                value={automixBars}
                options={AUTOMIX_BARS.map((bars) => ({ value: bars, label: `Up to ${bars} bars` }))}
                onChange={setAutomixBars}
              />
            </label>
          )}
          <Toggle
            label="Show Stats for Nerds"
            detail="Codec, bitrate and sample rate under the artist in the full-screen player, and what Automix is doing."
            icon={<Gauge size={18} />}
            checked={showNerdStats}
            onChange={setShowNerdStats}
          />
        </section>
        <PlayerShortcutsSection />
        {automix && (
          <p className={settingsUi.footer}>
            Automix finds each song’s tempo, key and phrases, then blends on the beat: the next song is time-stretched to match, and
            the bass swaps over halfway. Where it can, it loops a few instrumental bars of each song and ramps the tempo between
            them. Songs it can’t read in time play to the end and crossfade. Based on AutoMix by David Finnegan (AGPL-3.0).
          </p>
        )}
      </div>
    </div>
  );
}
