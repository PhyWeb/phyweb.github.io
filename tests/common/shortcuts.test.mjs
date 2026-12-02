import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setupGlobalShortcuts, FullscreenManager, shortcutsModal } from '../../common/common.js';

class MockKeyboardEvent extends Event {
  constructor(type, options = {}) {
    super(type, { cancelable: true });
    this.key = options.key || '';
    this.code = options.code || '';
    this.ctrlKey = Boolean(options.ctrlKey);
    this.altKey = Boolean(options.altKey);
    this.metaKey = Boolean(options.metaKey);
    this.shiftKey = Boolean(options.shiftKey);
    this._modifiers = options.modifiers || {};
  }

  getModifierState(keyArg) {
    return Boolean(this._modifiers[keyArg]);
  }
}

describe('setupGlobalShortcuts - Gestion des raccourcis et immunité AltGr', () => {
  it('déclenche les raccourcis Ctrl classiques (Ctrl+S, Ctrl+O, Ctrl+N, Ctrl+P / Cmd+P)', () => {
    let saved = false;
    let opened = false;
    let created = false;
    let printed = 0;

    const cleanup = setupGlobalShortcuts({
      onSave: () => { saved = true; },
      onOpen: () => { opened = true; },
      onNew: () => { created = true; },
      onPrint: () => { printed++; }
    });

    try {
      const evtSave = new MockKeyboardEvent('keydown', { key: 's', ctrlKey: true });
      global.document.dispatchEvent(evtSave);
      assert.strictEqual(saved, true);
      assert.strictEqual(evtSave.defaultPrevented, true);

      const evtOpen = new MockKeyboardEvent('keydown', { key: 'o', ctrlKey: true });
      global.document.dispatchEvent(evtOpen);
      assert.strictEqual(opened, true);
      assert.strictEqual(evtOpen.defaultPrevented, true);

      const evtNew = new MockKeyboardEvent('keydown', { key: 'n', ctrlKey: true });
      global.document.dispatchEvent(evtNew);
      assert.strictEqual(created, true);
      assert.strictEqual(evtNew.defaultPrevented, true);

      const evtPrintCtrl = new MockKeyboardEvent('keydown', { key: 'p', ctrlKey: true });
      global.document.dispatchEvent(evtPrintCtrl);
      assert.strictEqual(printed, 1);
      assert.strictEqual(evtPrintCtrl.defaultPrevented, true);

      const evtPrintCmd = new MockKeyboardEvent('keydown', { key: 'P', metaKey: true });
      global.document.dispatchEvent(evtPrintCmd);
      assert.strictEqual(printed, 2);
      assert.strictEqual(evtPrintCmd.defaultPrevented, true);
    } finally {
      cleanup();
    }
  });

  it('déclenche les raccourcis Alt classiques (Alt+1, Alt+2, Alt+3)', () => {
    let tab1 = false;
    let tab2 = false;
    let tab3 = false;

    const cleanup = setupGlobalShortcuts({
      onTab1: () => { tab1 = true; },
      onTab2: () => { tab2 = true; },
      onTab3: () => { tab3 = true; }
    });

    try {
      const evt1 = new MockKeyboardEvent('keydown', { key: '1', altKey: true });
      global.document.dispatchEvent(evt1);
      assert.strictEqual(tab1, true);
      assert.strictEqual(evt1.defaultPrevented, true);

      const evt2 = new MockKeyboardEvent('keydown', { key: '2', altKey: true });
      global.document.dispatchEvent(evt2);
      assert.strictEqual(tab2, true);
      assert.strictEqual(evt2.defaultPrevented, true);

      const evt3 = new MockKeyboardEvent('keydown', { key: '3', altKey: true });
      global.document.dispatchEvent(evt3);
      assert.strictEqual(tab3, true);
      assert.strictEqual(evt3.defaultPrevented, true);
    } finally {
      cleanup();
    }
  });

  it('déclenche Alt+1/2/3 sur clavier AZERTY sans pavé numérique (Digit1/2/3) et via Numpad1/2/3', () => {
    let tab1 = 0;
    let tab2 = 0;
    let tab3 = 0;

    const cleanup = setupGlobalShortcuts({
      onTab1: () => { tab1++; },
      onTab2: () => { tab2++; },
      onTab3: () => { tab3++; }
    });

    try {
      // Rangée supérieure AZERTY sans Shift : &, é, "
      const evtAzerty1 = new MockKeyboardEvent('keydown', { key: '&', code: 'Digit1', altKey: true });
      global.document.dispatchEvent(evtAzerty1);
      assert.strictEqual(tab1, 1);
      assert.strictEqual(evtAzerty1.defaultPrevented, true);

      const evtAzerty2 = new MockKeyboardEvent('keydown', { key: 'é', code: 'Digit2', altKey: true });
      global.document.dispatchEvent(evtAzerty2);
      assert.strictEqual(tab2, 1);
      assert.strictEqual(evtAzerty2.defaultPrevented, true);

      const evtAzerty3 = new MockKeyboardEvent('keydown', { key: '"', code: 'Digit3', altKey: true });
      global.document.dispatchEvent(evtAzerty3);
      assert.strictEqual(tab3, 1);
      assert.strictEqual(evtAzerty3.defaultPrevented, true);

      // Pavé numérique
      const evtNum1 = new MockKeyboardEvent('keydown', { key: '1', code: 'Numpad1', altKey: true });
      global.document.dispatchEvent(evtNum1);
      assert.strictEqual(tab1, 2);

      const evtNum2 = new MockKeyboardEvent('keydown', { key: '2', code: 'Numpad2', altKey: true });
      global.document.dispatchEvent(evtNum2);
      assert.strictEqual(tab2, 2);

      const evtNum3 = new MockKeyboardEvent('keydown', { key: '3', code: 'Numpad3', altKey: true });
      global.document.dispatchEvent(evtNum3);
      assert.strictEqual(tab3, 2);

      // AltGr+2 (~) et AltGr+3 (#) sur AZERTY ne doivent PAS changer d'onglet
      const evtTilde = new MockKeyboardEvent('keydown', {
        key: '~',
        code: 'Digit2',
        ctrlKey: true,
        altKey: true,
        modifiers: { AltGraph: true }
      });
      global.document.dispatchEvent(evtTilde);
      assert.strictEqual(tab2, 2);
      assert.strictEqual(evtTilde.defaultPrevented, false);

      const evtHash = new MockKeyboardEvent('keydown', {
        key: '#',
        code: 'Digit3',
        ctrlKey: true,
        altKey: true,
        modifiers: { AltGraph: true }
      });
      global.document.dispatchEvent(evtHash);
      assert.strictEqual(tab3, 2);
      assert.strictEqual(evtHash.defaultPrevented, false);
    } finally {
      cleanup();
    }
  });

  it('déclenche les raccourcis Ctrl+Alt légitimes (sans AltGr)', () => {
    let debugCalled = false;
    let newCalled = false;

    setupGlobalShortcuts({
      onDebug: () => { debugCalled = true; },
      onNew: () => { newCalled = true; }
    });

    const evtDebug = new MockKeyboardEvent('keydown', {
      key: 'd',
      ctrlKey: true,
      altKey: true,
      modifiers: { AltGraph: false }
    });
    global.document.dispatchEvent(evtDebug);
    assert.strictEqual(debugCalled, true);
    assert.strictEqual(evtDebug.defaultPrevented, true);

    const evtNew = new MockKeyboardEvent('keydown', {
      key: 'n',
      ctrlKey: true,
      altKey: true,
      modifiers: { AltGraph: false }
    });
    global.document.dispatchEvent(evtNew);
    assert.strictEqual(newCalled, true);
    assert.strictEqual(evtNew.defaultPrevented, true);
  });

  it('ne déclenche PAS les raccourcis lors de l appui sur la touche AltGr (Windows)', () => {
    let debugCalled = false;
    let newCalled = false;
    let saveCalled = false;

    setupGlobalShortcuts({
      onDebug: () => { debugCalled = true; },
      onNew: () => { newCalled = true; },
      onSave: () => { saveCalled = true; }
    });

    // Sous Windows, AltGr émet ctrlKey: true et altKey: true ainsi que getModifierState('AltGraph') === true
    const evtAltGrN = new MockKeyboardEvent('keydown', {
      key: 'n',
      ctrlKey: true,
      altKey: true,
      modifiers: { AltGraph: true }
    });
    global.document.dispatchEvent(evtAltGrN);
    assert.strictEqual(newCalled, false, 'AltGr+N ne doit pas déclencher onNew');
    assert.strictEqual(evtAltGrN.defaultPrevented, false);

    const evtAltGrD = new MockKeyboardEvent('keydown', {
      key: 'd',
      ctrlKey: true,
      altKey: true,
      modifiers: { AltGraph: true }
    });
    global.document.dispatchEvent(evtAltGrD);
    assert.strictEqual(debugCalled, false, 'AltGr+D ne doit pas déclencher onDebug');
    assert.strictEqual(evtAltGrD.defaultPrevented, false);

    const evtAltGrS = new MockKeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      altKey: true,
      modifiers: { AltGraph: true }
    });
    global.document.dispatchEvent(evtAltGrS);
    assert.strictEqual(saveCalled, false, 'AltGr+S ne doit pas déclencher onSave');
    assert.strictEqual(evtAltGrS.defaultPrevented, false);
  });

  it('déclenche onSettings sur Ctrl+, et Cmd+,', () => {
    let settingsCount = 0;
    const cleanup = setupGlobalShortcuts({
      onSettings: () => { settingsCount++; }
    });

    try {
      const evtCtrl = new MockKeyboardEvent('keydown', { key: ',', ctrlKey: true });
      global.document.dispatchEvent(evtCtrl);
      assert.strictEqual(settingsCount, 1);
      assert.strictEqual(evtCtrl.defaultPrevented, true);

      const evtCmd = new MockKeyboardEvent('keydown', { key: ',', metaKey: true });
      global.document.dispatchEvent(evtCmd);
      assert.strictEqual(settingsCount, 2);
      assert.strictEqual(evtCmd.defaultPrevented, true);
    } finally {
      cleanup();
    }
  });
});

describe('FullscreenManager - Raccourci F11 en mode Web', () => {
  it('bascule le plein écran sur F11 et ignore F11 avec modificateurs', () => {
    const prevElectronAPI = global.window.electronAPI;
    const prevDocEl = global.document.documentElement;
    const prevExit = global.document.exitFullscreen;
    const prevFullscreenEl = global.document.fullscreenElement;

    let requestCalls = 0;
    let exitCalls = 0;

    global.window.electronAPI = undefined;
    global.document.fullscreenElement = null;
    global.document.documentElement = {
      addEventListener: () => {},
      requestFullscreen: () => {
        requestCalls++;
        global.document.fullscreenElement = global.document.documentElement;
        return Promise.resolve();
      }
    };
    global.document.exitFullscreen = () => {
      exitCalls++;
      global.document.fullscreenElement = null;
      return Promise.resolve();
    };

    const expandBtn = { addEventListener: () => {}, classList: { add: () => {}, remove: () => {} } };
    const compressBtn = { addEventListener: () => {}, classList: { add: () => {}, remove: () => {} } };
    const manager = new FullscreenManager(expandBtn, compressBtn);

    try {
      // F11 -> entrer en plein écran
      const evtEnter = new MockKeyboardEvent('keydown', { key: 'F11' });
      global.document.dispatchEvent(evtEnter);
      assert.strictEqual(requestCalls, 1);
      assert.strictEqual(exitCalls, 0);
      assert.strictEqual(evtEnter.defaultPrevented, true);

      // F11 -> quitter le plein écran
      const evtExit = new MockKeyboardEvent('keydown', { key: 'F11' });
      global.document.dispatchEvent(evtExit);
      assert.strictEqual(requestCalls, 1);
      assert.strictEqual(exitCalls, 1);
      assert.strictEqual(evtExit.defaultPrevented, true);

      // Ctrl+F11 -> ignoré
      const evtMod = new MockKeyboardEvent('keydown', { key: 'F11', ctrlKey: true });
      global.document.dispatchEvent(evtMod);
      assert.strictEqual(requestCalls, 1);
      assert.strictEqual(exitCalls, 1);
      assert.strictEqual(evtMod.defaultPrevented, false);
    } finally {
      manager.destroy();
      global.window.electronAPI = prevElectronAPI;
      global.document.documentElement = prevDocEl;
      global.document.exitFullscreen = prevExit;
      global.document.fullscreenElement = prevFullscreenEl;
    }
  });
});

describe('Aide raccourcis clavier (onHelp ? / F1 et shortcutsModal)', () => {
  it('déclenche onHelp sur F1 et ? (y compris avec Maj sur AZERTY) mais pas en cours de saisie ni quand une modale est ouverte', () => {
    let helpCount = 0;
    const cleanup = setupGlobalShortcuts({
      onHelp: () => { helpCount++; }
    });

    const prevActiveElement = global.document.activeElement;
    const prevQSA = global.document.querySelectorAll;

    try {
      global.document.querySelectorAll = () => [];
      global.document.activeElement = { tagName: 'BODY', closest: () => null };

      // F1
      const evtF1 = new MockKeyboardEvent('keydown', { key: 'F1' });
      global.document.dispatchEvent(evtF1);
      assert.strictEqual(helpCount, 1);
      assert.strictEqual(evtF1.defaultPrevented, true);

      // ? (avec Shift comme sur AZERTY)
      const evtQ = new MockKeyboardEvent('keydown', { key: '?', shiftKey: true });
      global.document.dispatchEvent(evtQ);
      assert.strictEqual(helpCount, 2);
      assert.strictEqual(evtQ.defaultPrevented, true);

      // ? dans un champ INPUT -> ignoré
      global.document.activeElement = { tagName: 'INPUT', closest: () => null };
      const evtInput = new MockKeyboardEvent('keydown', { key: '?', shiftKey: true });
      global.document.dispatchEvent(evtInput);
      assert.strictEqual(helpCount, 2);
      assert.strictEqual(evtInput.defaultPrevented, false);

      // ? dans CodeMirror / Handsontable -> ignoré
      global.document.activeElement = { tagName: 'DIV', closest: (sel) => sel.includes('.CodeMirror') ? {} : null };
      const evtCM = new MockKeyboardEvent('keydown', { key: '?', shiftKey: true });
      global.document.dispatchEvent(evtCM);
      assert.strictEqual(helpCount, 2);

      // Modale déjà active -> F1 et ? ignorés
      global.document.activeElement = { tagName: 'BODY', closest: () => null };
      global.document.querySelectorAll = (sel) => sel === '.modal'
        ? [{ classList: { contains: (c) => c === 'is-active' } }]
        : [];
      const evtModalF1 = new MockKeyboardEvent('keydown', { key: 'F1' });
      global.document.dispatchEvent(evtModalF1);
      const evtModalQ = new MockKeyboardEvent('keydown', { key: '?', shiftKey: true });
      global.document.dispatchEvent(evtModalQ);
      assert.strictEqual(helpCount, 2);
    } finally {
      cleanup();
      global.document.activeElement = prevActiveElement;
      global.document.querySelectorAll = prevQSA;
    }
  });

  it('shortcutsModal crée une modale dynamique avec sections et touches formatées', () => {
    const created = [];
    global.__createElementOverride = (tag) => {
      const classes = new Set();
      const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        innerHTML: '',
        style: {},
        dataset: {},
        children: [],
        set className(val) {
          classes.clear();
          String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
        },
        get className() {
          return Array.from(classes).join(' ');
        },
        classList: {
          add: (...c) => c.forEach(x => classes.add(x)),
          remove: (...c) => c.forEach(x => classes.delete(x)),
          contains: (c) => classes.has(c)
        },
        addEventListener: () => {},
        setAttribute: () => {},
        appendChild: (child) => { el.children.push(child); return child; },
        remove: () => {}
      };
      created.push(el);
      return el;
    };

    let modal;
    try {
      modal = shortcutsModal({
        app: 'Grapher',
        sections: [
          {
            title: 'Fichier',
            items: [
              { label: 'Sauvegarder', keys: 'Ctrl+S' },
              { label: 'Aide', keys: ['?', 'F1'] }
            ]
          }
        ],
        tips: ['Astuce test']
      });

      assert.ok(modal);
      assert.strictEqual(modal.id, 'shortcuts-modal');
      assert.strictEqual(modal.classList.contains('is-active'), true);
      const bodyEl = created.find(el => el.classList.contains('modal-card-body'));
      assert.ok(bodyEl);
      assert.ok(bodyEl.innerHTML.includes('Sauvegarder'));
      assert.ok(bodyEl.innerHTML.includes('<kbd>?</kbd>'));
      assert.ok(bodyEl.innerHTML.includes('<kbd>F1</kbd>'));
      assert.ok(bodyEl.innerHTML.includes('Astuce test'));
    } finally {
      modal?.remove?.();
      global.__createElementOverride = null;
    }
  });

  it('bloque tous les raccourcis globaux (Ctrl+S/O/N/P/,, Alt+1/2/3, Ctrl+Alt+N/D) lorsqu une modale est active', () => {
    const prevQSA = global.document.querySelectorAll;
    let triggered = 0;
    const inc = () => { triggered++; };

    const cleanup = setupGlobalShortcuts({
      onSave: inc,
      onOpen: inc,
      onNew: inc,
      onPrint: inc,
      onSettings: inc,
      onTab1: inc,
      onTab2: inc,
      onTab3: inc,
      onDebug: inc,
      onEscape: inc
    });

    try {
      global.document.querySelectorAll = (sel) => sel === '.modal'
        ? [{ classList: { contains: (c) => c === 'is-active' } }]
        : [];

      const events = [
        new MockKeyboardEvent('keydown', { key: 's', ctrlKey: true }),
        new MockKeyboardEvent('keydown', { key: 'o', ctrlKey: true }),
        new MockKeyboardEvent('keydown', { key: 'n', ctrlKey: true }),
        new MockKeyboardEvent('keydown', { key: 'p', ctrlKey: true }),
        new MockKeyboardEvent('keydown', { key: ',', ctrlKey: true }),
        new MockKeyboardEvent('keydown', { key: '1', code: 'Digit1', altKey: true }),
        new MockKeyboardEvent('keydown', { key: '2', code: 'Digit2', altKey: true }),
        new MockKeyboardEvent('keydown', { key: '3', code: 'Digit3', altKey: true }),
        new MockKeyboardEvent('keydown', { key: 'n', ctrlKey: true, altKey: true }),
        new MockKeyboardEvent('keydown', { key: 'd', ctrlKey: true, altKey: true }),
        new MockKeyboardEvent('keydown', { key: 'Escape' })
      ];

      for (const evt of events) {
        global.document.dispatchEvent(evt);
        assert.strictEqual(evt.defaultPrevented, false);
      }
      assert.strictEqual(triggered, 0, 'Aucun raccourci global ne doit se déclencher derrière une modale active');
    } finally {
      cleanup();
      global.document.querySelectorAll = prevQSA;
    }
  });
});

