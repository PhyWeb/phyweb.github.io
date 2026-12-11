const { contextBridge, ipcRenderer } = require('electron/renderer')

contextBridge.exposeInMainWorld('electronAPI', {
  getVersion: () => ipcRenderer.invoke('get-version'),
  checkForUpdate: () => ipcRenderer.invoke('check-for-update'),
  close: () => ipcRenderer.send('close'),
  onCloseRequested: (callback) => {
    ipcRenderer.send('register-close-guard');
    const listener = () => callback();
    ipcRenderer.on('window-close-requested', listener);
    return () => ipcRenderer.removeListener('window-close-requested', listener);
  },
  minimize: () => ipcRenderer.send('minimize'),
  restore: () => ipcRenderer.send('restore'),
  maximize: () => ipcRenderer.send('maximize'),
  isMaximized: () => ipcRenderer.invoke('isMaximized'),
  onMaximized: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window-maximized', listener);
    return () => ipcRenderer.removeListener('window-maximized', listener);
  },
  onUnmaximized: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window-unmaximized', listener);
    return () => ipcRenderer.removeListener('window-unmaximized', listener);
  },
  setFullscreen: (val) => ipcRenderer.send('setFullscreen', val),
  isFullscreen: () => ipcRenderer.invoke('isFullscreen'),
  onEnterFullscreen: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window-enter-full-screen', listener);
    return () => ipcRenderer.removeListener('window-enter-full-screen', listener);
  },
  onLeaveFullscreen: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window-leave-full-screen', listener);
    return () => ipcRenderer.removeListener('window-leave-full-screen', listener);
  },
  restoreAndDrag: (screenX, screenY, clickRatioX) => ipcRenderer.invoke('restore-and-drag', screenX, screenY, clickRatioX),
  moveWindowTo: (x, y) => ipcRenderer.send('move-window-to', x, y),

  // Envoi de données (depuis Tracker/Audio vers Grapher)
  openGrapherWindow: (data) => ipcRenderer.send('openGrapherWindow', data),

  // Réception de données (Grapher écoute si on lui envoie des données au démarrage)
  onImportData: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('import-data', listener);
    return () => ipcRenderer.removeListener('import-data', listener);
  }
})