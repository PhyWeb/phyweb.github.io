const { app, BrowserWindow, shell, globalShortcut, screen, systemPreferences } = require('electron/main')
const { ipcMain, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { fileURLToPath } = require('node:url')

// Protocoles externes autorisés pour shell.openExternal
const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'ms-windows-store:']);
const APP_ROOT = path.resolve(__dirname);

const isInternalHtmlFile = (parsedUrl) => {
  if (parsedUrl.protocol !== 'file:') return false;
  try {
    const targetPath = path.resolve(fileURLToPath(parsedUrl));
    const relative = path.relative(APP_ROOT, targetPath);
    return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative) && targetPath.toLowerCase().endsWith('.html');
  } catch (_) {
    return false;
  }
};

// Création d'un Set global pour stocker les références des fenêtres
const windows = new Set();
// Fenêtres ayant enregistré un garde-fou de fermeture (NavigationManager)
const guardedWindows = new WeakSet();
// Fenêtres dont la fermeture a déjà été confirmée par le renderer
const forceClosingWindows = new WeakSet();

const createWindow = (winPath) => {
  // Définit le chemin du fichier de sauvegarde dans les données de l'utilisateur (AppData)
  const stateFileName = winPath.replace(/[\/\\]/g, '_') + '-state.json';
  const stateFilePath = path.join(app.getPath('userData'), stateFileName);

  // Charge l'état précédent (ou valeurs par défaut)
  let windowState = { width: 1280, height: 720 };
  try {
    if (fs.existsSync(stateFilePath)) {
      windowState = JSON.parse(fs.readFileSync(stateFilePath, 'utf-8'));
      
      // Vérification multi-écrans
      if (windowState.x !== undefined && windowState.y !== undefined) {
        const displays = screen.getAllDisplays();
        
        // Vérifie si le coin supérieur gauche de la fenêtre est dans les limites d'un écran actif
        const isVisible = displays.some(display => {
          const bounds = display.bounds;
          return (
            windowState.x >= bounds.x &&
            windowState.y >= bounds.y &&
            windowState.x < bounds.x + bounds.width &&
            windowState.y < bounds.y + bounds.height
          );
        });

        // Si l'écran a été débranché, on supprime X et Y pour centrer la fenêtre sur l'écran principal
        if (!isVisible) {
          delete windowState.x;
          delete windowState.y;
        }
      }
    }
  } catch (e) {
    console.error("Impossible de lire l'état de la fenêtre", e);
  }

  // Crée la fenêtre
  const win = new BrowserWindow({
    x: windowState.x,
    y: windowState.y,
    width: windowState.width,
    height: windowState.height,
    frame: false,
    icon: process.windowsStore ? undefined : path.join(__dirname, 'assets/icons/phyweb.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,  
      nodeIntegration: false,  
    }
  });

  // Restaure l'état maximisé s'il l'était
  if (windowState.isMaximized) {
    win.maximize();
  }

  // Intercepte toutes les tentatives d'ouverture de nouvelles fenêtres
  win.webContents.setWindowOpenHandler((details) => {
    try {
      const parsed = new URL(details.url);
      if (ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
        shell.openExternal(details.url);
      } else if (isInternalHtmlFile(parsed)) {
        // Ouvre les pages HTML internes (ex. notices dans l'archive .asar) dans une fenêtre dédiée
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1000,
            height: 800,
            autoHideMenuBar: true,
            icon: process.windowsStore ? undefined : path.join(__dirname, 'assets/icons/phyweb.png'),
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            }
          }
        };
      }
    } catch (_) {
      // URL invalide : refusée silencieusement
    }
    return { action: 'deny' };
  });

  windows.add(win);
  win.loadFile(winPath);

  // Réinitialise le garde-fou lors d'une navigation vers une autre page
  win.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      guardedWindows.delete(win);
    }
  });

  win.webContents.on('before-input-event', (_, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      win.webContents.toggleDevTools();
    }
  });

  // Intercepte la fermeture native (Alt+F4, barre des tâches) et sauvegarde l'état
  win.on('close', (event) => {
    if (
      !forceClosingWindows.has(win) &&
      guardedWindows.has(win) &&
      !win.webContents.isDestroyed() &&
      !win.webContents.isCrashed()
    ) {
      event.preventDefault();
      win.webContents.send('window-close-requested');
      return;
    }

    try {
      // Dimensions réelles hors maximisation
      const bounds = win.getNormalBounds(); 
      const stateToSave = {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        isMaximized: win.isMaximized()
      };
      fs.writeFileSync(stateFilePath, JSON.stringify(stateToSave));
    } catch (e) {
      console.error("Erreur lors de la sauvegarde de l'état", e);
    }
  });

  win.on('closed', () => {
    windows.delete(win);
  });

  // Écoute du redimensionnement natif pour la mise à jour des icônes UI
  win.on('maximize', () => {
    win.webContents.send('window-maximized');
  });
  win.on('unmaximize', () => {
    win.webContents.send('window-unmaximized');
  });
  win.on('enter-full-screen', () => win.webContents.send('window-enter-full-screen'));
  win.on('leave-full-screen', () => win.webContents.send('window-leave-full-screen'));

  // Sortir du plein écran si on tente de déplacer la fenêtre
  win.on('will-move', () => {
    if (win.isFullScreen()) {
      win.setFullScreen(false);
    }
  });

  return win;
}

app.whenReady().then(() => {
  // Configuration des permissions (microphone pour PhyWeb Audio, notamment macOS / Linux)
  if (session && session.defaultSession) {
    session.defaultSession.setPermissionRequestHandler(async (_webContents, permission, callback, details) => {
      if (permission === 'media') {
        const mediaTypes = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
        const asksAudio = mediaTypes.length === 0 || mediaTypes.includes('audio');
        if (asksAudio && process.platform === 'darwin' && typeof systemPreferences?.askForMediaAccess === 'function') {
          try {
            const granted = await systemPreferences.askForMediaAccess('microphone');
            callback(Boolean(granted));
            return;
          } catch (_) {
            callback(false);
            return;
          }
        }
        callback(asksAudio);
        return;
      }
      callback(false);
    });

    // Configuration des téléchargements : forcer l'affichage de la boîte "Enregistrer sous..."
    session.defaultSession.on('will-download', (event, item, webContents) => {
      const filename = item.getFilename();
      const ext = path.extname(filename).replace('.', '').toLowerCase();

      const filters = [];
      if (ext === 'pw') {
        filters.push({ name: 'Fichiers PhyWeb (*.pw)', extensions: ['pw'] });
      } else if (ext === 'pws') {
        filters.push({ name: 'Schémas PhyWeb (*.pws)', extensions: ['pws'] });
      } else if (ext === 'csv') {
        filters.push({ name: 'Fichiers CSV (*.csv)', extensions: ['csv'] });
      } else if (ext === 'rw3') {
        filters.push({ name: 'Fichiers Regressi (*.rw3)', extensions: ['rw3'] });
      } else if (ext === 'wav') {
        filters.push({ name: 'Fichiers Audio WAV (*.wav)', extensions: ['wav'] });
      } else if (ext === 'png') {
        filters.push({ name: 'Images PNG (*.png)', extensions: ['png'] });
      } else if (ext === 'jpg' || ext === 'jpeg') {
        filters.push({ name: 'Images JPEG (*.jpg)', extensions: ['jpg', 'jpeg'] });
      } else if (ext === 'svg') {
        filters.push({ name: 'Images vectorielles SVG (*.svg)', extensions: ['svg'] });
      } else if (ext === 'pdf') {
        filters.push({ name: 'Documents PDF (*.pdf)', extensions: ['pdf'] });
      }
      filters.push({ name: 'Tous les fichiers (*.*)', extensions: ['*'] });

      item.setSaveDialogOptions({
        title: 'Enregistrer sous...',
        defaultPath: filename,
        filters: filters
      });
    });
  }
  const args = process.argv;
  let fileToLoad = null;

  // Vérification des arguments passés à l'application
  if (args.length >= 2) {
    const filePath = args[args.length - 1];
    const lowerPath = filePath.toLowerCase();

    // On vérifie que c'est bien un fichier .pw ou .pws
    if (lowerPath.endsWith('.pw') || lowerPath.endsWith('.pws')) {
      fileToLoad = filePath;
    }
  }

  // Fichier .pw ou .pws transmis lors de l'ouverture depuis l'explorateur
  if (fileToLoad) {
    const isSchema = fileToLoad.toLowerCase().endsWith('.pws');
    const targetWin = createWindow(isSchema ? "applets/schemas/index.html" : "grapher/index.html");

    targetWin.webContents.once('did-finish-load', () => {
      try {
        // Lire le contenu du fichier et supprimer un éventuel BOM UTF-8
        let fileContent = fs.readFileSync(fileToLoad, 'utf-8');
        if (fileContent.charCodeAt(0) === 0xFEFF) {
          fileContent = fileContent.slice(1);
        }
        // Envoyer les données à la fenêtre cible (fichier déjà enregistré sur disque)
        targetWin.webContents.send('import-data', {
          data: fileContent,
          markAsSaved: true,
          fileName: path.basename(fileToLoad)
        });
      } catch (error) {
        console.error("Erreur lors de la lecture du fichier PhyWeb :", error);
      }
    });
  } else {
    // Création de la fenêtre principale
    createWindow("index.html");
  }

  ipcMain.on('openGrapherWindow', (event, data) => {
    // Création de la fenêtre Grapher
    const grapherWin = createWindow("grapher/index.html")

    grapherWin.webContents.once('did-finish-load', () => {
      grapherWin.webContents.send('import-data', { data, markAsSaved: false });
    });
  });

  // Contrôles de fenêtre
  ipcMain.on('register-close-guard', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) guardedWindows.add(win);
  });

  ipcMain.on('close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      forceClosingWindows.add(win);
      win.close();
    }
  });

  ipcMain.on('minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      if (win.isFullScreen()) win.setFullScreen(false);
      win.minimize();
    }
  })

  ipcMain.on('restore', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      if (win.isFullScreen()) win.setFullScreen(false);
      win.restore();
    }
  })

  ipcMain.on('maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      if (win.isFullScreen()) win.setFullScreen(false);
      win.maximize();
    }
  })

  ipcMain.handle('isMaximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) return win.isMaximized();
    return false;
  });

  ipcMain.on('setFullscreen', (event, val) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.setFullScreen(val);
  });

  ipcMain.handle('restore-and-drag', async (event, screenX, screenY, clickRatioX) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return 0;

    // Récupère les dimensions normales (hors plein écran / maximisation) avant la transition
    const normalBounds = win.getNormalBounds();

    if (win.isFullScreen()) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          win.removeListener('leave-full-screen', done);
          resolve();
        };
        const timer = setTimeout(done, 400);
        win.once('leave-full-screen', done);
        win.setFullScreen(false);
      });
    }

    if (win.isDestroyed()) return 0;

    if (win.isMaximized()) {
      win.unmaximize();
    }

    const bounds = normalBounds && normalBounds.width > 0 && normalBounds.height > 0
      ? normalBounds
      : win.getNormalBounds();
    const ratio = Number.isFinite(clickRatioX) ? Math.min(1, Math.max(0, clickRatioX)) : 0.5;
    const offsetX = Math.round(bounds.width * ratio);
    const offsetY = 15;
    const newX = Math.round(screenX - offsetX);
    const newY = Math.round(screenY - offsetY);
    win.setBounds({ x: newX, y: newY, width: bounds.width, height: bounds.height });
    return offsetX;
  });

  ipcMain.on('move-window-to', (event, x, y) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      win.setPosition(Math.round(x), Math.round(y));
    }
  });

  ipcMain.handle('get-version', () => app.getVersion());

  ipcMain.handle('isFullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) return win.isFullScreen();
    return false;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow("index.html");
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})