import Papa from './papaparse/papaparse.esm.js';
import { buildRW3Text, encodeRW3Bytes, decodeRW3Buffer } from './modules/rw3.js';

const $ = (sel) => (typeof document !== 'undefined' ? document.querySelector(sel) : null);

/*----------------------------------------------------------------------------------------------
---------------------------------------------Common---------------------------------------------
----------------------------------------------------------------------------------------------*/
class Common {
  colors = {
    primary: "hsl(171, 100.00%, 41.00%)",
    primaryRGB: "rgb(0, 209, 178)",
    link: "hsl(217, 71%, 53%)",
    linkRGB: "rgb(50,115,220)"
  }
  constructor(_app = "") {
    this.app = _app;

    this.navbarSetup();
    if($("#expand-button") || $("#compress-button")){
      this.FullscreenManager = new FullscreenManager($("#expand-button"),$("#compress-button"));
    }

    cleanCurrentWebUrl();
    normalizeInternalLinks();
    initWebAnalytics();
    registerServiceWorker();
    includeLogos();
    electronSetup();

    enforceIntegerInputs();

    this.modalManager = new ModalManager();
  }

  navbarSetup(){
    const navbarDropdown = $("#navbar-dropdown");
    const menuDropdown = $("#menu-dropdown-container");
    const menuToggle = $("#menu-dropdown-toggle");

    if (navbarDropdown) {
      navbarDropdown.addEventListener("click", (event) => {
        event.stopPropagation();
        menuDropdown?.classList?.remove("is-active");
        navbarDropdown.classList.toggle("is-active");
      });
    }

    if (menuToggle && menuDropdown) {
      menuToggle.addEventListener("click", (event) => {
        event.stopPropagation();
        navbarDropdown?.classList?.remove("is-active");
        menuDropdown.classList.toggle("is-active");
      });
    }

    if (navbarDropdown || (menuToggle && menuDropdown)) {
      // Fermeture des menus déroulants lors d'un clic extérieur
      document.addEventListener("click", () => {
        navbarDropdown?.classList?.remove("is-active");
        menuDropdown?.classList?.remove("is-active");
      });
    }

    if ($("#about-button")) {
      $("#about-button").addEventListener("click", () => {
        aboutModal(this.app);
      });
    }
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isTypingElement(el = (typeof document !== 'undefined' ? document.activeElement : null)) {
  if (!el) return false;
  const tag = el.tagName ? String(el.tagName).toLowerCase() : '';
  return tag === 'input' ||
         tag === 'textarea' ||
         tag === 'select' ||
         Boolean(el.isContentEditable) ||
         Boolean(el.closest?.('.handsontable, .CodeMirror'));
}

export function isWebEnvironment() {
  return typeof window !== 'undefined' &&
    !window.electronAPI &&
    Boolean(window.location) &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:');
}

export function normalizeWebUrl(url) {
  if (typeof url !== 'string' || !isWebEnvironment()) {
    return url;
  }

  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('?')) {
    return url;
  }

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) || trimmed.startsWith('//')) {
    try {
      const parsed = new URL(trimmed, window.location.href);
      if (parsed.origin !== window.location.origin) {
        return url;
      }
      if (/\/index\.html$/i.test(parsed.pathname)) {
        parsed.pathname = parsed.pathname.replace(/\/index\.html$/i, '/');
        return parsed.toString();
      }
    } catch (_) {
      return url;
    }
    return url;
  }

  const match = trimmed.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  if (!match) return url;

  const [, pathPart, searchPart = '', hashPart = ''] = match;
  if (/^index\.html$/i.test(pathPart)) {
    return `./${searchPart}${hashPart}`;
  }
  if (/\/index\.html$/i.test(pathPart)) {
    return `${pathPart.replace(/\/index\.html$/i, '/')}${searchPart}${hashPart}`;
  }
  return url;
}

export function cleanCurrentWebUrl() {
  if (!isWebEnvironment()) return;
  if (typeof window.history?.replaceState !== 'function') return;

  const pathname = window.location.pathname || '';
  if (!/\/index\.html$/i.test(pathname)) return;

  const cleanPath = pathname.replace(/\/index\.html$/i, '/');
  const nextUrl = `${cleanPath}${window.location.search || ''}${window.location.hash || ''}`;
  try {
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch (_) {
    // Ignore si replaceState est restreint par l'environnement
  }
}

export function normalizeInternalLinks(root = document) {
  if (!isWebEnvironment() || !root || typeof root.querySelectorAll !== 'function') return;

  (root.querySelectorAll('a[href]') || []).forEach((link) => {
    const href = link.getAttribute?.('href');
    if (!href) return;
    const normalized = normalizeWebUrl(href);
    if (normalized !== href) {
      link.setAttribute('href', normalized);
    }
  });
}

const CLOUDFLARE_BEACON_TOKEN = '76492ba8e4944cb2910e24449e9b0a0a';
const ANALYTICS_ALLOWED_HOSTS = new Set(['phyweb.fr', 'www.phyweb.fr']);

export function initWebAnalytics(doc = document) {
  if (!isWebEnvironment() || !doc || typeof doc.createElement !== 'function') return false;

  const hostname = (window.location.hostname || '').toLowerCase();
  if (!ANALYTICS_ALLOWED_HOSTS.has(hostname)) return false;

  if (typeof doc.querySelector === 'function' && doc.querySelector('script[data-cf-beacon]')) {
    return false;
  }

  const container = doc.head || doc.body;
  if (!container || typeof container.appendChild !== 'function') return false;

  const script = doc.createElement('script');
  script.type = 'module';
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token: CLOUDFLARE_BEACON_TOKEN }));
  container.appendChild(script);
  return true;
}

export function registerServiceWorker(win = (typeof window !== 'undefined' ? window : null)) {
  if (!win || win.electronAPI) return false;
  const proto = win.location?.protocol || '';
  if (proto !== 'https:') return false;
  const sw = win.navigator?.serviceWorker;
  if (!sw || typeof sw.register !== 'function') return false;

  sw.register('/sw.js').catch(() => {});
  return true;
}

export function isNumber(str) {
  const s = typeof str === "string" ? str.trim().replace(",", ".") : str;
  return !isNaN(s) && !isNaN(parseFloat(s));
}

export async function electronSetup(){
  if (window.electronAPI){
    const setMaximizedUI = (isMax) => {
      const maxParent = $("#window-maximize-button")?.parentNode;
      const restoreParent = $("#window-restore-button")?.parentNode;
      if (isMax) {
        maxParent?.classList?.add("is-hidden");
        restoreParent?.classList?.remove("is-hidden");
      } else {
        maxParent?.classList?.remove("is-hidden");
        restoreParent?.classList?.add("is-hidden");
      }
    };

    // Met à jour l'état du bouton "maximiser/restaurer" initialement
    const isMaximized = await window.electronAPI.isMaximized();
    if (isMaximized) {
      setMaximizedUI(true);
    }

    // ACTIONS DES BOUTONS
    $("#window-minimize-button")?.addEventListener('click', () => window.electronAPI.minimize());
    $("#window-maximize-button")?.addEventListener('click', () => window.electronAPI.maximize());
    $("#window-restore-button")?.addEventListener('click', () => window.electronAPI.restore());
    // Note : Le bouton de fermeture est déjà géré par NavigationManager

    // MISE À JOUR VISUELLE AUTOMATIQUE
    if (window.electronAPI.onMaximized && window.electronAPI.onUnmaximized) {
      window.electronAPI.onMaximized(() => {
        setMaximizedUI(true);
      });

      window.electronAPI.onUnmaximized(async () => {
        const isFullscreen = await window.electronAPI.isFullscreen();
        if (!isFullscreen) {
          setMaximizedUI(false);
        }
      });
    }

    if (window.electronAPI.onEnterFullscreen && window.electronAPI.onLeaveFullscreen) {
      let isDraggingFullscreen = false;
      let isManualDragging = false;
      let dragSessionId = 0;
      let startX = 0, startY = 0;
      let dragOffsetX = null;
      let dragOffsetY = 15; // Décalage vertical approximatif de la barre de titre

      const cleanupWindowDragListeners = () => {
        window.removeEventListener("mousemove", handleFullscreenDragMove);
        window.removeEventListener("mouseup", handleFullscreenDragEnd);
      };

      const handleFullscreenDragStart = (e) => {
        // Ignore les clics sur les boutons et liens
        if (e.target.closest('a, button, .navbar-item.window-control, .navbar-brand')) return;
        startX = e.screenX;
        startY = e.screenY;
        isDraggingFullscreen = true;
        cleanupWindowDragListeners();
        window.addEventListener("mousemove", handleFullscreenDragMove);
        window.addEventListener("mouseup", handleFullscreenDragEnd);
      };

      const handleFullscreenDragMove = async (e) => {
        if (isDraggingFullscreen) {
          if (Math.abs(e.screenX - startX) > 5 || Math.abs(e.screenY - startY) > 5) {
            isDraggingFullscreen = false;
            isManualDragging = true;
            const currentSession = ++dragSessionId;
            const clickRatioX = window.innerWidth > 0 ? e.clientX / window.innerWidth : 0.5;
            const resolvedOffsetX = await window.electronAPI.restoreAndDrag(e.screenX, e.screenY, clickRatioX);
            // Ignore le résultat si mouseup ou un changement d'état a annulé le drag pendant l'await
            if (!isManualDragging || currentSession !== dragSessionId) {
              return;
            }
            dragOffsetX = resolvedOffsetX;
          }
        }
        if (isManualDragging && dragOffsetX !== null) {
          window.electronAPI.moveWindowTo(e.screenX - dragOffsetX, e.screenY - dragOffsetY);
        }
      };

      const handleFullscreenDragEnd = async () => {
        cleanupWindowDragListeners();
        isDraggingFullscreen = false;
        dragSessionId++;
        if (isManualDragging) {
          isManualDragging = false;
          dragOffsetX = null;
          
          const isFull = await window.electronAPI.isFullscreen();
          if (!isFull) {
            const navbar = document.querySelector(".navbar");
            if (navbar) {
              navbar.style.webkitAppRegion = "drag";
            }
          }
        }
      };

      const handleFullscreenDoubleClick = (e) => {
        if (e.target.closest('a, button, .navbar-item.window-control, .navbar-brand')) return;
        window.electronAPI.setFullscreen(false);
      };

      window.electronAPI.onEnterFullscreen(() => {
        cleanupWindowDragListeners();
        dragSessionId++;
        isDraggingFullscreen = false;
        isManualDragging = false;
        dragOffsetX = null;
        setMaximizedUI(true);
        const navbar = document.querySelector(".navbar");
        if (navbar) {
          navbar.style.webkitAppRegion = "no-drag";
          navbar.removeEventListener("mousedown", handleFullscreenDragStart);
          navbar.removeEventListener("dblclick", handleFullscreenDoubleClick);
          navbar.addEventListener("mousedown", handleFullscreenDragStart);
          navbar.addEventListener("dblclick", handleFullscreenDoubleClick);


        }
      });

      window.electronAPI.onLeaveFullscreen(async () => {
        if (!isManualDragging) {
          cleanupWindowDragListeners();
          isDraggingFullscreen = false;
        }
        const isMax = await window.electronAPI.isMaximized();
        setMaximizedUI(Boolean(isMax));
        const navbar = document.querySelector(".navbar");
        if (navbar) {
          navbar.removeEventListener("mousedown", handleFullscreenDragStart);
          navbar.removeEventListener("dblclick", handleFullscreenDoubleClick);
          if (!isManualDragging) {
            navbar.style.webkitAppRegion = "drag";


          }
        }
      });
    }
  }
}

/*----------------------------------------------------------------------------------------------
--------------------------------------ENFORCE INTEGER INPUTS------------------------------------
----------------------------------------------------------------------------------------------*/
function enforceIntegerInputs(){
  // Restriction de la saisie aux entiers
  (document.querySelectorAll("input.integer") || []).forEach((input) => {
    input.addEventListener("keydown", (e) => {
      // Autorise uniquement les chiffres et les touches de contrôle
      const key = e.key ? e.key.toLowerCase() : "";
      if (key === "e" || key === "." || key === "-" || key === "+" || key === ",") {
        e.preventDefault();
      }
    });
    input.addEventListener("input", (e) => {
      // Suppression des caractères non numériques
      if (!/^\d*$/.test(e.target.value)) {
        e.target.value = e.target.value.replace(/\D/g, '');
      }
    });
  });
}

/*----------------------------------------------------------------------------------------------
----------------------------------------GLOBAL SHORTCUTS----------------------------------------
----------------------------------------------------------------------------------------------*/
/**
 * Initialise les raccourcis clavier globaux (Ctrl+S, Ctrl+N, etc.)
 * @param {Object} actions - Objet contenant les fonctions à exécuter pour chaque raccourci.
 * @param {Function} [actions.onSave] - Fonction appelée lors de Ctrl+S / Cmd+S
 * @param {Function} [actions.onNew] - Fonction appelée lors de Ctrl+N / Cmd+N
 * @param {Function} [actions.onOpen] - Fonction appelée lors de Ctrl+O / Cmd+O
 * @param {Function} [actions.onPrint] - Fonction appelée lors de Ctrl+P / Cmd+P
 * @param {Function} [actions.onSettings] - Fonction appelée lors de Ctrl+, / Cmd+,
 * @param {Function} [actions.onHelp] - Fonction appelée lors de F1 ou ? (hors saisie)
 * @param {Function} [actions.onEscape] - Fonction appelée lors de la touche Échap
 * @param {Function} [actions.onTab1] - Fonction appelée lors de Alt+1
 * @param {Function} [actions.onTab2] - Fonction appelée lors de Alt+2
 * @param {Function} [actions.onTab3] - Fonction appelée lors de Alt+3
 * @param {Function} [actions.onTab] - Fonction générique appelée lors de Alt+1..9 avec le numéro d'onglet (1-based)
 */
function setupGlobalShortcuts(actions = {}) {
  const keydownListener = (event) => {
    const isAltGr = Boolean(event.getModifierState && event.getModifierState('AltGraph'));
    const isCtrlOrCmd = (event.ctrlKey || event.metaKey) && !isAltGr;
    const isAlt = event.altKey && !isAltGr;
    const key = event.key ? event.key.toLowerCase() : '';
    const code = event.code || '';

    // Si une modale est actuellement ouverte, on bloque tous les raccourcis globaux de l'arrière-plan
    const hasActiveModal = Array.from(document.querySelectorAll('.modal') || [])
      .some(m => m.classList && m.classList.contains('is-active'));
    if (hasActiveModal) {
      return;
    }

    // Touche Échap (Escape)
    if (key === 'escape') {
      if (typeof actions.onEscape === 'function') actions.onEscape();
      return; // On s'arrête là
    }

    // Aide / Raccourcis clavier (F1 ou ? hors saisie)
    if (typeof actions.onHelp === 'function') {
      if (event.key === 'F1' && !isCtrlOrCmd && !isAlt && !event.shiftKey) {
        event.preventDefault();
        actions.onHelp();
        return;
      }
      if (event.key === '?' && !isCtrlOrCmd && !isAlt) {
        if (!isTypingElement(document.activeElement)) {
          event.preventDefault();
          actions.onHelp();
          return;
        }
      }
    }

    // Raccourcis avec Ctrl / Cmd (sans Alt)
    if (isCtrlOrCmd && !isAlt) {
      switch (key) {
        case 's':
          if (typeof actions.onSave === 'function') {
            event.preventDefault();
            actions.onSave();
          }
          break;
        case 'o':
          if (typeof actions.onOpen === 'function') {
            event.preventDefault();
            actions.onOpen();
          }
          break;
        case 'n':
          if (typeof actions.onNew === 'function') {
            event.preventDefault();
            actions.onNew();
          }
          break;
        case 'p':
          if (typeof actions.onPrint === 'function') {
            event.preventDefault();
            actions.onPrint();
          }
          break;
        case ',':
          if (typeof actions.onSettings === 'function') {
            event.preventDefault();
            actions.onSettings();
          }
          break;
      }
    }

    // Raccourcis avec Alt (sans Ctrl) — utilise aussi event.code pour supporter les claviers AZERTY sans pavé numérique
    if (isAlt && !isCtrlOrCmd) {
      let tabNumber = null;
      const digitMatch = /^(?:Digit|Numpad)([1-9])$/.exec(code);
      if (digitMatch) {
        tabNumber = parseInt(digitMatch[1], 10);
      } else if (/^[1-9]$/.test(key)) {
        tabNumber = parseInt(key, 10);
      }

      if (tabNumber !== null) {
        const specificHandler = actions[`onTab${tabNumber}`];
        if (typeof specificHandler === 'function') {
          event.preventDefault();
          specificHandler();
        } else if (typeof actions.onTab === 'function') {
          if (actions.onTab(tabNumber) !== false) {
            event.preventDefault();
          }
        }
      }
    }

    // Raccourcis avec Ctrl + Alt
    if (isCtrlOrCmd && isAlt) {
      switch (key) {
        case 'n':
          if (typeof actions.onNew === 'function') {
            event.preventDefault();
            actions.onNew();
          }
          break;
        case 'd':
          if (typeof actions.onDebug === 'function') {
            event.preventDefault();
            actions.onDebug();
          }
          break;
      }
    }
  };

  document.addEventListener('keydown', keydownListener);
  return () => {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('keydown', keydownListener);
    }
  };
}

/*----------------------------------------------------------------------------------------------
-----------------------------------------MODALS / ALERTS----------------------------------------
----------------------------------------------------------------------------------------------*/
function isNodeInside(parent, child) {
  if (!parent || !child) return false;
  if (parent === child) return true;
  if (typeof parent.contains === 'function') {
    return parent.contains(child);
  }
  let current = child.parentNode;
  while (current) {
    if (current === parent) return true;
    current = current.parentNode;
  }
  return false;
}

class ModalManager {
	constructor() {

    // Pile des modales actuellement ouvertes (pour gérer proprement les modales superposées)
    this.modalStack = [];

    // Permet de stocker une fonction de rappel à exécuter lors de l'ouverture d'une modale
    this.onModalOpen = null;

    // Ouverture de la modale associée au clic
    (document.querySelectorAll('.js-modal-trigger') || []).forEach(($trigger) => {
      const modal = $trigger.dataset.target;
      const $target = document.getElementById(modal);
      
      $trigger.addEventListener('click', () => {
        this.openModal($target);
      });
    });
      
    // Fermeture de la modale parente au clic sur les éléments dédiés
    (document.querySelectorAll(".modal-background, .modal-close, .delete, .modal-close-button") || []).forEach(($close) => {
      const $target = $close.closest('.modal');
      $close.addEventListener('click', () => {
        this.closeModal($target);
      });
    });

    // Raccourcis clavier dans les modales : Entrée pour valider, Échap pour annuler
    this.handleKeydown = (event) => {
      if (!event) return;

      if (event.key === "Escape") {
        const activeModal = this.getActiveModal();
        if (activeModal) {
          event.preventDefault();
          if (typeof event.stopImmediatePropagation === 'function') {
            event.stopImmediatePropagation();
          }
          this.cancelActiveModal();
        }
      } else if (event.key === "Enter") {
        const activeModal = this.getActiveModal();
        if (activeModal) {
          // Ignorer la saisie IME en cours de composition
          if (event.isComposing || event.keyCode === 229) {
            return;
          }
          // Ignorer les combinaisons de touches avec modificateurs
          if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
            return;
          }
          const target = event.target || (typeof document !== 'undefined' ? document.activeElement : null);
          const isTargetInActiveModal = isNodeInside(activeModal, target);

          // Si le focus est à l'intérieur de la modale active dans un textarea, laisser le comportement par défaut (retour à la ligne)
          const tagName = target?.tagName ? String(target.tagName).toUpperCase() : '';
          if (isTargetInActiveModal && tagName === 'TEXTAREA') {
            return;
          }

          // Si le focus est directement sur un bouton à l'intérieur de la modale active,
          // laisser le clic natif s'exécuter
          if (isTargetInActiveModal && (tagName === 'BUTTON' || (typeof target?.closest === 'function' && target.closest('button')))) {
            return;
          }

          // Si le focus était resté sur un élément extérieur à la modale active (ex: bouton de la page
          // ou d'une modale sous-jacente), ou sur un champ texte interne, on empêche l'activation native
          event.preventDefault();
          if (typeof event.stopImmediatePropagation === 'function') {
            event.stopImmediatePropagation();
          }

          if (typeof document !== 'undefined' && document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
          }

          this.confirmActiveModal();
        }
      }
    };

    document.addEventListener('keydown', this.handleKeydown);
	}

  _addToStack($el) {
    if (!$el) return;
    if (!this.modalStack) this.modalStack = [];
    const idx = this.modalStack.indexOf($el);
    if (idx !== -1) {
      this.modalStack.splice(idx, 1);
    }
    this.modalStack.push($el);
  }

  _removeFromStack($el) {
    if (!this.modalStack || !$el) return;
    const idx = this.modalStack.indexOf($el);
    if (idx !== -1) {
      this.modalStack.splice(idx, 1);
    }
  }

  getActiveModal() {
    this.modalStack = (this.modalStack || []).filter(m => {
      if (!m || !m.classList || !m.classList.contains('is-active')) return false;
      if (typeof m.isConnected !== 'undefined' && !m.isConnected) return false;
      return true;
    });

    const domActiveModals = Array.from(document.querySelectorAll('.modal') || []).filter(m => m.classList && m.classList.contains('is-active'));
    for (const m of domActiveModals) {
      if (!this.modalStack.includes(m)) {
        this.modalStack.push(m);
      }
    }

    if (this.modalStack.length === 0) return null;
    return this.modalStack[this.modalStack.length - 1];
  }

  getConfirmButton($modal) {
    if (!$modal) return null;

    if (typeof $modal.querySelector === 'function') {
      // 1. Bouton explicitement marqué pour la validation
      let btn = $modal.querySelector('[data-modal-confirm="true"], [data-modal-confirm], .modal-confirm-button, .modal-validate-button');
      if (btn) return btn;

      // 2. Boutons d'action dans le pied de page (en excluant les boutons d'annulation)
      if (typeof $modal.querySelectorAll === 'function') {
        const footButtons = Array.from($modal.querySelectorAll('.modal-card-foot button, footer.modal-card-foot button'));
        btn = footButtons.find(b => {
          if (b.classList && (b.classList.contains('modal-close-button') || b.classList.contains('delete') || b.classList.contains('modal-cancel-button'))) {
            return false;
          }
          if (typeof b.hasAttribute === 'function' && b.hasAttribute('data-modal-cancel')) {
            return false;
          }
          const text = (b.textContent || '').trim().toLowerCase();
          if (text === 'annuler' || text === 'fermer' || text === 'cancel' || text === 'close') {
            return false;
          }
          return b.classList && (b.classList.contains('is-primary') || b.classList.contains('is-success') || b.classList.contains('is-danger') || b.classList.contains('is-link'));
        });
        if (btn) return btn;
      }

      // 3. Heuristiques sur les identifiants connus de boutons de validation
      btn = $modal.querySelector('#confirm-save-button, #download-file-button, #confirm-send-to-grapher-button, #open-resized-file, #open-video, #validate-settings-button, #open-resized-video, #add-curve-confirm-button, #delete-curve-confirm-button, #choose-curves-confirm-button, #edit-header-save-button, #settings-save-button, #add-model-confirm-button, #model-edit-save-button, #compute-model-confirm-button, #init-session-confirm-btn, #export-confirm-button, [id*="confirm"], [id*="validate"], [id*="save"]');
      if (btn) return btn;
    }

    return null;
  }

  getCancelButton($modal) {
    if (!$modal) return null;

    if (typeof $modal.querySelector === 'function') {
      // 1. Bouton explicitement marqué pour l'annulation
      let btn = $modal.querySelector('[data-modal-cancel="true"], [data-modal-cancel], .modal-cancel-button');
      if (btn) return btn;

      // 2. Bouton d'annulation / fermeture dans le pied de page
      if (typeof $modal.querySelectorAll === 'function') {
        const footButtons = Array.from($modal.querySelectorAll('.modal-card-foot button, footer.modal-card-foot button'));
        btn = footButtons.find(b => {
          if (b.classList && b.classList.contains('modal-close-button')) return true;
          if (typeof b.hasAttribute === 'function' && b.hasAttribute('data-modal-cancel')) return true;
          const text = (b.textContent || '').trim().toLowerCase();
          return text === 'annuler' || text === 'fermer' || text === 'cancel' || text === 'close';
        });
        if (btn) return btn;
      }

      // 3. Bouton de fermeture dans l'en-tête (.delete ou .modal-close) ou corps
      btn = $modal.querySelector('.modal-card-head .delete, .modal-card-head .modal-close-button, .delete, .modal-close, .modal-close-button, #new-file-close-button, #init-session-skip-btn');
      if (btn) return btn;
    }

    return null;
  }

  confirmActiveModal() {
    const modal = this.getActiveModal();
    if (!modal) return false;
    const btn = this.getConfirmButton(modal);
    if (!btn) return false;

    // Ne pas déclencher si le bouton est désactivé ou en cours de chargement
    if (btn.disabled || (typeof btn.hasAttribute === 'function' && btn.hasAttribute('disabled')) || (btn.classList && btn.classList.contains('is-loading'))) {
      return false;
    }

    // Déclencher le blur pour s'assurer que les événements change sont émis
    if (typeof document !== 'undefined' && document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    if (typeof btn.click === 'function') {
      btn.click();
    } else if (typeof btn.dispatchEvent === 'function') {
      btn.dispatchEvent(new Event('click'));
    }
    return true;
  }

  cancelActiveModal() {
    const modal = this.getActiveModal();
    if (!modal) return false;
    const btn = this.getCancelButton(modal);
    if (btn) {
      if (typeof btn.click === 'function') {
        btn.click();
      } else if (typeof btn.dispatchEvent === 'function') {
        btn.dispatchEvent(new Event('click'));
      }
      // Si la modale est toujours active après le clic, on s'assure de la fermer
      if (modal.classList && modal.classList.contains('is-active')) {
        this.closeModal(modal);
      }
    } else {
      this.closeModal(modal);
    }
    this._removeFromStack(modal);
    return true;
  }

  openModal($el) {
    if (!$el) return;
    // Appelle la fonction de rappel d'ouverture de modale, si elle est définie
    if (typeof this.onModalOpen === 'function') {
      this.onModalOpen();
    }

    // Force le navigateur à recalculer le style pour s'assurer que la transition CSS fonctionne correctement
    void $el.offsetWidth;

    $el.classList.add('is-active');
    this._addToStack($el);

    // Recherche un élément avec l'attribut autofocus dans la modale
    const toFocus = $el.querySelector('[autofocus]');
    if (toFocus) {
      // Un court délai est nécessaire pour s'assurer que l'élément est visible et focusable
      // avant de tenter de lui donner le focus.
      setTimeout(() => {
        if (typeof toFocus.focus === 'function') {
          toFocus.focus();
        }
        if (typeof toFocus.select === 'function') {
          toFocus.select();
        }
      }, 50);
    }
  }

  closeModal($el) {
    if (!$el) return;
    $el.classList?.remove('is-active');
    this._removeFromStack($el);
    if ($el.classList?.contains('alert-modal') || $el.dataset?.dynamic === 'true' || $el.getAttribute?.('data-dynamic') === 'true') {
      $el.remove?.();
    }
  }

  closeAllModals() {
    (document.querySelectorAll('.modal') || []).forEach(($modal) => {
      this.closeModal($modal);
    });
    this.modalStack = [];
  }

  destroy() {
    if (this.handleKeydown && typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.handleKeydown);
    }
    this.modalStack = [];
  }
}

function createElement(_type, _className, _parent){
  let e = document.createElement(_type);
  e.className = _className;

  if(_parent){
    _parent.appendChild(e);
  }
  return e
}

function closeAlertModal(_e){
  _e?.classList?.remove('is-active');
  _e?.remove?.();
}

function alertModal(_config){
  // Évite les collisions d'identifiants si une modale avec le même id existe déjà
  if(_config.id){
    const existing = document.getElementById(_config.id);
    if(existing){
      existing.remove?.();
    }
  }

  // Enlève le focus de l'élément précédemment actif (ex: bouton déclencheur en arrière-plan)
  if (typeof document !== 'undefined' && document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }

  let modal = createElement("div", "modal alert-modal", document.body);
  if (modal.dataset) {
    modal.dataset.dynamic = "true";
  } else if (modal.setAttribute) {
    modal.setAttribute('data-dynamic', 'true');
  }
  let background = createElement("div", "modal-background", modal);
  let card = createElement("div", "modal-card", modal);
  let head = createElement("header", "modal-card-head", card);
  let title = createElement("p", "modal-card-title", head);
  let body = createElement("section", "modal-card-body", card);

  let deleteButton = null;
  let confirmButton = null;
  let cancelButton = null;

  // Identifiant
  if(_config.id){
    modal.id = _config.id;
  }

  // Style
  if(_config.width){
    card.style.width = _config.width;
  }
  // En-tête
  if(_config.title){
    title.innerHTML = _config.title;
  }
  if(_config.type){
    head.classList.add("has-background-"+_config.type);
  }
  if(_config.delete){
    deleteButton = createElement("button", "delete modal-close-button modal-cancel-button", head);
    if (deleteButton.setAttribute) {
      deleteButton.setAttribute('data-modal-cancel', 'true');
    }
    deleteButton.addEventListener("click", ()=>{closeAlertModal(modal)});
  }

  // Corps de la modale
  if(_config.body){
    body.innerHTML = _config.body;
  }

  // Pied de page
  if(_config.confirm || _config.cancel) {
    let foot = createElement("footer", "modal-card-foot", card);
    let buttons = createElement("div", "buttons", foot);

    // Bouton d'annulation (toujours à gauche de l'action principale)
    if(_config.cancel){
      cancelButton = createElement("button", "button modal-cancel-button modal-close-button", buttons);
      if (cancelButton.setAttribute) {
        cancelButton.setAttribute('data-modal-cancel', 'true');
      }

      if(typeof _config.cancel === "string"){
        cancelButton.innerHTML = _config.cancel;
      } else {
        cancelButton.innerHTML = _config.cancel.label;
      }

      if(_config.cancel.cb){
        cancelButton.addEventListener("click", ()=>{_config.cancel.cb()});
      }
      if(_config.cancel.type){
        cancelButton.classList.add("is-" + _config.cancel.type);
      }

      cancelButton.addEventListener("click", ()=>{closeAlertModal(modal)});
    }

    // Bouton de confirmation (à droite)
    if(_config.confirm){
      let type = "primary";
      if(_config.confirm.type){
        type = _config.confirm.type;
      }
      confirmButton = createElement("button", "button is-" + type + " modal-confirm-button", buttons);
      if (confirmButton.setAttribute) {
        confirmButton.setAttribute('data-modal-confirm', 'true');
      }
      confirmButton.addEventListener("click", ()=>{closeAlertModal(modal)});

      if(typeof _config.confirm === "string"){
        confirmButton.innerHTML = _config.confirm;
      } else{
        confirmButton.innerHTML = _config.confirm.label;
      }

      if(_config.confirm.cb){
        confirmButton.addEventListener("click", ()=>{_config.confirm.cb()});
      }
    }
  } else {
    // Absence de pied de page
    body.classList.add("has-bottom-round-corner");
  }

  if(!_config.backgroundNotClickable){
    background.addEventListener("click", ()=>{closeAlertModal(modal)});
  }

  // On force le calcul du navigateur et on active l'animation à la fin
  void modal.offsetWidth;
  modal.classList.add("is-active");

  // Donne le focus au bouton d'action principal de la modale
  const buttonToFocus = confirmButton || cancelButton || deleteButton;
  if (buttonToFocus && typeof buttonToFocus.focus === 'function') {
    setTimeout(() => {
      try {
        buttonToFocus.focus();
      } catch (_) {}
    }, 50);
  }

  return modal;
}

function isMacPlatform() {
  if (typeof navigator === 'undefined') return false;
  const platform = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  return platform.includes('mac');
}

function formatShortcutText(str, isMac = isMacPlatform()) {
  if (!isMac) return String(str ?? '');
  return String(str ?? '')
    .replace(/\bCtrl\+/g, '⌘+')
    .replace(/\bAlt\+/g, '⌥+');
}

function shortcutsModal(config = {}) {
  const isMac = isMacPlatform();
  const appName = config.app ? ` — ${escapeHtml(config.app)}` : '';
  const sections = Array.isArray(config.sections) ? config.sections : [];
  const tips = Array.isArray(config.tips) ? config.tips : [];

  const renderKeys = (keys) => {
    const list = Array.isArray(keys) ? keys : [keys];
    return list
      .map(k => `<kbd>${escapeHtml(formatShortcutText(k, isMac))}</kbd>`)
      .join(' <span class="shortcut-sep">/</span> ');
  };

  const colsHtml = sections.map(section => {
    const rowsHtml = (section.items || []).map(item => `
      <div class="shortcut-row">
        <span>${escapeHtml(item.label)}</span>
        <span class="shortcut-keys">${renderKeys(item.keys)}</span>
      </div>
    `).join('');
    return `
      <div class="shortcuts-col">
        <h4 class="shortcuts-heading">${escapeHtml(section.title)}</h4>
        ${rowsHtml}
      </div>
    `;
  }).join('');

  const tipsHtml = tips.length > 0 ? `
    <div class="shortcuts-tips">
      <strong>Astuces</strong>
      <ul>
        ${tips.map(t => `<li>${escapeHtml(t)}</li>`).join('')}
      </ul>
    </div>
  ` : '';

  const gridClass = sections.length === 1 ? 'shortcuts-grid is-single-col' : 'shortcuts-grid';

  return alertModal({
    id: 'shortcuts-modal',
    title: `<span class="icon mr-2"><i class="fa-solid fa-keyboard"></i></span>Raccourcis clavier${appName}`,
    delete: true,
    width: sections.length === 1 ? '34rem' : '48rem',
    body: `<div class="${gridClass}">${colsHtml}</div>${tipsHtml}`,
    cancel: 'Fermer'
  });
}

function openUpdateConfirmModal(updateInfo) {
  if (!updateInfo || !updateInfo.hasUpdate || !updateInfo.downloadUrl) return;
  const latest = escapeHtml(updateInfo.latestVersion || '');
  const current = escapeHtml(updateInfo.currentVersion || '');
  const releaseUrl = typeof updateInfo.releaseUrl === 'string' && updateInfo.releaseUrl.startsWith('https://')
    ? updateInfo.releaseUrl
    : 'https://github.com/PhyWeb/phyweb.github.io/releases/latest';

  alertModal({
    id: 'update-confirm-modal',
    title: `Mise à jour disponible (v${latest})`,
    delete: true,
    width: '40rem',
    body: `
      <div class="content">
        <p>Une nouvelle version de <strong>PhyWeb (v${latest})</strong> est disponible${current ? ` <span class="has-text-grey">(version actuelle : v${current})</span>` : ''}.</p>
        <p>Voulez-vous télécharger la nouvelle version ?</p>
        <p class="is-size-7 mt-3">
          <a href="${escapeHtml(releaseUrl)}" target="_blank" rel="noopener noreferrer">Voir les nouveautés sur GitHub</a>
        </p>
      </div>
    `,
    confirm: {
      label: 'Télécharger',
      type: 'primary',
      cb: () => {
        window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    },
    cancel: 'Annuler'
  });
}

async function aboutModal(_app){
  // Environnement Electron
  let version = "";
  let platformInfo = "";
  let updateInfo = null;

  const aboutRow = (iconClass, contentHtml, { iconSpanClass = '', fieldClass = '' } = {}) => `
        <div class="field is-horizontal">
          <div class="field-label is-flex-grow-0">
            <label class="label">
              <span class="icon is-large${iconSpanClass ? ' ' + iconSpanClass : ''}"><i class="${iconClass}"></i></span>
            </label>
          </div>
          <div class="field-body">
            <div class="field${fieldClass ? ' ' + fieldClass : ''}">
              ${contentHtml}
            </div>
          </div>
        </div>`;

  if(window.electronAPI){
    if (typeof window.electronAPI.getVersion === "function") {
      try {
        const appVersion = await window.electronAPI.getVersion();
        if (appVersion) {
          version = "v" + appVersion;
        }
      } catch (_) {}
    }
    if (typeof window.electronAPI.checkForUpdate === "function") {
      try {
        const res = await window.electronAPI.checkForUpdate();
        if (res && res.hasUpdate) {
          updateInfo = res;
        }
      } catch (_) {}
    }

    const updateBlock = updateInfo ? aboutRow(
      'fa-solid fa-circle-arrow-up fa-2xl',
      `<div class="content pt-2">
        <p>
          Une nouvelle version <strong>v${escapeHtml(updateInfo.latestVersion)}</strong> est disponible.
          <button type="button" class="button is-primary is-light is-small ml-2" id="about-update-button">Télécharger</button>
        </p>
      </div>`,
      { iconSpanClass: 'has-text-primary' }
    ) : "";
    // Affichage spécifique à l'application Electron
    platformInfo = updateBlock + aboutRow(
      'fa-solid fa-globe fa-2xl',
      `<div class="content pt-3">
        <p>Toutes les applications PhyWeb sont également disponibles en ligne sur <a href="https://phyweb.fr" target="_blank" rel="noopener noreferrer">phyweb.fr</a>.</p>
      </div>`
    );
  } else {
    // Affichage spécifique au navigateur web
    platformInfo = aboutRow(
      'fa-brands fa-chrome fa-2xl',
      `<div class="content">
        <p class="has-text-justified">PhyWeb utilise des technologies modernes pour fonctionner. Un navigateur récent est nécessaire au bon fonctionnement des applications. Exemples de navigateurs compatibles :</p>
        <ul>
          <li>Google Chrome version 94 et +</li>
          <li>Microsoft Edge version 94 et +</li>
          <li>Mozilla Firefox version 130 et +</li>
          <li>Apple Safari (macOS / iPadOS)</li>
        </ul>
      </div>`
    );
  }

  // Description
  let description = "";
  switch (_app) {
    case "":
      description = `<p>PhyWeb est une suite gratuite à code source ouvert d'outils numériques interactifs conçus pour l'enseignement des sciences physiques (usage éducatif et non commercial).</p> 
      <p>Accessible directement depuis le navigateur, la suite est également téléchargeable pour une utilisation hors connexion.</p>
      `
      break;
    case "Tracker":
      description = `Outil de pointage et d'analyse vidéo pour l'étude cinématique du mouvement. Idéal pour extraire et modéliser des trajectoires à partir de vidéos. Une <a href='${normalizeWebUrl('../assets/notices/tracker/index.html')}' target='_blank' rel='noopener noreferrer'>notice d'utilisation</a> à imprimer est disponible.`
      break;
    case "Audio":
      description = `<div class="content">
        <p>Oscilloscope et analyseur de spectre sonore en temps réel.</p>
        <p>Visualisez et étudiez la composition des signaux acoustiques grâce à l'analyse de Fourier, de deux manières :</p>
        <ul>
          <li>Via le microphone (en continu ou sur une durée fixe) ;</li>
          <li>En important vos propres fichiers audio.</li>
        </ul>
      </div>`
      break;
    case "Grapher":
      description = `<div class="content">
        <p>
          <strong>PhyWeb Grapher</strong> est une solution complète d'analyse et de visualisation de données expérimentales.
        </p>
        <ul>
          <li>
            <strong>Tableur intégré</strong> : Saisissez, importez et gérez vos séries de mesures.
          </li>
          <li>
            <strong>Grapheur avancé</strong> : Tracez des graphiques 2D entièrement personnalisables.
          </li>
          <li>
            <strong>Moteur de calcul</strong> : Générez de nouvelles grandeurs via des formules mathématiques (dérivation, modélisation).
          </li>
          <li>
            <strong>Import et Export</strong> : Ouvrez et exportez vos données aux formats CSV et Regressi (.rw3), ou sauvegardez votre session complète au format .pw.
          </li>
        </ul>
      </div>`
      break;
    case "Schémas de Chimie & Physique":
      description = `<div class="content">
        <p>Éditeur de schémas de montages expérimentaux de chimie et de physique pour vos cours, TP et évaluations.</p>
        <ul>
          <li><strong>Catalogue complet</strong> : verrerie, matériel de laboratoire, supports, pictogrammes SGH et légendes.</li>
          <li><strong>Sauvegarde &amp; Export</strong> : enregistrement au format <code>.pws</code>, export PNG/SVG haute définition et impression A4 (avec option version élève à légender).</li>
        </ul>
      </div>`
      break;
    case "Schémas électriques":
      description = `<div class="content">
        <p>Éditeur de circuits électriques normalisés conçu pour l'enseignement de la physique-chimie et des sciences de l'ingénieur.</p>
        <ul>
          <li><strong>Symboles normalisés</strong> : dipôles, appareils de mesure, flèches de tension/courant et routage orthogonal ou à 45°.</li>
          <li><strong>Sauvegarde &amp; Export</strong> : enregistrement au format <code>.pws</code>, export PNG/SVG haute définition et impression A4.</li>
        </ul>
      </div>`
      break;
    case "Générateur de Schémas d'Optique":
      description = `<div class="content">
        <p>Outil de création de schémas d'optique géométrique : lentilles minces convergentes ou divergentes, objet, image et tracés de rayons lumineux.</p>
        <p>Exportez vos schémas en image haute définition (copie directe ou PNG) ainsi que des grilles vierges prêtes à imprimer pour les élèves.</p>
      </div>`
      break;
    case "Générateur de Chromatogrammes":
      description = `<div class="content">
        <p>Outil de création de chromatogrammes sur couche mince (CCM) personnalisables : dépôts, rapports frontaux (R<sub>f</sub>), couleurs, légendes et cuve d'élution.</p>
        <p>Exportez le chromatogramme complet ou une plaque vierge en image haute définition pour vos cours et évaluations.</p>
      </div>`
      break;
    case "Générateur de Spectres":
      description = `<div class="content">
        <p>Outil de création de spectres lumineux (émission, absorption, rayonnement thermique) avec catalogue d'éléments chimiques, zoom spectral et ajout de raies personnalisées.</p>
        <p>Exportez vos spectres ou des cadres vierges gradués en haute définition.</p>
      </div>`
      break;
    case "La Classification Périodique":
      description = `<div class="content">
        <p>Activité interactive (niveau Seconde) de découverte de la classification périodique des éléments : familles chimiques, périodes, électrons de valence et construction du tableau simplifié.</p>
      </div>`
      break;
    case "Actions Mécaniques et Forces":
      description = `<div class="content">
        <p>Activité interactive progressive (niveau Seconde) pour découvrir les actions mécaniques, les diagrammes objets-interactions (DOI) et la modélisation par des forces.</p>
      </div>`
      break;
    default:
      description = `<div class="content">
        <p>Outil interactif de la suite <strong>PhyWeb</strong>, conçu pour l'enseignement de la physique-chimie (usage éducatif et non commercial).</p>
      </div>`
      break;
  }

  // Année
  const d = new Date();
  let year = d.getFullYear();
  const isCoreApp = _app === "Audio" || _app === "Tracker" || _app === "Grapher";
  const appLabel = _app
    ? (isCoreApp ? `PhyWeb ${_app}` : `PhyWeb : ${_app}`)
    : "PhyWeb";
  const modalTitle = version ? `À propos de ${appLabel} ${version}` : `À propos de ${appLabel}`;
  alertModal({
    id: "about-modal",
    title: modalTitle,
    delete: true,
    width: "50rem",
    body:
        aboutRow('fa fa-circle-info fa-2xl', description, { fieldClass: 'has-text-justified' })
        + platformInfo
        + aboutRow('fa-brands fa-github fa-2xl', `
            <div class="content">
              <p class="pt-2">
                Code source, signalement de bugs et suggestions sur le <a href="https://github.com/PhyWeb/phyweb.github.io" target="_blank" rel="noopener noreferrer">dépôt GitHub</a>.
              </p>
            </div>`)
        + aboutRow('fa fa-envelope fa-2xl', 'pro.wal@protonmail.com', { fieldClass: 'pt-2' })
        + aboutRow('fa-solid fa-copyright fa-2xl', `
            <article class="message is-link">
              <div class="message-header" id="licence-header" style="border-radius:6px; cursor:pointer;">
                <a>${escapeHtml(appLabel)} — Copyright (c) ${year} Gaétan Walter (PolyForm Noncommercial 1.0.0)</a>
              </div>
              <div class="message-body is-hidden" id="licence-body">
                <p class="block has-text-justified"><strong>Required Notice:</strong> Copyright (c) ${year} Gaétan Walter — PhyWeb (<a href="https://phyweb.fr" target="_blank" rel="noopener noreferrer">https://phyweb.fr</a>)</p>
                <p class="block has-text-justified">Ce logiciel est distribué sous licence <a href="https://polyformproject.org/licenses/noncommercial/1.0.0" target="_blank" rel="noopener noreferrer"><strong>PolyForm Noncommercial License 1.0.0</strong></a>.</p>
                <p class="block has-text-justified">Vous êtes autorisé à utiliser, copier, modifier et redistribuer ce logiciel gratuitement à des fins <strong>strictement non commerciales</strong> (usage personnel, enseignement, établissements scolaires, recherche publique, organismes à but non lucratif), à condition de conserver la mention de copyright et le lien vers la licence ci-dessus. Toute utilisation commerciale nécessite une autorisation écrite préalable de l'auteur.</p>
                <p class="block has-text-justified">Dans les limites autorisées par la loi, le logiciel est fourni « tel quel », sans aucune garantie d'aucune sorte, et l'auteur ne pourra être tenu responsable d'aucun dommage lié à son utilisation.</p>
              </div>
            </article>
            <article class="message is-info mt-3">
              <div class="message-header" id="third-party-header" style="border-radius:6px; cursor:pointer;">
                <a>Licences tierces (Third-party)</a>
              </div>
              <div class="message-body is-hidden p-0" id="third-party-body">
                <div id="third-party-content" style="max-height: 250px; overflow-y: auto; padding: 1.25em;">
                  <i>Chargement des licences...</i>
                </div>
              </div>
            </article>
            <article class="message is-success mt-3">
              <div class="message-header" id="privacy-header" style="border-radius:6px; cursor:pointer;">
                <a>Mentions légales &amp; Confidentialité (RGPD)</a>
              </div>
              <div class="message-body is-hidden" id="privacy-body">
                <p class="block has-text-justified"><strong>Éditeur :</strong> Gaétan Walter — projet personnel à vocation pédagogique et non commerciale (contact : <code>pro.wal@protonmail.com</code>).</p>
                <p class="block has-text-justified"><strong>Hébergement (version web) :</strong> GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. St., San Francisco, CA 94107, États-Unis).</p>
                <p class="block has-text-justified"><strong>Données personnelles &amp; traitement local :</strong> PhyWeb ne nécessite aucune création de compte et ne collecte aucune donnée personnelle. Tous vos fichiers (<code>.pw</code>, <code>.pws</code>, CSV, Regressi <code>.rw3</code>), vidéos, enregistrements audio et préférences sont traités exclusivement en local sur votre appareil et ne sont jamais transmis à un serveur. Aucun cookie n'est déposé et toutes les bibliothèques et polices sont auto-hébergées.</p>
                <p class="block has-text-justified"><strong>Mesure d'audience :</strong> sur le site <code>phyweb.fr</code> uniquement, une mesure d'audience agrégée, anonyme et sans cookie est assurée par Cloudflare Web Analytics (aucun suivi individuel ni profilage). Elle est totalement désactivée dans les applications hors-ligne (Windows / Linux).</p>
              </div>
            </article>`),
  });

  // MISE À JOUR DISPONIBLE
  if (updateInfo) {
    const aboutUpdateBtn = $("#about-update-button");
    if (aboutUpdateBtn) {
      aboutUpdateBtn.addEventListener("click", () => {
        openUpdateConfirmModal(updateInfo);
      });
    }
  }

  // LICENCE
  $("#licence-header").addEventListener("click", ()=>{
    $("#licence-body").classList.toggle("is-hidden");
  });

  // MENTIONS LÉGALES & CONFIDENTIALITÉ (RGPD)
  $("#privacy-header").addEventListener("click", ()=>{
    $("#privacy-body").classList.toggle("is-hidden");
  });

  // THIRD PARTY LICENCES
  $("#third-party-header").addEventListener("click", async ()=>{
    const body = $("#third-party-body");
    const content = $("#third-party-content");
    body.classList.toggle("is-hidden");
    
    if(!body.classList.contains("is-hidden") && content.innerHTML.includes("Chargement")) {
      try {
        const licensesUrl = new URL('./licenses.json', import.meta.url).href;
        const res = await fetch(licensesUrl);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        content.innerHTML = "";
        data.forEach(lib => {
          const div = document.createElement("div");
          div.className = "box mb-3";
          div.innerHTML = `<strong>${lib.name}</strong> - <em>${lib.author}</em><br><span class="tag is-light mb-2">${lib.license}</span><p class="is-size-7" style="white-space: pre-wrap;">${lib.text}</p>`;
          content.appendChild(div);
        });
      } catch (e) {
        content.innerHTML = "<span class='has-text-danger'>Erreur lors du chargement des licences tierces.</span>";
        console.error(e);
      }
    }
  });

}

/*----------------------------------------------------------------------------------------------
----------------------------------------TABMANAGER CLASS----------------------------------------
----------------------------------------------------------------------------------------------*/
class TabManager {
  activeTab;
  tabs = [];
  container;
	constructor(_container) {
    this.container = _container;
	}

  newTab(_tab){
    if(_tab.tabButton === undefined){
      _tab.tabButton = this.createTabButton(_tab.name);
      this.container.appendChild(_tab.tabButton);
    }

    let tab = {
      button: _tab.tabButton,
      tab:  _tab.tab,
      clickCB: _tab.clickCB,
      deleteCB: _tab.deleteCB,
      name: _tab.name
    }

    this.tabs.push(tab);

  _tab.tabButton.addEventListener("click", (e) => {
    // On cherche si le clic vient du bouton delete ou d'un de ses enfants (i, svg, path)
    const deleteBtn = e.target.closest(".tab-delete");

    if (deleteBtn) {
      // Empêche le clic de déclencher la sélection de l'onglet
      e.stopPropagation(); 
      this.deleteTab(this.tabs.indexOf(tab));
    } else {
      // C'est un clic normal sur l'onglet
      this.onTabClicked(this.tabs.indexOf(tab));
    }
  });

    if(_tab.isActive){
      this.onTabClicked(this.tabs.length - 1);
    }
  }

  createTabButton(_name = "Enreg."){
    let li = document.createElement("li");
    let a = document.createElement("a");
    a.className = "deletable-tab";

    let icon = document.createElement("span");
    icon.className = "icon";

    let name = document.createElement("span");
    name.textContent = _name;

    let close = document.createElement("span");
    close.className = "icon tab-delete button has-text-danger is-white";

    // Ajout des icônes
    let i = document.createElement("i");
    i.className ="fas fa-bookmark";
    icon.appendChild(i);
    let i2 = document.createElement("i");
    i2.className ="fas fa-xmark";
    i2.style.pointerEvents = "none";
    close.appendChild(i2);


    a.appendChild(icon);
    a.appendChild(name);
    a.appendChild(close);

    li.appendChild(a);

    return li;
  }

  deleteTab(_id){
    if(_id < 0 || _id >= this.tabs.length) return;

    const tabToDelete = this.tabs[_id];

    let confirmDeleteTab = ()=>{
      const currentIndex = this.tabs.indexOf(tabToDelete);
      if(currentIndex < 0) return;

      this.tabs[currentIndex].button.remove();

      // Appel de la fonction de rappel
      if(this.tabs[currentIndex].deleteCB){
        this.tabs[currentIndex].deleteCB(currentIndex);
      }
  
      this.tabs.splice(currentIndex,1);
  
      // Si aucun onglet ne subsiste
      if(this.tabs.length === 0){
        this.activeTab = undefined;
        return;
      }

      // Décrémentation de l'index actif si l'onglet supprimé le précédait
      if(currentIndex < this.activeTab){
        this.activeTab--;
      } else if(this.activeTab === currentIndex){
        // Activation de l'onglet précédent si possible
        if(this.activeTab > 0){
          this.onTabClicked(this.activeTab - 1);
        } else{
          this.onTabClicked(0);
        }
      }
    }

    alertModal({
      type: "warning",
      title: "Fermer un onglet",
      body: "Êtes-vous sûr de vouloir fermer l'onglet : <strong>" + escapeHtml(tabToDelete.name) + "</strong>",
      confirm: {
        label: "Fermer l'onglet",
        type: "danger",
        cb: confirmDeleteTab
      },
      cancel: "Annuler"
    });

  }

  onTabClicked(_id){
    if(!this.tabs[_id]) return;
    this.activeTab = _id;

    // Désactivation de tous les boutons d'onglet
    for(let i = 0; i < this.tabs.length; i++){
      this.tabs[i].button.classList.remove("is-active");
    }

    // Activation du bouton cliqué
	  this.tabs[_id].button.classList.add("is-active");

    // Masquage de tous les onglets
    for(let i = 0; i < this.tabs.length; i++){
      this.tabs[i].tab.classList.add("is-hidden");
    }

    // Affichage de l'onglet actif
    this.tabs[_id].tab.classList.remove("is-hidden");

    // Appel de la fonction de rappel
    if(this.tabs[_id].clickCB){
      this.tabs[_id].clickCB(_id);
    }
  }

}

/*----------------------------------------------------------------------------------------------
----------------------------------------FULLSCREEN MANAGER--------------------------------------
----------------------------------------------------------------------------------------------*/
class FullscreenManager {
	constructor(_expandButton, _compressButton) {
    this.expandButton = _expandButton;
    this.compressButton = _compressButton;

    if (window.electronAPI && window.electronAPI.setFullscreen) {
      this.initElectron();
    } else {
      this.initWeb();
    }
	}

  async initElectron() {
    if (this.expandButton) {
      this.expandButton.addEventListener("click", ()=>{
        window.electronAPI.setFullscreen(true);
      });
    }

    if (this.compressButton) {
      this.compressButton.addEventListener("click", ()=>{
        window.electronAPI.setFullscreen(false);
      });
    }

    window.electronAPI.onEnterFullscreen(() => this._setFullscreenUI(true));
    window.electronAPI.onLeaveFullscreen(() => this._setFullscreenUI(false));

    // Vérification de l'état initial
    const isFull = await window.electronAPI.isFullscreen();
    this._setFullscreenUI(Boolean(isFull));
  }

  _setFullscreenUI(isFull) {
    this.expandButton?.classList.toggle("is-hidden", isFull);
    this.compressButton?.classList.toggle("is-hidden", !isFull);
  }

  initWeb() {
    if (this.expandButton) {
      this.expandButton.addEventListener("click", ()=>{
        document.documentElement.requestFullscreen();
      });
    }

    if (this.compressButton) {
      this.compressButton.addEventListener("click", ()=>{
        document.exitFullscreen();
      });
    }

    this.handleKeydown = (event) => {
      if (!event || event.key !== "F11") return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (document.fullscreenElement) {
        Promise.resolve(document.exitFullscreen?.()).catch(() => {});
      } else {
        Promise.resolve(document.documentElement?.requestFullscreen?.()).catch(() => {});
      }
    };
    document.addEventListener("keydown", this.handleKeydown);

    document.documentElement.addEventListener("fullscreenchange", () => {
      this._setFullscreenUI(Boolean(document.fullscreenElement));
    });
  }

  destroy() {
    if (this.handleKeydown && typeof document !== "undefined") {
      document.removeEventListener("keydown", this.handleKeydown);
      this.handleKeydown = null;
    }
  }
}

/**
 * Gère la confirmation de l'utilisateur avant de quitter une page avec des données non sauvegardées.
 */
export class NavigationManager {
  /**
   * @param {function(): boolean} hasDataCallback Une fonction qui retourne true s'il y a des données non sauvegardées.
   */
  constructor(hasDataCallback) {
    this.hasDataCallback = hasDataCallback;
    this.alertModal = alertModal;
    this.isNavigationConfirmed = false;

    this.setupBeforeUnloadListener();
    this.setupElectronControls();
  }

  /**
   * Met en place l'écouteur d'événement `beforeunload` pour les navigateurs.
   * N'est pas actif sur localhost pour faciliter le développement.
   * @private
   */
  setupBeforeUnloadListener() {
    if (typeof window === 'undefined') return;

    // En mode Electron, la fermeture native est gérée par IPC (onCloseRequested) et la navigation par addLink.
    // Annuler beforeunload dans Electron bloque silencieusement la fermeture sans afficher de boîte de dialogue.
    if (window.electronAPI) {
      return;
    }

    const localHosts = ['localhost', '127.0.0.1'];
    if (window.location && localHosts.includes(window.location.hostname)) {
      return;
    }

    window.addEventListener('beforeunload', (event) => {
      // Si la navigation a déjà été confirmée par la modale, aucune action requise.
      if (this.isNavigationConfirmed) {
        return;
      }

      if (this.hasDataCallback()) {
        // Standard pour la plupart des navigateurs
        event.preventDefault();
        // Pour la compatibilité avec d'anciens navigateurs
        event.returnValue = 'Êtes-vous sûr de vouloir quitter ? Vos données non sauvegardées seront perdues.';
        return event.returnValue;
      }
    });
  }

  /**
   * Lie la logique de confirmation à un élément cliquable (lien de navigation).
   * @param {HTMLElement} element L'élément du DOM sur lequel cliquer.
   * @param {string} path Le chemin de destination.
   */
  addLink(element, path) {
    if (!element) return;
    element.addEventListener('click', (event) => {
      // Laisse le navigateur gérer Ctrl+clic / Cmd+clic / Shift+clic / clic molette sur un vrai lien <a href>
      if (
        element.hasAttribute?.('href') &&
        (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (typeof event.button === 'number' && event.button !== 0))
      ) {
        return;
      }
      event.preventDefault(); // On empêche la navigation immédiate
      this.confirmAndNavigate(path);
    });
  }

  /**
   * Affiche une modale de confirmation si des données existent, puis navigue.
   * Si aucune donnée n'existe, la navigation est immédiate.
   * @param {string} path Le chemin de destination.
   */
  confirmAndNavigate(path) {
    const targetPath = normalizeWebUrl(path);
    if (!this.hasDataCallback()) {
      window.location.href = targetPath;
      return;
    }

    this.alertModal({
      type: 'danger',
      title: "Quitter l'application",
      body: '<p>Êtes-vous sûr de vouloir quitter ? Toutes les données non sauvegardées seront perdues.</p>',
      confirm: {
        label: 'Quitter',
        type: 'danger',
        cb: () => {
          this.isNavigationConfirmed = true; // Empêche beforeunload de se déclencher
          window.location.href = targetPath;
        }
      },
      cancel: 'Annuler',
      width: '42rem'
    });
  }

  /**
   * Intègre la logique de confirmation aux contrôles de fenêtre Electron
   */
  setupElectronControls() {
    if (!window.electronAPI) return;

    const closeButton = $("#window-close-button");
    if (closeButton) {
      closeButton.addEventListener('click', () => {
        this.confirmAndQuit();
      });
    }

    if (typeof window.electronAPI.onCloseRequested === 'function') {
      window.electronAPI.onCloseRequested(() => {
        this.confirmAndQuit();
      });
    }
  }

  /**
   * Demande confirmation avant de fermer l'application Electron
   */
  confirmAndQuit() {
    if (!this.hasDataCallback()) {
      window.electronAPI.close();
      return;
    }

    this.alertModal({
      id: 'quit-confirmation-modal',
      type: 'danger',
      title: "Quitter l'application",
      body: '<p>Êtes-vous sûr de vouloir quitter ? Toutes les données non sauvegardées seront perdues.</p>',
      confirm: {
        label: 'Quitter',
        type: 'danger',
        cb: () => {
          this.isNavigationConfirmed = true;
          window.electronAPI.close();
        }
      },
      cancel: 'Annuler',
      width: '42rem'
    });
  }

  /**
   * Exécute une action destructrice après confirmation si des données sont présentes.
   * @param {function} action - La fonction à exécuter si l'utilisateur confirme ou s'il n'y a pas de données.
   * @param {object} options - Options pour personnaliser le message de la modale.
   */
  confirmAction(action, options = {}) {
    // Valeurs par défaut
    const {
      title = "Attention",
      body = "Cette action entraînera la perte des données non sauvegardées. Voulez-vous continuer ?",
      confirmLabel = "Continuer",
      confirmType = "danger"
    } = options;

    // Si aucune donnée n'est présente, on exécute directement l'action
    if (!this.hasDataCallback()) {
      action();
      return;
    }

    // Sinon, on demande confirmation
    this.alertModal({
      type: 'danger',
      title: title,
      body: `<p>${body}</p>`,
      confirm: {
        label: confirmLabel,
        type: confirmType,
        cb: () => {
          action();
        }
      },
      cancel: 'Annuler',
      width: '42rem'
    });
  }
}

/*----------------------------------------------------------------------------------------------
--------------------------------------------SVG LOGOS-------------------------------------------
----------------------------------------------------------------------------------------------*/
function includeLogos(){
  let rw3Logos = document.querySelectorAll(".rw3-logo");
  rw3Logos.forEach((e) =>{
    e.outerHTML = `
      <svg
        style="height:20px"
        viewBox="0 0 512 512"
        xmlns="http://www.w3.org/2000/svg"
        xmlns:svg="http://www.w3.org/2000/svg">
        <path
          fill="currentColor"
          d="M 0,64 C 0,28.7 28.7,0 64,0 h 160 v 128 c 0,17.7 14.3,32 32,32 H 384 V 304 H 176 c -35.3,0 -64,28.7 -64,64 V 512 H 64 C 28.7,512 0,483.3 0,448 Z m 384,64 H 256 V 0 Z"
          id="path1"
          sodipodi:nodetypes="sscssccsscssscccc" />
        <path
          fill="currentColor"
          d="M 433.11773,352 C 427.00668,352 422,358.46629 422,366.35892 c 0,7.89265 5.00668,14.35894 11.11773,14.35894 h 34.94095 l -29.74191,35.22425 h -5.4e-4 c -3.36621,3.98903 -4.5139,10.27861 -2.84664,15.79655 1.66166,5.4993 5.77709,9.14995 10.35413,9.14995 h 27.52964 c 9.10763,0 16.41189,9.4337 16.41189,21.19651 0,11.7628 -7.30426,21.19651 -16.41189,21.19651 H 452.5474 c -3.79672,0 -7.29087,-2.7575 -8.98559,-7.1621 l -0.002,-0.004 -0.50408,-1.30274 c -2.73055,-7.05321 -9.44631,-9.94485 -14.9074,-6.41826 -5.4611,3.52659 -7.70003,12.20021 -4.96948,19.25341 l 0.50304,1.2994 c 5.44998,14.11177 16.64352,23.05214 28.8651,23.05214 h 20.80596 c 21.31058,0 38.64737,-22.39102 38.64737,-49.91436 0,-27.08563 -16.79937,-49.15237 -37.64335,-49.84893 L 504.1542,376.9465 h 5.3e-4 c 3.36622,-3.98904 4.51391,-10.27863 2.84664,-15.79656 C 505.33941,355.65064 501.22396,352 496.64692,352 Z"
          id="path3"
          sodipodi:nodetypes="ssscccsssssssccsscssscccsss" />
        <g
          id="path1-9"
          transform="matrix(0.24998805,0,0,0.34186847,155.84978,344.47889)">
          <path
            fill="currentColor"
            d="m 64,22 c -40.720167,0 -74,33.279833 -74,74 v 192 160 c 0,23.08604 18.9139591,42 42,42 23.086041,0 42,-18.91396 42,-42 V 330 h 80.09375 l 99.5,142.11523 c 13.2074,18.96113 39.59365,23.57485 58.52148,10.39063 18.96113,-13.2074 23.57485,-39.59365 10.39063,-58.52149 l -0.008,-0.0117 L 245.17364,313.5879 C 295.4792,288.22243 330,236.09347 330,176 330,91.09128 260.90872,22 176,22 Z m 10,84 h 102 c 38.80026,0 70,31.19974 70,70 0,38.80026 -31.19974,70 -70,70 H 74 Z"
            id="path3-3"
            sodipodi:nodetypes="sscssscccscccssscssscc" />
        </g>
        <g
          id="path1-6"
          transform="matrix(0.25170151,0,0,0.34184249,258.82319,344.48697)">
          <path
            fill="currentColor"
            d="m 288,22 c -18.56618,0 -35.06918,12.285737 -40.29883,30.197266 v 0.002 L 171.01562,315.04883 71.363281,49.185547 l -0.002,-0.0039 C 63.252722,27.602284 38.88427,16.533694 17.300781,24.632812 c -0.002,7.29e-4 -0.0039,0.0012 -0.0059,0.002 -21.6663548,8.0959 -32.765042,32.491708 -24.6582032,54.076171 l 0.00195,0.0039 c 2.261e-4,6.02e-4 -2.261e-4,0.0014 0,0.002 L 136.64453,462.83008 l 0.008,0.0215 c 6.41507,16.88864 22.95793,27.79784 40.91211,27.14258 18.00559,-0.65714 33.62199,-12.88315 38.72657,-30.16016 l 0.004,-0.0176 71.69922,-245.78711 71.5957,245.73632 c 7.5e-4,0.003 0.001,0.005 0.002,0.008 4.99614,17.3423 20.6939,29.43506 38.67382,30.21679 18.11038,0.78741 34.70601,-10.27227 41.00586,-27.20312 l 143.99024,-383.968751 0.002,-0.0078 C 591.3579,57.257892 580.38153,32.830675 558.6996,24.732604 537.05725,16.649318 512.73742,27.731279 504.63905,49.283385 v 0.002 L 404.98633,315.05664 328.29687,52.189453 l -0.004,-0.01172 C 323.05363,34.363979 306.61313,22 288,22 Z"
            id="path3-6"
            sodipodi:nodetypes="sccccccccccccscccccscccscccccs" />
        </g>
      </svg>
      `;
  })

}

/*----------------------------------------------------------------------------------------------
--------------------------------------------SERIE CLASS-----------------------------------------
----------------------------------------------------------------------------------------------*/
class Serie extends Array {
  constructor(_title = "", _unit = ""){
    super();
    this.title = _title;
    this.unit = _unit;
  }

  init(_size, _fill){
    for(let i = 0; i < _size; i++){
      this[i] = _fill;
    }
  }

  /**
   * Remplace le contenu de la série par les données d'un tableau.
   * @param {Array|TypedArray} dataArray - Le tableau de données à insérer.
   */
  setData(dataArray) {
    // 1. Ajustement de la longueur du tableau
    this.length = dataArray.length;
    
    // 2. Copie des valeurs une par une
    for (let i = 0; i < dataArray.length; i++) {
      this[i] = dataArray[i];
    }
  }

  get(_index, _origin, _scale){
    if(this[_index] === ""){
      return "";
    }
    let value = (this[_index] - _origin) * _scale
    return value;
  }
}

/*----------------------------------------------------------------------------------------------
-------------------------------------EXPORT/IMPORT FUNCTIONS------------------------------------
----------------------------------------------------------------------------------------------*/

function exportToPW(series, options = {}, app, calculations = "") {
  console.log(series)
  const rowMustBeComplete = options.rowMustBeComplete || false;
  console.log("Exporting to PW format with options:", options);
  if (series.length === 0) {
    return JSON.stringify({
      "app": "Grapher",
      "version": "3.0",
      "data": {
        "curves": [],
        "models": [],
        "parameters": {},
        "annotations": []
      },
      "calculations": "",
      "grapher": {}, // Vide pour état initial
      "sort": {}
    }, null, 2);
  }

  let indicesToKeep = null;

  if (rowMustBeComplete) {
    indicesToKeep = [];
    let largestSerieLength = 0;
    for (let i = 0; i < series.length; i++) {
      if (series[i].length > largestSerieLength) {
        largestSerieLength = series[i].length;
      }
    }

    for (let i = 0; i < largestSerieLength; i++) {
      let rowIsComplete = true;
      for (let j = 0; j < series.length; j++) {
        if (series[j][i] === undefined || series[j][i] === null || series[j][i] === "") {
          rowIsComplete = false;
          break;
        }
      }
      if (rowIsComplete) {
        indicesToKeep.push(i);
      }
    }
  }

  const curves = series.map(s => {
    let values = Array.from(s);
    if (indicesToKeep !== null) {
      values = indicesToKeep.map(index => s[index]);
    }

    const curveObj = {
      title: s.title,
      unit: s.unit,
      values: values,
      type: s.type,
    };

    // Inclure les propriétés de style seulement si elles sont explicitement définies
    for (const key of ['color', 'line', 'markers', 'lineWidth', 'lineStyle', 'markerSymbol', 'markerRadius']) {
      if (Object.hasOwn(s, key)) curveObj[key] = s[key];
    }

    return curveObj;
  });


  // Etat du grapher (xCurve et yCurves)
  const xCurveIndex = series.findIndex(s => s.type === 'x');
  let xCurve, yCurves;
  if (xCurveIndex !== -1) {
    xCurve = series[xCurveIndex].title;
    const yCandidates = series.filter(s => s.type === 'y').map(s => s.title);
    yCurves = yCandidates.length > 0
      ? yCandidates
      : series.filter((_, idx) => idx !== xCurveIndex).map(s => s.title);
  } else {
    // Repli : première série en abscisse X, reste des séries en ordonnées Y
    xCurve = series.length > 0 ? series[0].title : null;
    yCurves = series.length > 1 ? series.slice(1).map(s => s.title) : (series.length === 1 ? [series[0].title] : []);
  }


  const sessionData = {
    "app": app || "Grapher",
    "version": "3.0",
    "data": {
      "curves": curves,
      "models": [],
      "parameters": {},
      "annotations": []
    },
    "calculations": calculations,
    "grapher": {
      "xCurve": xCurve,
      "yCurves": yCurves
    },
    "sort": {
      "lastSortVariable": null
    }
  };

  return JSON.stringify(sessionData, null, 2);
}

function exportToCSV(_series, options = false) {
  if (!Array.isArray(_series)) {
    _series = [];
  }

  let rowMustBeComplete = false;
  let unitFormat = 'none'; // 'none' | 'row' | 'parentheses'
  let delimiter = ';';     // Point-virgule par défaut pour Excel FR
  let includeBOM = true;

  if (typeof options === 'boolean') {
    rowMustBeComplete = options;
  } else if (typeof options === 'object' && options !== null) {
    rowMustBeComplete = !!options.rowMustBeComplete;
    unitFormat = options.unitFormat || 'none';
    if (options.delimiter) {
      delimiter = options.delimiter;
    }
    if (options.includeBOM !== undefined) {
      includeBOM = !!options.includeBOM;
    } else if (options.bom !== undefined) {
      includeBOM = !!options.bom;
    }
  }

  let headers = [];
  let units = [];
  let hasNameFlag = false;
  let largestSerieLength = 0;

  for (let i = 0; i < _series.length; i++) {
    const s = _series[i];
    const title = (s && s.title) || "";
    const unit = (s && s.unit) || "";

    if (title || unit) hasNameFlag = true;

    if (unitFormat === 'parentheses') {
      if (title && unit) {
        headers.push(`${title} (${unit})`);
      } else {
        headers.push(title || unit);
      }
    } else {
      headers.push(title);
      units.push(unit);
    }

    if (s && s.length > largestSerieLength) {
      largestSerieLength = s.length;
    }
  }

  let dataRows = [];
  for (let i = 0; i < largestSerieLength; i++) {
    let row = [];
    let rowIsComplete = true;
    for (let j = 0; j < _series.length; j++) {
      let val = _series[j] ? _series[j][i] : undefined;
      if (val === "" || val === undefined || val === null) {
        rowIsComplete = false;
      }
      // Formatage des décimales avec une virgule pour Excel FR
      row.push(val !== undefined && val !== null ? String(val).replace('.', ',') : val);
    }
    if (!rowMustBeComplete || rowIsComplete) {
      dataRows.push(row);
    }
  }

  let csvContent;
  if (unitFormat === 'row') {
    const allRows = [];
    if (hasNameFlag) {
      allRows.push(headers);
      allRows.push(units);
    }
    allRows.push(...dataRows);
    csvContent = Papa.unparse(allRows, {
      delimiter: delimiter
    });
  } else {
    csvContent = Papa.unparse({
      fields: hasNameFlag ? headers : undefined,
      data: dataRows
    }, {
      delimiter: delimiter
    });
  }

  // On retourne la chaîne avec le BOM intégré au tout début si includeBOM est vrai
  return (includeBOM ? '\uFEFF' : '') + csvContent;
}

function removeAccents(str) {
  if (!str) return str || "";
  return String(str).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function exportToRW3(_series = [], _rowMustBeComplete = false, _title = "", _options = {}) {
  return buildRW3Text({
    series: _series,
    rowMustBeComplete: _rowMustBeComplete,
    title: _title,
    graphX: _options?.graphX ?? null,
    graphY: _options?.graphY ?? null,
    angleUnit: _options?.angleUnit ?? 'rad'
  });
}

async function downloadFile(_file, _type, _name, revokeDelayMs = 60000){
  const ext = String(_type || "").replace(/^\./, "");
  const extLower = ext.toLowerCase();
  const mimeTypes = {
    wav: "audio/wav",
    csv: "text/csv;charset=utf-8",
    rw3: "text/plain;charset=windows-1252",
    pw: "application/json;charset=utf-8",
    pws: "application/json;charset=utf-8",
    json: "application/json;charset=utf-8",
    svg: "image/svg+xml;charset=utf-8",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    pdf: "application/pdf",
    txt: "text/plain;charset=utf-8"
  };
  const mime = mimeTypes[extLower] || "application/octet-stream";
  const payload = (extLower === "rw3" && typeof _file === "string") ? encodeRW3Bytes(_file) : _file;
  const blob = payload instanceof Blob ? payload : new Blob([payload], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const rawName = String(_name || "fichier").trim();
  const extRegex = ext ? new RegExp(`\\.${ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') : null;
  const cleanName = extRegex ? rawName.replace(extRegex, '') : rawName;
  a.download = ext ? `${cleanName || "fichier"}.${ext}` : cleanName;
  a.click();
  const revokeTimer = setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
  if (typeof revokeTimer?.unref === 'function') {
    revokeTimer.unref();
  }
}

/*----------------------------------------------------------------------------------------------
----------------------------------------FILE DROP MANAGER---------------------------------------
----------------------------------------------------------------------------------------------*/
export class FileDropManager {
  /**
   * @param {HTMLElement} container - L'élément cible pour le glisser-déposer (ex: document.body)
   * @param {function(File): void} onDropCallback - Fonction appelée avec le fichier déposé
   */
  constructor(container, onDropCallback) {
    this.container = container;
    this.onDropCallback = onDropCallback;
    
    // Le compteur évite que le calque clignote lorsque l'on survole des éléments enfants
    this.dragCounter = 0; 

    this.createOverlay();
    this.setupEvents();
  }

  createOverlay() {
    this.overlay = document.createElement('div');
    // On retire 'is-flex' et 'is-hidden' d'ici pour éviter les conflits CSS
    this.overlay.className = 'has-background-white-ter is-flex-direction-column is-justify-content-center is-align-items-center';
    
    Object.assign(this.overlay.style, {
      position: 'fixed', // Couvre l'ensemble de la fenêtre
      top: '0',
      left: '0',
      width: '100vw',
      height: '100vh',
      zIndex: '9999',
      opacity: '0.95',
      border: '4px dashed hsl(171, 100%, 41%)',
      pointerEvents: 'none',
      display: 'none' // L'overlay est caché par défaut ici
    });

    this.overlay.innerHTML = `
      <span class="icon is-large has-text-primary"><i class="fas fa-file-import fa-3x"></i></span>
      <p class="title is-3 mt-4 has-text-primary">Déposez votre fichier ici</p>
    `;

    this.container.appendChild(this.overlay);
  }

  setupEvents() {
    this.container.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragCounter++;
      if (this.dragCounter === 1) {
        this.overlay.style.display = 'flex'; // On l'affiche au premier survol
      }
    });

    this.container.addEventListener('dragleave', (e) => {
      e.preventDefault();
      this.dragCounter--;
      if (this.dragCounter <= 0) {
        this.dragCounter = 0; // Borne minimale à zéro
        this.overlay.style.display = 'none'; // On le cache
      }
    });

    this.container.addEventListener('dragover', (e) => {
      e.preventDefault(); // Indispensable pour autoriser l'action de "drop"
    });

    this.container.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragCounter = 0;
      this.overlay.style.display = 'none'; // On le cache au dépôt

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (this.onDropCallback) {
          this.onDropCallback(file);
        }
      }
    });
  }
}

/*----------------------------------------------------------------------------------------------
----------------------------------------TOAST MANAGER-------------------------------------------
----------------------------------------------------------------------------------------------*/
export function showToast(message, type = 'is-info', duration = 4000) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const icons = {
    'is-success': 'fa-solid fa-circle-check',
    'is-warning': 'fa-solid fa-triangle-exclamation',
    'is-danger': 'fa-solid fa-circle-xmark',
    'is-info': 'fa-solid fa-circle-info',
    'is-primary': 'fa-solid fa-circle-info'
  };
  const iconClass = icons[type] || 'fa-solid fa-circle-info';

  const toast = document.createElement('div');
  toast.className = `notification ${type} is-light`;

  const iconWrapper = document.createElement('span');
  iconWrapper.className = 'icon';
  const icon = document.createElement('i');
  icon.className = iconClass;
  iconWrapper.appendChild(icon);

  const textSpan = document.createElement('span');
  textSpan.textContent = message == null ? '' : String(message);

  toast.appendChild(iconWrapper);
  toast.appendChild(textSpan);

  let timerId = null;
  // Fonction pour faire disparaître le toast en douceur
  const dismissToast = () => {
    if (!toast.parentElement) return; 
    if (timerId) clearTimeout(timerId);
    toast.style.animation = 'toastFadeOut 0.25s ease forwards'; 
    setTimeout(() => toast.remove(), 250); 
  };

  // Fermeture manuelle au clic n'importe où sur le toast
  toast.onclick = dismissToast;

  container.appendChild(toast);

  // Fermeture automatique après X secondes
  timerId = setTimeout(dismissToast, duration);
}

if (typeof window !== 'undefined') {
  window.showToast = showToast;
}



/*----------------------------------------------------------------------------------------------
-------------------------------------SECONDARY NAVBAR-------------------------------------------
----------------------------------------------------------------------------------------------*/
/**
 * Initialise automatiquement la Navbar secondaire épurée et configure l'environnement Common.
 * @param {string} title - Le titre de l'application à afficher dans la barre.
 * @param {string} basePath - Le chemin relatif vers la racine du projet (ex: "../..").
 * @returns {Common} L'instance de la classe Common configurée.
 */
function initApplets(title, basePath = "..", hasDataCallback = () => false, options = {}) {  // Créer le conteneur de la navbar s'il n'existe pas déjà et l'injecter tout en haut du body
  const isActivitiesTheme = options?.theme === 'activities';
  const showAboutButton = options?.showAboutButton !== false;
  if (isActivitiesTheme && typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.add('is-activities-theme');
  }

  let container = document.getElementById('navbar-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'navbar-container';
    // On l'insère comme tout premier élément du <body> pour qu'il soit collé en haut
    document.body.insertBefore(container, document.body.firstChild);
  }

  const nav = document.createElement('nav');
  nav.className = 'navbar has-box-shadow is-flex-shrink-0 mb-3';
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', 'main navigation');

  // Forcer la hauteur de la navbar à 56px
  nav.style.height = '56px';
  nav.style.minHeight = '56px';

  const activitiesHref = isWebEnvironment() ? `${basePath}/activites/` : `${basePath}/index.html#activites`;
  const brandHref = isActivitiesTheme ? activitiesHref : `${basePath}/index.html`;
  const activitiesDropdownItem = isActivitiesTheme
    ? `
            <a class="navbar-item is-size-5 has-text-weight-bold" href="${activitiesHref}">
              <span class="icon has-text-primary"><i class="fa-solid fa-graduation-cap"></i></span>
              <span>Activités</span>
            </a>`
    : '';

  const aboutNavbarItem = showAboutButton
    ? `
        <div class="navbar-item">
          <button type="button" class="button is-white" id="about-button" title="À propos" aria-label="À propos">
            <span class="icon"><i class="fas fa-circle-info"></i></span>
            <span class="is-hidden-mobile">À propos</span>
          </button>
        </div>`
    : '';

  nav.innerHTML = `
    <div class="navbar-brand" style="height: 100%;">
      <a href="${brandHref}" class="navbar-item is-size-4 has-text-weight-bold" style="gap:0.3rem; height: 100%;">
        <span class="is-flex has-text-primary">
          <svg width="28" height="28" viewBox="0 0 30 50" fill="currentColor" aria-hidden="true">
            <path d="M0 0v14.149746l3.6344035-5.011805H14.204818c3.314029-.0000968 6.000531 2.7278249 6.00015 6.0926599-.000475 3.364219-2.686727 6.091182-6.00015 6.091086H0V50l14.470951-19.53985c8.284355.000066 15.52935-6.818718 15.529285-15.230075C30.000301 6.818718 23.284473-.000066 15.000118 0Z"/>
          </svg>
        </span>
        <span>PhyWeb</span>
      </a>
    </div>
    <div class="navbar-menu is-active" style="box-shadow: none; background: transparent; height: 100%;">
      <div class="navbar-start" style="height: 100%;">
        <div id="navbar-dropdown" class="navbar-item has-dropdown is-boxed" style="height: 100%;">
          <a class="navbar-link has-text-primary is-size-5" style="height: 100%;" title="Changer d'application" aria-label="Changer d'application">
            <span class="icon"><i class="fa-solid fa-grip"></i></span>
          </a>
          <div class="navbar-dropdown">
            <a class="navbar-item is-size-5 has-text-weight-bold" href="${basePath}/index.html">
              <span class="icon has-text-primary"><i class="fa fa-home"></i></span>
              <span>Accueil</span>
            </a>${activitiesDropdownItem}
            <hr class="navbar-divider">
            <a class="navbar-item is-size-5 has-text-weight-bold" href="${basePath}/audio/index.html">
              <span class="is-flex has-text-primary">
                <svg width="28" height="24" viewBox="0 0 39.825478 43.453163" fill="currentColor" aria-hidden="true">
                  <path d="M18.496546 0A1.5 1.5 0 0016.996379 1.49965v4.063835A1.5 1.5 0 0015.662093 4.74183 1.5 1.5 0 0014.161927 6.241997v7.765417a1.5 1.5 0 00-1.332219-.81442A1.5 1.5 0 0011.330058 14.69316v3.780131A1.5 1.5 0 009.997323 17.659904 1.5 1.5 0 008.665104 18.48621v-.91984A1.5 1.5 0 007.164938 16.066203 1.5 1.5 0 005.832719 16.884758v-1.685685A1.5 1.5 0 004.332552 13.698906 1.5 1.5 0 002.832902 15.199073v3.143477A1.5 1.5 0 001.500167 17.529163 1.5 1.5 0 000 19.02933v5.394503a1.5 1.5 0 001.500167 1.49965 1.5 1.5 0 001.332735-.826307v3.156397a1.5 1.5 0 001.49965 1.500167 1.5 1.5 0 001.500167-1.500167v-1.685685a1.5 1.5 0 001.332219.818554 1.5 1.5 0 001.500166-1.49965v-.920357a1.5 1.5 0 001.332219.826306 1.5 1.5 0 001.332735-.826306v3.79305a1.5 1.5 0 001.49965 1.500167 1.5 1.5 0 001.332219-.814421v7.765418a1.5 1.5 0 001.500166 1.500167 1.5 1.5 0 001.334286-.848527v4.090706a1.5 1.5 0 001.500167 1.500167 1.5 1.5 0 001.500167-1.500167v-4.646228a1.5 1.5 0 001.332218.845427 1.5 1.5 0 001.500167-1.500167v-5.093746a1.5 1.5 0 001.332218.851627 1.5 1.5 0 001.500167-1.500166v-6.454387a1.5 1.5 0 001.332218.82579 1.5 1.5 0 001.332736-.826307v2.462899a1.5 1.5 0 001.49965 1.500167 1.5 1.5 0 001.332735-.831474v4.739763a1.5 1.5 0 001.49965 1.49965 1.5 1.5 0 001.500167-1.49965v-1.359607a1.5 1.5 0 001.334285.855761 1.5 1.5 0 001.500167-1.500166v-3.189987a1.5 1.5 0 001.332219.819072 1.5 1.5 0 001.500166-1.500167v-9.449552a1.5 1.5 0 00-1.500166-1.49965 1.5 1.5 0 00-1.332219.818554v-3.189986a1.5 1.5 0 00-1.500167-1.49965 1.5 1.5 0 00-1.334285.855245v-1.35754a1.5 1.5 0 00-1.500167-1.49965 1.5 1.5 0 00-1.49965 1.49965v4.720642a1.5 1.5 0 00-1.332735-.81442 1.5 1.5 0 00-1.49965 1.500166v2.449463a1.5 1.5 0 00-1.332736-.81287 1.5 1.5 0 00-1.332218.825789v-6.454386a1.5 1.5 0 00-1.500167-1.500167 1.5 1.5 0 00-1.332218.852145V6.800619a1.5 1.5 0 00-1.500167-1.500167 1.5 1.5 0 00-1.332218.845943V1.49965A1.5 1.5 0 0018.496546 0Z"/>
                </svg>
              </span>
              <span>Audio</span>
            </a>
            <a class="navbar-item is-size-5 has-text-weight-bold" href="${basePath}/tracker/index.html">
              <span class="icon has-text-primary"><i class="fa fa-crosshairs"></i></span>
              <span>Tracker</span>
            </a>
            <a class="navbar-item is-size-5 has-text-weight-bold" href="${basePath}/grapher/index.html">
              <span class="is-flex has-text-primary">
                <i class="fa-solid fa-chart-line"></i>
              </span>
              <span>Grapher</span>
            </a>
          </div>
        </div>
        <div class="navbar-item" style="height: 100%;">
          <h1 class="title is-4 mb-0" data-applet-title></h1>
        </div>
      </div>
      <div class="navbar-end is-flex is-align-items-center" style="height: 100%;">${aboutNavbarItem}
        <div class="navbar-item" id="expand-button" title="Passer en mode plein écran">
          <button class="button is-white">
            <span class="icon is-medium"><i class="fas fa-expand"></i></span>
          </button>
        </div>
        <div class="navbar-item is-hidden" id="compress-button" title="Sortir du mode plein écran">
          <button class="button is-white">
            <span class="icon is-medium"><i class="fas fa-compress"></i></span>
          </button>
        </div>
        <div class="vertical-divider m-2 window-control"></div>
        <div class="navbar-item window-control">
          <a class="button is-white" id="window-minimize-button" aria-label="Réduire la fenêtre" title="Réduire">
            <span class="icon">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><line x1="2" y1="6" x2="10" y2="6"/></svg>
            </span>
          </a>
        </div>
        <div class="navbar-item window-control is-hidden">
          <a class="button is-white" id="window-restore-button" aria-label="Restaurer la fenêtre" title="Restaurer">
            <span class="icon">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true"><rect x="2" y="3.5" width="6.5" height="6.5" rx="0.8"/><path d="M4 3.5V2.6c0-.33.27-.6.6-.6h4.8c.33 0 .6.27.6.6v4.8c0 .33-.27.6-.6.6h-.9"/></svg>
            </span>
          </a>
        </div>
        <div class="navbar-item window-control">
          <a class="button is-white" id="window-maximize-button" aria-label="Agrandir la fenêtre" title="Agrandir">
            <span class="icon">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>
            </span>
          </a>
        </div>
        <div class="navbar-item window-control mr-2">
          <a class="button is-white" id="window-close-button" aria-label="Fermer la fenêtre" title="Fermer">
            <span class="icon">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><line x1="2.5" y1="2.5" x2="9.5" y2="9.5"/><line x1="9.5" y1="2.5" x2="2.5" y2="9.5"/></svg>
            </span>
          </a>
        </div>
      </div>
    </div>
  `;

  // Définir le titre en texte brut (évite toute injection HTML)
  const titleEl = nav.querySelector('[data-applet-title]');
  if (titleEl) {
    titleEl.textContent = title == null ? '' : String(title);
  }

  // Injecter la navbar générée dans le conteneur
  container.appendChild(nav);

  // Initialiser Common
  const common = new Common(title);

  // Activer le gestionnaire de navigation (bouton fermer Electron + liens de la navbar)
  const navManager = new NavigationManager(hasDataCallback);
  (nav.querySelectorAll('a[href]') || []).forEach((link) => {
    const href = link.getAttribute('href');
    if (href) {
      navManager.addLink(link, href);
    }
  });

  // Initialiser la classe Common pour activer l'application (Boutons Electron, Logos SVGs, Dropdowns, etc.)
  return common;
}

export {Common, initApplets, aboutModal, enforceIntegerInputs, setupGlobalShortcuts, escapeHtml, isTypingElement, ModalManager, FullscreenManager, alertModal, shortcutsModal, openUpdateConfirmModal, TabManager, Serie, exportToPW, exportToCSV, exportToRW3, buildRW3Text, encodeRW3Bytes, decodeRW3Buffer, downloadFile, removeAccents};