import { contextBridge, ipcRenderer } from 'electron';

/** The tray popup's (tray.html) only way out: its state, its size and the buttons it was given. */
contextBridge.exposeInMainWorld('avyraTray', {
  getState: () => ipcRenderer.invoke('avyra-tray:get-state'),
  onState: (callback: (state: unknown) => void) => {
    ipcRenderer.on('avyra-tray:state', (_event, state: unknown) => callback(state));
  },
  act: (action: string) => ipcRenderer.send('avyra-tray:action', action),
  resize: (height: number) => ipcRenderer.send('avyra-tray:resize', height),
});
