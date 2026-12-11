const { app, BrowserWindow, dialog, shell, screen, systemPreferences, net } = require('electron/main')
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

// Fichier .pw / .pws reçu via l'événement macOS open-file avant que app ne soit prêt
let pendingOpenFile = null;

const extractPhyWebFileFromArgs = (argv) => {
  if (!Array.isArray(argv) || argv.length < 2) return null;
  for (let i = argv.length - 1; i >= 1; i--) {
    const arg = argv[i];
    if (typeof arg !== 'string' || arg.startsWith('-')) continue;
    const lowerPath = arg.toLowerCase();
    if (!lowerPath.endsWith('.pw') && !lowerPath.endsWith('.pws')) continue;
    try {
      if (fs.existsSync(arg) && fs.statSync(arg).isFile()) {
        return arg;
      }
    } catch (_) {
      // Ignore les chemins inaccessibles
    }
  }
  return null;
};

const openPhyWebFile = (filePath) => {
  let fileContent;
  try {
    fileContent = fs.readFileSync(filePath, 'utf-8');
    if (fileContent.charCodeAt(0) === 0xFEFF) {
      fileContent = fileContent.slice(1);
    }
  } catch (error) {
    console.error("Erreur lors de la lecture du fichier PhyWeb :", error);
    dialog.showErrorBox(
      "Impossible d'ouvrir le fichier",
      `La lecture de « ${path.basename(filePath)} » a échoué.\n\n${error?.message || error}`
    );
    return null;
  }

  const isSchema = filePath.toLowerCase().endsWith('.pws');
  let targetPath = "grapher/index.html";
  if (isSchema) {
    targetPath = "applets/schemas/index.html";
    try {
      const parsed = JSON.parse(fileContent);
      if (parsed && parsed.app === 'PhyWeb-Electricite') {
        targetPath = "applets/electricite/index.html";
      }
    } catch (_) {
      // Laisse l'applet cible afficher le message d'erreur de format
    }
  }
  const targetWin = createWindow(targetPath);

  targetWin.webContents.once('did-finish-load', () => {
    targetWin.webContents.send('import-data', {
      data: fileContent,
      markAsSaved: true,
      fileName: path.basename(filePath)
    });
  });

  return targetWin;
};

const createWindow = (winPath) => {
  // Définit le chemin du fichier de sauvegarde dans les données de l'utilisateur (AppData)
  const stateFileName = winPath.replace(/[\/\\]/g, '_') + '-state.json';
  const stateFilePath = path.join(app.getPath('userData'), stateFileName);

  // Charge l'état précédent (ou valeurs par défaut)
  const DEFAULT_WIDTH = 1280;
  const DEFAULT_HEIGHT = 720;
  const MIN_SIZE = 400;
  let windowState = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  try {
    if (fs.existsSync(stateFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(stateFilePath, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        windowState = {
          ...parsed,
          width: Number.isFinite(parsed.width) && parsed.width >= MIN_SIZE ? Math.round(parsed.width) : DEFAULT_WIDTH,
          height: Number.isFinite(parsed.height) && parsed.height >= MIN_SIZE ? Math.round(parsed.height) : DEFAULT_HEIGHT,
          isMaximized: Boolean(parsed.isMaximized)
        };
      }

      // Vérification multi-écrans sur workArea (exclut barre des tâches / dock)
      const displays = screen.getAllDisplays();
      let targetWorkArea = screen.getPrimaryDisplay().workArea;

      if (Number.isFinite(windowState.x) && Number.isFinite(windowState.y)) {
        const matchedDisplay = displays.find(display => {
          const area = display.workArea;
          return (
            windowState.x >= area.x &&
            windowState.y >= area.y &&
            windowState.x < area.x + area.width &&
            windowState.y < area.y + area.height
          );
        });

        if (matchedDisplay) {
          targetWorkArea = matchedDisplay.workArea;
        } else {
          // Si l'écran a été débranché ou si la fenêtre est hors zone visible, on recentre sur l'écran principal
          delete windowState.x;
          delete windowState.y;
        }
      } else {
        delete windowState.x;
        delete windowState.y;
      }

      // Borne les dimensions à la zone de travail de l'écran cible
      windowState.width = Math.min(windowState.width, targetWorkArea.width);
      windowState.height = Math.min(windowState.height, targetWorkArea.height);
    }
  } catch (e) {
    console.error("Impossible de lire l'état de la fenêtre", e);
    windowState = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  }

  // Crée la fenêtre (masquée jusqu'au premier rendu pour éviter le flash blanc)
  const win = new BrowserWindow({
    x: windowState.x,
    y: windowState.y,
    width: windowState.width,
    height: windowState.height,
    show: false,
    backgroundColor: '#f5f5f5',
    frame: false,
    icon: process.windowsStore ? undefined : path.join(__dirname, 'assets/icons/phyweb.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    }
  });

  win.once('ready-to-show', () => {
    if (windowState.isMaximized) {
      win.maximize();
    }
    win.show();
  });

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

// Prise en charge de l'ouverture de fichiers .pw / .pws sur macOS
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (app.isReady()) {
    openPhyWebFile(filePath);
  } else {
    pendingOpenFile = filePath;
  }
});

// Verrou d'instance unique : réutilise l'instance existante au lieu de lancer un second Chromium
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const fileToOpen = extractPhyWebFileFromArgs(commandLine);
    if (fileToOpen) {
      openPhyWebFile(fileToOpen);
      return;
    }

    const existingWin = BrowserWindow.getAllWindows()[0];
    if (existingWin) {
      if (existingWin.isMinimized()) existingWin.restore();
      existingWin.focus();
    } else {
      createWindow("index.html");
    }
  });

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
  const fileToLoad = pendingOpenFile || extractPhyWebFileFromArgs(process.argv);
  pendingOpenFile = null;

  // Fichier .pw ou .pws transmis lors de l'ouverture depuis l'explorateur
  if (fileToLoad) {
    const openedWin = openPhyWebFile(fileToLoad);
    if (!openedWin) {
      createWindow("index.html");
    }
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
      if (win.isMaximized()) {
        win.unmaximize();
      } else {
        win.restore();
      }
    }
  });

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

  let cachedUpdateResult = null;
  let pendingUpdateCheck = null;

  const isNewerSemver = (latest, current) => {
    const parse = (v) => String(v || '').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
    const a = parse(latest);
    const b = parse(current);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff !== 0) return diff > 0;
    }
    return false;
  };

  ipcMain.handle('check-for-update', async () => {
    // Les mises à jour du Microsoft Store sont gérées automatiquement par Windows
    if (process.windowsStore) {
      return { hasUpdate: false };
    }
    if (cachedUpdateResult) return cachedUpdateResult;
    if (pendingUpdateCheck) return pendingUpdateCheck;

    const currentVersion = app.getVersion();
    const releaseFallbackUrl = 'https://github.com/PhyWeb/phyweb.github.io/releases/latest';

    pendingUpdateCheck = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      try {
        const response = await net.fetch('https://api.github.com/repos/PhyWeb/phyweb.github.io/releases/latest', {
          headers: {
            'Accept': 'application/vnd.github+json',
            'User-Agent': `PhyWeb/${currentVersion}`
          },
          signal: controller.signal
        });
        if (!response.ok) return { hasUpdate: false };
        const data = await response.json();
        const latestVersion = String(data?.tag_name || '').replace(/^v/i, '').trim();
        if (!latestVersion || !isNewerSemver(latestVersion, currentVersion)) {
          cachedUpdateResult = { hasUpdate: false, currentVersion, latestVersion };
          return cachedUpdateResult;
        }

        const releaseUrl = (typeof data?.html_url === 'string' && data.html_url.startsWith('https://github.com/'))
          ? data.html_url
          : releaseFallbackUrl;

        let downloadUrl = releaseUrl;
        if (process.platform === 'win32') {
          downloadUrl = 'https://github.com/PhyWeb/phyweb.github.io/releases/latest/download/phyweb.exe';
        } else if (process.platform === 'linux') {
          downloadUrl = 'https://github.com/PhyWeb/phyweb.github.io/releases/latest/download/io.github.phyweb_stable_x86_64.flatpak';
        }

        cachedUpdateResult = {
          hasUpdate: true,
          currentVersion,
          latestVersion,
          downloadUrl,
          releaseUrl
        };
        return cachedUpdateResult;
      } catch (_) {
        // Silencieux si hors-ligne, proxy bloquant ou timeout
        return { hasUpdate: false };
      } finally {
        clearTimeout(timeout);
        pendingUpdateCheck = null;
      }
    })();

    return pendingUpdateCheck;
  });

  ipcMain.handle('isFullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) return win.isFullScreen();
    return false;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow("index.html");
    }
  });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})