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