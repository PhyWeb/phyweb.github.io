import '../helpers/setup.mjs';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import UIManager from '../../grapher/modules/ui.js';

describe('UIManager - initTools segmented mode bar behavior', () => {
  let ui;
  let mockGrapher;
  let activeModes;
  let crosshairDropdownClasses;
  let triggerListeners;
  let itemListeners;
  let navListeners;
  let docListeners;
  let crosshairDropdown;
  let crosshairTrigger;
  let navBtn;
  let toolDataBtn;
  let checkmarkContainer;

  beforeEach(() => {
    activeModes = [];
    crosshairDropdownClasses = new Set();
    triggerListeners = [];
    itemListeners = [];
    navListeners = [];
    docListeners = [];

    mockGrapher = {
      setCrosshairMode: (mode) => {
        activeModes.push(mode);
      },
      chart: null
    };

    checkmarkContainer = {
      innerHTML: ''
    };

    toolDataBtn = {
      id: 'tool-crosshair-data',
      dataset: { shortLabel: 'Donnée' },
      textContent: 'Réticule Donnée',
      querySelector: (sel) => {
        if (sel === '.tool-checkmark-container') return checkmarkContainer;
        return null;
      },
      addEventListener: (type, fn) => {
        if (type === 'click') itemListeners.push(fn);
      }
    };

    navBtn = {
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      addEventListener: (type, fn) => {
        if (type === 'click') navListeners.push(fn);
      }
    };

    crosshairTrigger = {
      addEventListener: (type, fn) => {
        if (type === 'click') triggerListeners.push(fn);
      }
    };

    crosshairDropdown = {
      classList: {
        add: (cls) => crosshairDropdownClasses.add(cls),
        remove: (cls) => crosshairDropdownClasses.delete(cls),
        toggle: (cls, force) => {
          if (force === true) {
            crosshairDropdownClasses.add(cls);
            return true;
          }
          if (force === false) {
            crosshairDropdownClasses.delete(cls);
            return false;
          }
          if (crosshairDropdownClasses.has(cls)) {
            crosshairDropdownClasses.delete(cls);
            return false;
          } else {
            crosshairDropdownClasses.add(cls);
            return true;
          }
        },
        contains: (cls) => crosshairDropdownClasses.has(cls)
      },
      querySelector: (sel) => {
        if (sel === '.dropdown-trigger') return crosshairTrigger;
        return null;
      }
    };

    const crosshairLabel = { textContent: 'Réticule' };
    const zoomButton = {
      classList: {
        remove: () => {},
        add: () => {}
      },
      setAttribute: () => {}
    };

    global.__querySelectorOverride = (sel) => {
      if (sel === '#tool-mode-navigate') return navBtn;
      if (sel === '#crosshair-tools-dropdown') return crosshairDropdown;
      if (sel === '#crosshair-tools-label') return crosshairLabel;
      if (sel === '#zoom-button') return zoomButton;
      return null;
    };

    global.__querySelectorAllOverride = (sel) => {
      if (sel === '.tool-item') return [toolDataBtn];
      return [];
    };

    // Override document.addEventListener to capture listeners
    const origAddEventListener = global.document.addEventListener;
    global.document.addEventListener = (type, fn) => {
      if (type === 'click') docListeners.push(fn);
      if (origAddEventListener) origAddEventListener(type, fn);
    };

    ui = Object.create(UIManager.prototype);
    ui.grapher = mockGrapher;
    ui.activeToolElement = null;
    ui.isZoomEnabled = false;
  });

  it('doit ouvrir le sous-menu Réticule au clic sur le déclencheur et le fermer au clic sur un outil', () => {
    ui.initTools();

    assert.equal(triggerListeners.length, 1, 'Le listener doit être attaché au dropdown-trigger');
    assert.equal(itemListeners.length, 1, 'Le listener doit être attaché aux tool items');

    // 1. Clic sur le déclencheur pour ouvrir le menu
    const mockTriggerEvent = { stopPropagation: () => {} };
    triggerListeners[0](mockTriggerEvent);
    assert.equal(crosshairDropdownClasses.has('is-active'), true, 'Le dropdown doit être ouvert');

    // 2. Clic sur l\'outil "Réticule Donnée"
    itemListeners[0]();

    // 3. Vérifications
    assert.equal(crosshairDropdownClasses.has('is-active'), false, 'Le dropdown doit être fermé après sélection');
    assert.deepEqual(activeModes, ['data'], 'Le mode data doit avoir été activé');
    assert.equal(checkmarkContainer.innerHTML, '<i class="fa-solid fa-check"></i>');

    // 4. Clic sur le bouton Naviguer revient au mode par défaut
    navListeners[0]();
    assert.deepEqual(activeModes, ['data', null], 'Le mode par défaut (null) doit être restauré');
  });

  it('doit fermer le sous-menu lors d\'un clic à l\'extérieur', () => {
    ui.initTools();

    crosshairDropdownClasses.add('is-active');
    assert.equal(crosshairDropdownClasses.has('is-active'), true);

    for (const listener of docListeners) {
      listener();
    }
    assert.equal(crosshairDropdownClasses.has('is-active'), false, 'Le dropdown doit être fermé au clic document');
  });
});

