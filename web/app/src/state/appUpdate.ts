import { create } from 'zustand';
import { desktop, type UpdateState } from '@/desktop';

/**
 * The desktop app's own updates, from the project's GitHub releases (the
 * phone's channel). The app checks by itself; this mirrors what it's doing
 * for Settings → Updates and the update card (shell/UpdateNotice.tsx).
 */
export const useAppUpdate = create<UpdateState | null>()(() => null);

export const checkForUpdates = () => desktop?.updates?.check();
export const installUpdate = () => desktop?.updates?.install();

if (desktop?.updates) {
  void desktop.updates.state().then((s) => s && useAppUpdate.setState(s, true));
  desktop.updates.onState((next) => useAppUpdate.setState(next, true));
}
