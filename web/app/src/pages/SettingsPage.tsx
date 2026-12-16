import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
  Archive,
  ChevronRight,
  Download,
  Gauge,
  Laptop,
  Globe,
  HardDrive,
  MoreHorizontal,
  Music,
  Palette,
  PlayCircle,
  Puzzle,
  Search,
  User,
  Users,
  Video,
  Monitor,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import { ensureAddonsLoaded, useAddons } from '@/addons/store';
import { config } from '@/config';
import { PageHeader } from '@/components/PageHeader';
import { PrefetchLink } from '@/components/PrefetchLink';
import { useParty } from '@/party/useParty';
import { Select } from '@/components/Select';
import { matchProfile, useSound } from '@/playback/sound';
import { useAppUpdate } from '@/state/appUpdate';
import { useConnect } from '@/connect/session';
import { settingsUi } from './settingsStyles';

export function Glyph({ Icon, color, ink }: { Icon: ComponentType<{ size?: number }>; color: string; ink?: string }) {
  return (
    <span className={settingsUi.integrationIcon} style={{ backgroundColor: color, ...(ink && { color: ink }) }}>
      <Icon size={15} />
    </span>
  );
}

export function LinkRow({ to, icon, title, value }: { to: string; icon?: ReactNode; title: string; value?: string | null }) {
  return (
    <PrefetchLink to={to} className={`${icon ? settingsUi.integration : settingsUi.integrationPlain} ${settingsUi.linkRow}`}>
      {icon}
      <span className={settingsUi.integrationName}>{title}</span>
      <span className={settingsUi.value}>
        {value}
        <ChevronRight size={16} />
      </span>
    </PrefetchLink>
  );
}

/** A grouped card of navigation rows. */
function Card({ children, className = 'mb-4' }: { children: ReactNode; className?: string }) {
  return <section className={`${settingsUi.group} ${className}`.trim()}>{children}</section>;
}

/** Settings -> Addons, with how many are on. */
function AddonsLinkRow() {
  const sources = useAddons((s) => s.sources);
  const loaded = useAddons((s) => s.loaded);
  useEffect(() => void ensureAddonsLoaded(), []);
  const on = sources.filter((s) => s.enabled).length;
  const value = !loaded ? null : sources.length === 0 ? 'None' : on === 1 ? '1 on' : `${on} on`;
  return <LinkRow to="/settings/addons" icon={<Puzzle size={20} />} title="Addons" value={value} />;
}

/** The desktop app's version, and whether an update is waiting. */
function UpdatesLinkRow() {
  const update = useAppUpdate();
  const value =
    update?.status === 'ready'
      ? `${update.version} ready`
      : update?.status === 'downloading'
        ? `Downloading ${Math.round((update.progress ?? 0) * 100)}%`
        : update
          ? `Version ${update.current}`
          : null;
  return <LinkRow to="/settings/updates" icon={<RefreshCw size={20} />} title="Updates" value={value} />;
}

function SoundLinkRow() {
  const enabled = useSound((s) => s.enabled);
  const profile = useSound((s) => matchProfile(s));
  return (
    <LinkRow to="/settings/sound" icon={<SlidersHorizontal size={20} />} title="Sound" value={enabled ? (profile ?? 'Custom') : 'Off'} />
  );
}
/** Settings -> Connect to Phone, under Listen Together as on the phone. */
function ConnectLinkRow() {
  const snapshot = useConnect((s) => s.snapshot);
  const connected = snapshot?.devices.filter((d) => d.connected) ?? [];
  const value = !snapshot?.enabled
    ? 'Off'
    : connected.length
      ? `Connected to ${connected.map((d) => d.name).join(', ')}`
      : 'Play on your phone over Wi-Fi, hotspot or USB';
  return <LinkRow to="/settings/connect" icon={<Laptop size={20} />} title="Connect to Phone" value={value} />;
}


/** Main settings page, mirroring the Android SettingsSheet layout. */
export default function SettingsPage() {
  const party = useParty();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const match = (title: string) => !q || title.toLowerCase().includes(q);
  const accountMatch = match('Accounts') || match('Account & Integrations');
  const listenTogetherMatch = match('Listen Together');
  const addonsMatch = config.desktop && (match('Addons') || match('Sources'));
  const generalMatch = [
    'Downloads',
    'Playback',
    'Sound',
    'Content Preference',
    'Appearance',
    'Performance',
    'Local Music',
    'Storage',
    'Backup and Restore',
    'Miscellaneous',
    'Language',
    'Addons',
    'Desktop',
    'Updates',
    'Version',
    ...(config.desktop ? ['Bit-Perfect', 'Bit Perfect', 'DAC', 'WASAPI'] : []),
  ].some((title) => match(title));
  const playbackMatch =
    match('Playback') || (config.desktop && (match('Bit-Perfect') || match('Bit Perfect') || match('DAC') || match('WASAPI')));
  const connectMatch = config.desktop && match('Connect to Phone');
  const anyMatch = accountMatch || listenTogetherMatch || connectMatch || generalMatch;

  const [wifiQuality, setWifiQuality] = useState('Auto');

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Settings" />
      <div className={settingsUi.body}>
        <div className="relative mb-3">
          <form className="relative flex items-center" role="search" onSubmit={(e) => e.preventDefault()}>
            <Search size={15} strokeWidth={2.4} className="pointer-events-none absolute left-2.5 text-secondary" aria-hidden="true" />
            <input
              className="h-[38px] w-full rounded-pill border border-search-border bg-page pt-1.5 pr-[30px] pb-[5px] pl-7 type-body text-primary placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
              type="search"
              value={query}
              placeholder="Search settings"
              aria-label="Search settings"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
            {query && (
              <button
                type="button"
                className="absolute right-[9px] grid size-4 place-items-center rounded-full bg-tertiary text-page"
                aria-label="Clear"
                onClick={() => setQuery('')}
              >
                <X size={12} strokeWidth={3} />
              </button>
            )}
          </form>
        </div>

        {/* Accounts */}
        {(accountMatch || listenTogetherMatch || connectMatch) && (
          <>
            <h2 className={settingsUi.sectionHeaderFirst}>Accounts</h2>
            <Card>
              {accountMatch && (
                <LinkRow to="/settings/account" icon={<User size={20} />} title="Account & Integrations" value="YouTube Music, Spotify, Discord and more" />
              )}
              {listenTogetherMatch && (
                <LinkRow to="/settings/listen-together" icon={<Users size={20} />} title="Listen Together" value={party.code ? `In party ${party.code}` : 'Listen in sync with friends'} />
              )}
              {connectMatch && <ConnectLinkRow />}
            </Card>
          </>
        )}

        {/* Audio Quality section */}
        {(match('Audio Quality') || match('Quality')) && (
          <>
            <h2 className={settingsUi.sectionHeader}>Audio Quality</h2>
            <Card>
              {match('Quality') && (
                <label className={settingsUi.controlRow}>
                  <span className={settingsUi.rowIcon} aria-hidden="true"><Volume2 size={18} /></span>
                  <span className={settingsUi.rowLabel}>Quality</span>
                  <Select<string>
                    label="Quality"
                    value={wifiQuality}
                    options={[
                      { value: 'Auto', label: 'Auto' },
                      { value: 'High', label: 'High' },
                      { value: 'Low', label: 'Low' },
                    ]}
                    onChange={setWifiQuality}
                  />
                </label>
              )}
            </Card>
          </>
        )}

        {/* General settings */}
        {generalMatch && (
          <Card>
            {addonsMatch && <AddonsLinkRow />}
            {match('Downloads') && (
              <LinkRow to="/settings/downloads" icon={<Download size={20} />} title="Downloads" value="Offline playback" />
            )}
            {playbackMatch && (
              <LinkRow to="/settings/playback" icon={<PlayCircle size={20} />} title="Playback" value="Autoplay, crossfade, Automix" />
            )}
            {(match('Sound') || match('Equaliser')) && <SoundLinkRow />}
            {match('Content Preference') && (
              <LinkRow to="/settings/content" icon={<Video size={20} />} title="Content Preference" value="Music-only playback" />
            )}
            {match('Appearance') && (
              <LinkRow to="/settings/appearance" icon={<Palette size={20} />} title="Appearance" value="Theme and artwork" />
            )}
            {match('Performance') && (
              <LinkRow to="/settings/performance" icon={<Gauge size={20} />} title="Performance" value="Frame rate and battery" />
            )}
            {match('Local Music') && (
              <LinkRow to="/settings/local-music" icon={<Music size={20} />} title="Local Music" value="Your own music files" />
            )}
            {match('Storage') && (
              <LinkRow to="/settings/storage" icon={<HardDrive size={20} />} title="Storage" value="Cache and data" />
            )}
            {match('Backup and Restore') && (
              <LinkRow to="/settings/backup-restore" icon={<Archive size={20} />} title="Backup and Restore" value="Export and import data" />
            )}
            {match('Miscellaneous') && (
              <LinkRow to="/settings/miscellaneous" icon={<MoreHorizontal size={20} />} title="Miscellaneous" value="Other options" />
            )}
            {match('Language') && (
              <LinkRow to="/settings/language" icon={<Globe size={20} />} title="Language" value="App language" />
            )}
            {config.desktop && match('Desktop') && (
              <LinkRow to="/settings/desktop" icon={<Monitor size={20} />} title="Desktop" value="Window and tray" />
            )}
            {config.desktop && (match('Updates') || match('Version')) && <UpdatesLinkRow />}
          </Card>
        )}

        {q && !anyMatch && (
          <p className="py-10 text-center type-body text-secondary">No settings match “{query.trim()}”</p>
        )}

      </div>
    </div>
  );
}
