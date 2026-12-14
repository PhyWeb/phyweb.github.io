const { contextBridge, ipcRenderer } = require('electron/renderer')

function subscribe(channel, callback, passValue = false) {
  const listener = passValue ? (_event, value) => callback(value) : () => callback();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  getVersion: () => ipcRenderer.invoke('get-version'),
  checkForUpdate: () => ipcRenderer.invoke('check-for-update'),
  close: () => ipcRenderer.send('close'),
  onCloseRequested: (callback) => {
    ipcRenderer.send('register-close-guard');
    return subscribe('window-close-requested', callback);
  },
  minimize: () => ipcRenderer.send('minimize'),
  restore: () => ipcRenderer.send('restore'),
  maximize: () => ipcRenderer.send('maximize'),
  isMaximized: () => ipcRenderer.invoke('isMaximized'),
  onMaximized: (callback) => subscribe('window-maximized', callback),
  onUnmaximized: (callback) => subscribe('window-unmaximized', callback),
  setFullscreen: (val) => ipcRenderer.send('setFullscreen', val),
  isFullscreen: () => ipcRenderer.invoke('isFullscreen'),
  onEnterFullscreen: (callback) => subscribe('window-enter-full-screen', callback),
  onLeaveFullscreen: (callback) => subscribe('window-leave-full-screen', callback),
  restoreAndDrag: (screenX, screenY, clickRatioX) => ipcRenderer.invoke('restore-and-drag', screenX, screenY, clickRatioX),
  moveWindowTo: (x, y) => ipcRenderer.send('move-window-to', x, y),

  // Envoi de données (depuis Tracker/Audio vers Grapher)
  openGrapherWindow: (data) => ipcRenderer.send('openGrapherWindow', data),

  // Réception de données (Grapher écoute si on lui envoie des données au démarrage)
  onImportData: (callback) => subscribe('import-data', callback, true)
})