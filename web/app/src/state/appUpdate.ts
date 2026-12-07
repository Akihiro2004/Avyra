import { create } from 'zustand';
import { desktop, type UpdateState } from '@/desktop';
import { toast } from '@/state/toast';

/**
 * The desktop app's own updates, from the project's GitHub releases (the
 * phone's channel). The app checks by itself; this mirrors what it's doing
 * for Settings → Updates, and says so when an update is ready.
 */
export const useAppUpdate = create<UpdateState | null>()(() => null);

export const checkForUpdates = () => desktop?.updates?.check();
export const installUpdate = () => desktop?.updates?.install();

if (desktop?.updates) {
  void desktop.updates.state().then((s) => s && useAppUpdate.setState(s, true));
  desktop.updates.onState((next) => {
    const before = useAppUpdate.getState();
    useAppUpdate.setState(next, true);
    if (next.status === 'ready' && before?.status !== 'ready' && next.version) {
      toast(`Avyra ${next.version} is ready to install`, { label: 'Restart', run: () => void installUpdate() }, 12_000);
    }
  });
}
