import { Common, NavigationManager, openUpdateConfirmModal } from "./common/common.js";

document.addEventListener('DOMContentLoaded', () => {
  // Initialisation commune
  let common = new Common();
  let navigationManager = new NavigationManager(() => { return false; });

  // Gestion des onglets OS dans la modale de téléchargement
  const osTabs = document.querySelectorAll('.os-tab:not([disabled])');
  const osContents = document.querySelectorAll('.os-content');

  // Fonction pour basculer d'un onglet à l'autre
  const switchTab = (tab) => {
    osTabs.forEach(t => t.classList.remove('is-link'));
    osContents.forEach(content => content.classList.add('is-hidden'));

    tab.classList.add('is-link');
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

  let tabToSelect = document.querySelector('.os-tab[data-target="windows-content"]');
  if (!isAndroid && userAgent.includes('linux')) {
    tabToSelect = document.querySelector('.os-tab[data-target="linux-content"]');
  } else if (!isIOS && (userAgent.includes('mac os') || userAgent.includes('macintosh'))) {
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