import { Common, NavigationManager, openUpdateConfirmModal } from "./common/common.js";
import ExchangeManager from "./common/modules/ExchangeManager.js";

document.addEventListener('DOMContentLoaded', () => {
  // Initialisation commune
  let common = new Common();
  let navigationManager = new NavigationManager(() => { return false; });

  // Association de fichiers PWA (.pws / .pw) : route le fichier ouvert vers la bonne application
  if (!window.electronAPI && window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
    window.launchQueue.setConsumer(async (launchParams) => {
      if (!Array.isArray(launchParams?.files) || launchParams.files.length === 0) return;
      let overlay = document.getElementById('pw-launch-overlay');
      if (!overlay && document.body) {
        overlay = document.createElement('div');
        overlay.id = 'pw-launch-overlay';
        overlay.className = 'pw-launch-overlay';
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-live', 'polite');
        overlay.innerHTML = '<div class="modal-spinner" aria-hidden="true"></div><p>Ouverture du fichier…</p>';
        document.body.appendChild(overlay);
      }
      const routed = await ExchangeManager.routeLaunchedFile(launchParams);
      if (!routed && overlay) {
        overlay.remove();
      }
    });
  }

  // Bascule entre PhyWeb (thème vert) et PhyWeb : Activités (thème bleu)
  const appRoot = document.getElementById('app');
  const homeBrand = document.getElementById('home-brand');
  const homeBrandSuffix = document.getElementById('home-brand-suffix');
  const mainView = document.getElementById('home-main-view');
  const activitiesView = document.getElementById('home-activities-view');
  const openActivitiesBtn = document.getElementById('open-activities-button');
  const closeActivitiesBtn = document.getElementById('close-activities-button');
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const THEME_COLOR_MAIN = '#0fbda3';
  const THEME_COLOR_ACTIVITIES = '#3e8ed0';
  const ACTIVITIES_HASH = '#activites';
  const ACTIVITIES_SESSION_KEY = 'phyweb:open-activities';
  const isWebMode = !window.electronAPI && window.location.protocol !== 'file:';
  const homeBasePath = isWebMode
    ? window.location.pathname.replace(/\/activites\/?$/i, '/').replace(/\/index\.html$/i, '/')
    : window.location.pathname;
  const activitiesCleanPath = isWebMode
    ? `${homeBasePath.replace(/\/+$/, '')}/activites`
    : ACTIVITIES_HASH;

  const isActivitiesLocation = () => {
    if (window.location.hash.toLowerCase() === ACTIVITIES_HASH) return true;
    return isWebMode && /\/activites\/?$/i.test(window.location.pathname);
  };

  const setActivitiesMode = (active, { updateUrl = true, replaceUrl = false, instant = false, manageFocus = true } = {}) => {
    if (!appRoot || !mainView || !activitiesView) return;

    if (instant) {
      appRoot.classList.add('is-instant-switch');
    }

    appRoot.classList.toggle('is-activities-mode', active);

    if (active) {
      mainView.setAttribute('aria-hidden', 'true');
      mainView.inert = true;
      activitiesView.setAttribute('aria-hidden', 'false');
      activitiesView.inert = false;
      activitiesView.scrollTop = 0;
    } else {
      activitiesView.setAttribute('aria-hidden', 'true');
      activitiesView.inert = true;
      mainView.setAttribute('aria-hidden', 'false');
      mainView.inert = false;
    }

    if (openActivitiesBtn) {
      openActivitiesBtn.setAttribute('aria-expanded', active ? 'true' : 'false');
    }
    if (homeBrandSuffix) {
      homeBrandSuffix.setAttribute('aria-hidden', active ? 'false' : 'true');
    }
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', active ? THEME_COLOR_ACTIVITIES : THEME_COLOR_MAIN);
    }

    if (updateUrl && window.history) {
      const historyMethod = replaceUrl ? 'replaceState' : 'pushState';
      if (typeof window.history[historyMethod] === 'function') {
        if (isWebMode) {
          const targetUrl = (active ? activitiesCleanPath : homeBasePath) + window.location.search;
          const currentUrl = window.location.pathname + window.location.search + window.location.hash;
          if (currentUrl !== targetUrl) {
            window.history[historyMethod]({ activities: active }, '', targetUrl);
          }
        } else {
          const currentHash = window.location.hash.toLowerCase();
          if (active && currentHash !== ACTIVITIES_HASH) {
            window.history[historyMethod]({ activities: true }, '', ACTIVITIES_HASH);
          } else if (!active && currentHash === ACTIVITIES_HASH) {
            const cleanUrl = window.location.pathname + window.location.search;
            window.history[historyMethod]({ activities: false }, '', cleanUrl);
          }
        }
      }
    }

    if (instant) {
      requestAnimationFrame(() => appRoot.classList.remove('is-instant-switch'));
    }

    if (manageFocus) {
      if (active && closeActivitiesBtn) {
        closeActivitiesBtn.focus({ preventScroll: true });
      } else if (!active && openActivitiesBtn) {
        openActivitiesBtn.focus({ preventScroll: true });
      }
    }
  };

  if (openActivitiesBtn) {
    openActivitiesBtn.addEventListener('click', () => setActivitiesMode(true));
  }
  if (closeActivitiesBtn) {
    closeActivitiesBtn.addEventListener('click', () => setActivitiesMode(false));
  }
  if (homeBrand) {
    homeBrand.addEventListener('click', () => {
      if (appRoot && appRoot.classList.contains('is-activities-mode')) {
        setActivitiesMode(false);
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!appRoot || !appRoot.classList.contains('is-activities-mode')) return;
    // Ne ferme pas l'espace Activités si une modale (À propos / Télécharger) est ouverte
    if (document.querySelector('.modal.is-active')) return;
    setActivitiesMode(false);
  });

  const syncFromLocation = () => {
    setActivitiesMode(isActivitiesLocation(), { updateUrl: false, manageFocus: false });
  };

  window.addEventListener('hashchange', syncFromLocation);
  window.addEventListener('popstate', syncFromLocation);

  let openFromSession = false;
  try {
    openFromSession = sessionStorage.getItem(ACTIVITIES_SESSION_KEY) === '1';
    if (openFromSession) sessionStorage.removeItem(ACTIVITIES_SESSION_KEY);
  } catch (_) {}

  if (openFromSession || isActivitiesLocation()) {
    setActivitiesMode(true, { updateUrl: isWebMode, replaceUrl: true, instant: true, manageFocus: false });
  }

  // Gestion des onglets OS dans la modale de téléchargement
  const osTabs = document.querySelectorAll('.os-tab:not([disabled])');
  const osContents = document.querySelectorAll('.os-content');

  // Fonction pour basculer d'un onglet à l'autre
  const switchTab = (tab) => {
    osTabs.forEach(t => {
      t.classList.remove('is-link');
      t.setAttribute('aria-pressed', 'false');
    });
    osContents.forEach(content => content.classList.add('is-hidden'));

    tab.classList.add('is-link');
    tab.setAttribute('aria-pressed', 'true');
    const targetId = tab.getAttribute('data-target');

    if (targetId) {
      const targetElement = document.getElementById(targetId);
      if (targetElement) {
        targetElement.classList.remove('is-hidden');
      }
    }
  };

  // Ajout de l'événement de clic sur chaque onglet actif
  osTabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab));
  });

  // Détection de l'OS de l'utilisateur pour sélectionner l'onglet approprié
  const userAgent = window.navigator.userAgent.toLowerCase();
  const isAndroid = userAgent.includes('android');
  const isIOS = /iphone|ipad|ipod/.test(userAgent) ||
    (userAgent.includes('macintosh') && (window.navigator.maxTouchPoints || 0) > 1);
  const isChromeOS = userAgent.includes('cros');

  let tabToSelect = document.querySelector('.os-tab[data-target="windows-content"]');
  if (isAndroid || isIOS || isChromeOS) {
    tabToSelect = document.querySelector('.os-tab[data-target="pwa-content"]') || tabToSelect;
  } else if (userAgent.includes('linux')) {
    tabToSelect = document.querySelector('.os-tab[data-target="linux-content"]');
  } else if (userAgent.includes('mac os') || userAgent.includes('macintosh')) {
    tabToSelect = document.querySelector('.os-tab[data-target="macos-content"]');
  }
  if (tabToSelect) {
    switchTab(tabToSelect);
  }

  // Bouton de redirection depuis l'onglet macOS vers l'onglet Application Web (PWA)
  const macosToPwaBtn = document.getElementById('macos-to-pwa-button');
  const pwaTabBtn = document.getElementById('pwa-tab-button');
  if (macosToPwaBtn && pwaTabBtn) {
    macosToPwaBtn.addEventListener('click', () => switchTab(pwaTabBtn));
  }

  // Bouton Copier pour la commande d'installation Flatpak (onglet Linux)
  const copyFlatpakBtn = document.getElementById('copy-flatpak-command-button');
  const flatpakCmdEl = document.getElementById('linux-flatpak-command');
  if (copyFlatpakBtn && flatpakCmdEl) {
    let copyResetTimer = null;
    copyFlatpakBtn.addEventListener('click', async () => {
      const commandText = flatpakCmdEl.textContent.trim();
      let copied = false;

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(commandText);
          copied = true;
        } catch (_) {}
      }

      if (!copied) {
        try {
          const range = document.createRange();
          range.selectNodeContents(flatpakCmdEl);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          copied = document.execCommand('copy');
          selection.removeAllRanges();
        } catch (_) {}
      }

      if (!copied) return;

      const iconEl = copyFlatpakBtn.querySelector('i');
      const labelEl = copyFlatpakBtn.querySelector('.linux-copy-label');
      copyFlatpakBtn.classList.add('is-success');
      if (iconEl) iconEl.className = 'fa-solid fa-check';
      if (labelEl) labelEl.textContent = 'Copié';

      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        copyFlatpakBtn.classList.remove('is-success');
        if (iconEl) iconEl.className = 'fa-solid fa-copy';
        if (labelEl) labelEl.textContent = 'Copier';
      }, 1500);
    });
  }

  // Gestion de l'installation PWA (Chrome / Edge / Android / ChromeOS)
  let deferredInstallPrompt = null;
  let isStoreAppInstalled = false;
  const pwaInstallBtn = document.getElementById('pwa-install-button');
  const pwaInstallHint = document.getElementById('pwa-install-hint');
  const isStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;

  if (isStandalone && pwaInstallHint) {
    pwaInstallHint.textContent = 'PhyWeb est déjà installé en tant qu\'application web sur cet appareil.';
  } else if (isIOS && pwaInstallHint) {
    pwaInstallHint.innerHTML = 'Sur iPad / iPhone (Safari) : touchez le bouton <strong>Partager</strong> puis <strong>« Sur l\'écran d\'accueil »</strong>.';
  }

  // Détecte si l'application Microsoft Store est déjà installée sur ce PC Windows
  if (!window.electronAPI && typeof navigator.getInstalledRelatedApps === 'function') {
    navigator.getInstalledRelatedApps().then((relatedApps) => {
      const hasStoreApp = Array.isArray(relatedApps) && relatedApps.some(
        (app) => app.platform === 'windows' && String(app.id || '').startsWith('PhyWeb.PhyWeb_drg11535729nw')
      );
      if (hasStoreApp) {
        isStoreAppInstalled = true;
        deferredInstallPrompt = null;
        if (pwaTabBtn) pwaTabBtn.classList.add('is-hidden');
        if (pwaInstallBtn) pwaInstallBtn.classList.add('is-hidden');
        if (pwaInstallHint) {
          pwaInstallHint.textContent = 'PhyWeb est déjà installé via le Microsoft Store sur cet ordinateur.';
          pwaInstallHint.classList.remove('is-hidden');
        }
      }
    }).catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    if (isStoreAppInstalled) return;
    deferredInstallPrompt = event;
    if (pwaInstallBtn) pwaInstallBtn.classList.remove('is-hidden');
    if (pwaInstallHint) pwaInstallHint.classList.add('is-hidden');
  });

  if (pwaInstallBtn) {
    pwaInstallBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted' && pwaInstallHint) {
          pwaInstallBtn.classList.add('is-hidden');
          pwaInstallHint.textContent = 'PhyWeb a été installé avec succès !';
          pwaInstallHint.classList.remove('is-hidden');
        }
      } catch (_) {}
      deferredInstallPrompt = null;
    });
  }

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (pwaInstallBtn) pwaInstallBtn.classList.add('is-hidden');
    if (pwaInstallHint) {
      pwaInstallHint.textContent = 'PhyWeb est installé en tant qu\'application web.';
      pwaInstallHint.classList.remove('is-hidden');
    }
  });

  // Vérification discrète de mise à jour (Electron portable / Flatpak uniquement)
  if (window.electronAPI && typeof window.electronAPI.checkForUpdate === 'function') {
    window.electronAPI.checkForUpdate().then((updateInfo) => {
      if (!updateInfo || !updateInfo.hasUpdate) return;
      const updateNavItem = document.getElementById('update-nav-item');
      const updateButton = document.getElementById('update-button');
      const updateLabel = document.getElementById('update-button-label');
      if (!updateNavItem || !updateButton) return;

      if (updateLabel && updateInfo.latestVersion) {
        updateLabel.textContent = `Mise à jour v${updateInfo.latestVersion}`;
      }
      updateNavItem.classList.remove('is-hidden');
      updateButton.addEventListener('click', () => {
        openUpdateConfirmModal(updateInfo);
      });
    }).catch(() => {});
  }
});