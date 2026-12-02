const { contextBridge, ipcRenderer } = require('electron/renderer')

contextBridge.exposeInMainWorld('electronAPI', {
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
  onMaximized: (callback) => ipcRenderer.on('window-maximized', callback),
  onUnmaximized: (callback) => ipcRenderer.on('window-unmaximized', callback),
  setFullscreen: (val) => ipcRenderer.send('setFullscreen', val),
  isFullscreen: () => ipcRenderer.invoke('isFullscreen'),
  onEnterFullscreen: (callback) => ipcRenderer.on('window-enter-full-screen', callback),
  onLeaveFullscreen: (callback) => ipcRenderer.on('window-leave-full-screen', callback),
  restoreAndDrag: (screenX, screenY, clickRatioX) => ipcRenderer.invoke('restore-and-drag', screenX, screenY, clickRatioX),
  moveWindowTo: (x, y) => ipcRenderer.send('move-window-to', x, y),

  // Envoi de données (depuis Tracker/Audio vers Grapher)
  openGrapherWindow: (data) => ipcRenderer.send('openGrapherWindow', data),

  // Réception de données (Grapher écoute si on lui envoie des données au démarrage)
  onImportData: (callback) => ipcRenderer.on('import-data', (_event, value) => callback(value))
})