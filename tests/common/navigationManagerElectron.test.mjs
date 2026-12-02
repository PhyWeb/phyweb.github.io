import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NavigationManager } from '../../common/common.js';

describe('NavigationManager - Fermeture et navigation sous Electron', () => {
  let windowListeners;
  let originalAddEventListener;
  let originalElectronAPI;
  let originalLocation;
  let closeCalled;
  let onCloseRequestedCb;

  beforeEach(() => {
    windowListeners = {};
    closeCalled = 0;
    onCloseRequestedCb = null;

    originalAddEventListener = global.window.addEventListener;
    originalElectronAPI = global.window.electronAPI;
    originalLocation = global.window.location;

    global.window.addEventListener = (type, listener) => {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(listener);
    };

    global.window.location = { hostname: '', href: 'file:///app/index.html' };

    global.__querySelectorOverride = (selector) => {
      if (selector === '#window-close-button') {
        return { addEventListener: () => {} };
      }
      return null;
    };

    global.window.electronAPI = {
      close: () => { closeCalled++; },
      onCloseRequested: (cb) => { onCloseRequestedCb = cb; }
    };
  });

  afterEach(() => {
    global.window.addEventListener = originalAddEventListener;
    global.window.electronAPI = originalElectronAPI;
    global.window.location = originalLocation;
    global.__querySelectorOverride = null;
  });

  it('ne doit PAS enregistrer beforeunload sous Electron (évite le gel silencieux sur Alt+F4)', () => {
    new NavigationManager(() => true);

    const beforeUnloadListeners = windowListeners.beforeunload || [];
    assert.strictEqual(beforeUnloadListeners.length, 0);
  });

  it('doit enregistrer beforeunload en mode Web hors localhost', () => {
    delete global.window.electronAPI;
    global.window.location = { hostname: 'phyweb.fr', href: 'https://phyweb.fr/' };

    new NavigationManager(() => true);

    const beforeUnloadListeners = windowListeners.beforeunload || [];
    assert.strictEqual(beforeUnloadListeners.length, 1);
  });

  it('doit fermer immédiatement sur onCloseRequested quand il n y a pas de données non sauvegardées', () => {
    new NavigationManager(() => false);

    assert.strictEqual(typeof onCloseRequestedCb, 'function');
    onCloseRequestedCb();

    assert.strictEqual(closeCalled, 1);
  });

  it('doit demander confirmation sur onCloseRequested quand des données ne sont pas sauvegardées', () => {
    const nav = new NavigationManager(() => true);
    let modalConfig = null;
    nav.alertModal = (cfg) => { modalConfig = cfg; };

    assert.strictEqual(typeof onCloseRequestedCb, 'function');
    onCloseRequestedCb();

    assert.strictEqual(closeCalled, 0, 'Ne doit pas fermer avant confirmation');
    assert.ok(modalConfig, 'Doit afficher une modale de confirmation');
    assert.strictEqual(modalConfig.id, 'quit-confirmation-modal');

    // Simule le clic sur "Quitter"
    modalConfig.confirm.cb();
    assert.strictEqual(closeCalled, 1, 'Doit fermer après confirmation');
  });

  it('ne doit pas planter si #window-close-button est absent du DOM sous Electron', () => {
    global.__querySelectorOverride = () => null;
    assert.doesNotThrow(() => new NavigationManager(() => false));
  });
});
