import { create } from 'zustand';
import { desktop, type LocalLibrary } from '@/desktop';
import { refreshLocalAudio } from '@/playback/localAudio';
import { toast } from '@/state/toast';

/** Local Music, the listener's own files (desktop app; web/desktop/src/localLibrary.ts). */
interface LocalMusicState {
  library: LocalLibrary | null;
  busy: boolean;
}

export const useLocalMusic = create<LocalMusicState>()(() => ({ library: null, busy: false }));

async function run(step: () => Promise<LocalLibrary | null> | undefined, quiet = false): Promise<void> {
  if (!desktop?.library) return;
  useLocalMusic.setState({ busy: true });
  try {
    const library = await step();
    if (library) useLocalMusic.setState({ library });
    await refreshLocalAudio();
  } catch (error) {
    if (!quiet) toast('Couldn’t read your music folders');
    console.warn('Avyra: Local Music', error);
  } finally {
    useLocalMusic.setState({ busy: false });
  }
}

let loaded = false;
/** Shows the last scan at once, then rescans in the background (only changed files are read). */
export function loadLocalMusic(): void {
  if (loaded || !desktop?.library) return;
  loaded = true;
  void run(async () => {
    const known = await desktop!.library!.get();
    if (known) useLocalMusic.setState({ library: known });
    return desktop!.library!.scan();
  }, true);
}

export const rescanLocalMusic = () => run(() => desktop?.library?.scan());
export const addMusicFolder = () => run(() => desktop?.library?.addFolder());
export const removeMusicFolder = (folder: string) => run(() => desktop?.library?.removeFolder(folder));
