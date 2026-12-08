import { type ReactNode } from 'react';
import { AudioLines, Drum, Headphones, RotateCcw, Sparkles, Waves, Zap } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { applyProfile, EFFECT_MAX, matchProfile, resetSound, setSound, SOUND_PROFILES, useSound, type SoundState } from '@/playback/sound';
import { ProEqualizer } from './sound/ProEqualizer';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

const EFFECTS: { key: keyof Pick<SoundState, 'clarity' | 'bass' | 'ambience' | 'surround' | 'boost'>; title: string; icon: ReactNode }[] = [
  { key: 'clarity', title: 'Clarity', icon: <Sparkles size={18} /> },
  { key: 'bass', title: 'Bass', icon: <Drum size={18} /> },
  { key: 'ambience', title: 'Ambience', icon: <Waves size={18} /> },
  { key: 'surround', title: 'Surround', icon: <Headphones size={18} /> },
  { key: 'boost', title: 'Dynamic Boost', icon: <Zap size={18} /> },
];

/** Avyra Sound: equaliser, Sound Profiles and effects, as on the phone's Sound page. */
export default function SoundSettingsPage() {
  const sound = useSound();
  const profile = matchProfile(sound);
  const off = !sound.enabled;

  return (
    <div className="mx-auto max-w-[calc(920px+2*var(--body-gutter))]">
      <PageHeader title="Sound" back fallback="/settings" />
      <div className="mx-(--body-gutter) mt-5 mb-[120px] max-w-[920px]">
        <section className={settingsUi.group}>
          <Toggle
            label="Avyra Sound"
            detail="Equaliser and effects on everything you play."
            icon={<AudioLines size={18} />}
            checked={sound.enabled}
            onChange={(enabled) => setSound({ enabled })}
          />
        </section>

        <h2 className={settingsUi.sectionHeader}>Sound Profile</h2>
        <div className={`mx-1 flex flex-wrap gap-2 ${off ? 'pointer-events-none opacity-50' : ''}`}>
          {Object.keys(SOUND_PROFILES).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={profile === name}
              className={`rounded-pill px-3.5 py-1.5 type-callout-emphasized transition-colors ${
                profile === name ? 'bg-key text-white' : 'bg-quinary text-primary hover:bg-quaternary'
              }`}
              onClick={() => applyProfile(name)}
            >
              {name}
            </button>
          ))}
          {!profile && <span className="rounded-pill bg-key/20 px-3.5 py-1.5 type-callout text-key">Custom</span>}
        </div>

        <h2 className={settingsUi.sectionHeader}>Equaliser</h2>
        <section className={`${settingsUi.group} pb-4`}>
          <ProEqualizer disabled={off} />
        </section>
        <p className={settingsUi.footer}>
          Drag a band to move it, scroll over it to change its width, double-click the graph to add one and double-click a band to
          remove it. Shift moves finely; Alt+click turns a band off. Import an AutoEQ ParametricEQ.txt from ⋯ to correct your headphones.
        </p>

        <h2 className={settingsUi.sectionHeader}>Effects</h2>
        <section className={`${settingsUi.group} ${off ? 'opacity-50' : ''}`}>
          {EFFECTS.map(({ key, title, icon }) => (
            <label key={key} className={settingsUi.controlRow}>
              <span className={settingsUi.rowIcon} aria-hidden="true">
                {icon}
              </span>
              <span className={settingsUi.rowLabel}>{title}</span>
              <input
                type="range"
                className="w-[200px] accent-key"
                min={0}
                max={EFFECT_MAX}
                step={1}
                disabled={off}
                value={sound[key]}
                aria-label={title}
                onChange={(e) => setSound({ [key]: Number(e.currentTarget.value) })}
              />
              <span className="w-6 text-right type-body-reduced text-secondary tabular-nums">{sound[key]}</span>
            </label>
          ))}
          <button type="button" className={`${settingsUi.row} w-full gap-4 text-key`} disabled={off} onClick={resetSound}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <RotateCcw size={18} />
            </span>
            <span className="flex-1 text-left">Reset</span>
          </button>
        </section>
        <p className={settingsUi.footer}>
          Profiles set the equaliser and effects together; change anything and it becomes Custom. The spectrum shows what is
          playing once a song has started.
        </p>
      </div>
    </div>
  );
}
