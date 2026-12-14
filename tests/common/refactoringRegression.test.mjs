import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { escapeHtml, isTypingElement, Common } from '../../common/common.js';
import { drawLineOnContext, createDeferredTextRenderer, createCanvasExporter } from '../../common/canvasUtils.js';
import { BaseDiagramStore } from '../../common/diagram/BaseDiagramStore.js';
import { createContextMenuHelper, bindDiagramKeyboardAndWheel } from '../../common/diagram/interactionsShell.js';
import { createAlignDistributeHelpers, injectDiagramSvgStyles } from '../../common/diagram/editorBootstrap.js';
import { createSharedExportModalController } from '../../common/diagram/exportModal.js';
import { createSharedTemplatesModalController } from '../../common/diagram/templatesModal.js';
import { renderSingleSelectionActionsHTML, bindSingleSelectionActions } from '../../common/diagram/uiHelpers.js';
import Fourier from '../../audio/modules/fourier.js';
import { PhyAudio } from '../../audio/modules/audio.js';
import { POINT_COLORS } from '../../tracker/modules/measurement.js';
import {
  SUPPORTED_MODEL_TYPES,
  getModelParamCount,
  getModelName,
  getModelEquationString,
  getModelFunction
} from '../../grapher/modules/models/modelDefinitions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

describe('Intégrité des ressources HTML et Service Worker (Lots 1 à 3)', () => {
  const htmlFiles = [
    'index.html',
    'grapher/index.html',
    'tracker/index.html',
    'audio/index.html',
    'applets/chromatographie/index.html',
    'applets/optique/index.html',
    'applets/spectres/index.html',
    'applets/electricite/index.html',
    'applets/schemas/index.html',
    'applets/force/index.html',
    'applets/tableau/index.html'
  ];

  it('tous les <link href> et <script src> locaux des pages HTML pointent vers des fichiers existants', () => {
    const missing = [];
    for (const relHtml of htmlFiles) {
      const absHtml = path.join(rootDir, relHtml);
      const htmlDir = path.dirname(absHtml);
      const content = fs.readFileSync(absHtml, 'utf8');
      const matches = content.matchAll(/(?:href|src)=["']([^"']+)["']/g);
      for (const m of matches) {
        const ref = m[1].trim();
        if (!ref || ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('#') || ref.startsWith('data:') || ref.startsWith('mailto:')) {
          continue;
        }
        const cleanRef = ref.split('?')[0].split('#')[0];
        if (!cleanRef || cleanRef.endsWith('/')) continue;
        const resolved = path.resolve(htmlDir, cleanRef);
        if (!fs.existsSync(resolved)) {
          missing.push(`${relHtml} -> ${ref}`);
        }
      }
    }
    assert.deepEqual(missing, [], `Ressources introuvables : ${missing.join(', ')}`);
  });

  it('tous les fichiers de CORE_ASSETS dans sw.js existent sur le disque', () => {
    const swContent = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
    const blockMatch = swContent.match(/const CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(blockMatch, 'CORE_ASSETS introuvable dans sw.js');
    const missing = [];
    for (const m of blockMatch[1].matchAll(/['"]([^'"]+)['"]/g)) {
      const asset = m[1];
      if (asset === './' || asset.endsWith('/')) continue;
      const resolved = path.resolve(rootDir, asset);
      if (!fs.existsSync(resolved)) {
        missing.push(asset);
      }
    }
    assert.deepEqual(missing, [], `Assets sw.js manquants : ${missing.join(', ')}`);
  });

  it('chromatographie et optique exposent bien leurs handlers onclick sur window dans un script module', () => {
    const chromato = fs.readFileSync(path.join(rootDir, 'applets/chromatographie/index.html'), 'utf8');
    assert.match(chromato, /canvasApplet\.css/);
    assert.match(chromato, /canvasUtils\.js/);
    assert.match(chromato, /Object\.assign\(window,\s*\{\s*copyToClipboard,\s*copyEmptyGrid,\s*downloadImage,\s*downloadEmptyGrid,\s*resetApplet\s*\}\)/);

    const optique = fs.readFileSync(path.join(rootDir, 'applets/optique/index.html'), 'utf8');
    assert.match(optique, /canvasApplet\.css/);
    assert.match(optique, /canvasUtils\.js/);
    assert.match(optique, /Object\.assign\(window,\s*\{\s*copyToClipboard,\s*downloadImage,\s*downloadEmptyGrid,\s*resetApplet\s*\}\)/);
  });
});

describe('common/common.js — Helpers exportés (Lot 2)', () => {
  it('escapeHtml échappe tous les caractères HTML critiques', () => {
    assert.equal(escapeHtml(`<script>"a" & 'b'</script>`), '&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
    assert.equal(escapeHtml(0), '0');
  });

  it('isTypingElement détecte inputs, textarea, select, contentEditable et Handsontable/CodeMirror', () => {
    assert.equal(isTypingElement(null), false);
    assert.equal(isTypingElement({ tagName: 'DIV' }), false);
    assert.equal(isTypingElement({ tagName: 'INPUT' }), true);
    assert.equal(isTypingElement({ tagName: 'TEXTAREA' }), true);
    assert.equal(isTypingElement({ tagName: 'SELECT' }), true);
    assert.equal(isTypingElement({ tagName: 'DIV', isContentEditable: true }), true);
    assert.equal(isTypingElement({ tagName: 'DIV', closest: (sel) => sel.includes('.CodeMirror') ? {} : null }), true);
  });

  it('Common.navbarSetup gère #menu-dropdown-toggle et ferme #navbar-dropdown mutuellement', () => {
    const makeEl = () => {
      const classes = new Set();
      const listeners = {};
      return {
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          contains: (c) => classes.has(c),
          toggle: (c) => (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true))
        },
        addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
        click: () => (listeners.click || []).forEach(fn => fn({ stopPropagation: () => {} }))
      };
    };

    const navbarDropdown = makeEl();
    const menuDropdown = makeEl();
    const menuToggle = makeEl();
    const docListeners = {};

    const origQS = document.querySelector;
    const origDocAdd = document.addEventListener;
    try {
      document.querySelector = (sel) => ({
        '#navbar-dropdown': navbarDropdown,
        '#menu-dropdown-container': menuDropdown,
        '#menu-dropdown-toggle': menuToggle
      })[sel] || null;
      document.addEventListener = (ev, fn) => { (docListeners[ev] ||= []).push(fn); };

      const instance = Object.create(Common.prototype);
      instance.app = 'Test';
      instance.navbarSetup();

      navbarDropdown.click();
      assert.equal(navbarDropdown.classList.contains('is-active'), true);
      assert.equal(menuDropdown.classList.contains('is-active'), false);

      menuToggle.click();
      assert.equal(menuDropdown.classList.contains('is-active'), true);
      assert.equal(navbarDropdown.classList.contains('is-active'), false);

      (docListeners.click || []).forEach(fn => fn());
      assert.equal(menuDropdown.classList.contains('is-active'), false);
      assert.equal(navbarDropdown.classList.contains('is-active'), false);
    } finally {
      document.querySelector = origQS;
      document.addEventListener = origDocAdd;
    }
  });
});

describe('common/canvasUtils.js — Utilitaires Canvas HD (Lot 2)', () => {
  it('drawLineOnContext trace une ligne et réinitialise le dash', () => {
    const calls = [];
    const ctx = {
      beginPath: () => calls.push('beginPath'),
      setLineDash: (d) => calls.push(['dash', d]),
      moveTo: (x, y) => calls.push(['move', x, y]),
      lineTo: (x, y) => calls.push(['line', x, y]),
      stroke: () => calls.push('stroke')
    };
    drawLineOnContext(ctx, 1, 2, 10, 20, '#ff0000', 2, [4, 2]);
    assert.equal(ctx.strokeStyle, '#ff0000');
    assert.equal(ctx.lineWidth, 2);
    assert.deepEqual(calls[calls.length - 1], ['dash', []]);
  });

  it('createDeferredTextRenderer diffère les textes avec halo et vide la file après flush', () => {
    const strokes = [];
    const fills = [];
    const ctx = {
      strokeText: (t, x, y) => strokes.push([t, x, y]),
      fillText: (t, x, y) => fills.push([t, x, y])
    };
    const { drawText, flushTexts } = createDeferredTextRenderer(ctx);
    drawText('A', 10, 20);
    drawText('B', 30, 40, 'red', '12px sans-serif', 'left', 'top', false);
    assert.equal(fills.length, 0);
    flushTexts();
    assert.deepEqual(strokes, [['A', 10, 20]]);
    assert.deepEqual(fills, [['A', 10, 20], ['B', 30, 40]]);
    flushTexts();
    assert.equal(fills.length, 2);
  });

  it('createCanvasExporter restaure currentScale et isExportingHD même en cas d’erreur', () => {
    let scale = 1;
    let exportingHD = false;
    let emptyGrid = false;
    let prepareCount = 0;
    let afterEmptyCount = 0;
    const notifications = [];

    const exporter = createCanvasExporter({
      canvas: { toDataURL: () => 'data:image/png;base64,AAA' },
      getScale: () => scale,
      setScale: (s) => { scale = s; },
      exportScale: 3,
      prepareRender: () => { prepareCount++; },
      renderAfterEmpty: () => { afterEmptyCount++; },
      setEmptyGrid: (v) => { emptyGrid = v; },
      setExportingHD: (v) => { exportingHD = v; },
      notify: (msg, type) => notifications.push([msg, type])
    });

    assert.throws(() => {
      exporter.withHDExport(() => {
        assert.equal(scale, 3);
        assert.equal(exportingHD, true);
        throw new Error('boom');
      });
    }, /boom/);

    assert.equal(scale, 1);
    assert.equal(exportingHD, false);
    assert.equal(prepareCount, 2);

    // Sans ClipboardItem en Node, copyEmptyGrid notifie proprement et réinitialise emptyGrid
    exporter.copyEmptyGrid();
    assert.equal(emptyGrid, false);
    assert.equal(afterEmptyCount, 1);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0][1], 'is-warning');
  });
});

describe('common/diagram — Store, UI, Bootstrap & Modales (Lot 3)', () => {
  it('BaseDiagramStore gère deleteSelected({ beforeDelete }), clearAll(preserveOnClear), resetNew, exportJSON et BOM', () => {
    const store = new BaseDiagramStore({
      createInitialScene: () => ({ title: '', settings: { theme: 'pedago' }, items: [] }),
      collectionMap: { item: 'items' },
      appName: 'TestApp',
      preserveOnClear: ['title', 'settings']
    });
    store.scene.title = 'Mon schéma';
    store.scene.settings.theme = 'bw';
    store.scene.items.push({ id: 'a', locked: false }, { id: 'b', locked: true });
    store.setSelection([{ kind: 'item', id: 'a' }, { kind: 'item', id: 'b' }]);

    let hookSaw = null;
    assert.equal(store.deleteSelected(false, { beforeDelete: (del) => { hookSaw = del.map(d => d.id); } }), true);
    assert.deepEqual(hookSaw, ['a']);
    assert.deepEqual(store.scene.items.map(i => i.id), ['b']);

    assert.equal(store.clearAll(), true);
    assert.equal(store.scene.title, 'Mon schéma');
    assert.equal(store.scene.settings.theme, 'bw');
    assert.equal(store.scene.items.length, 0);

    const json = store.exportJSON();
    const parsed = store._parseDiagramJSON('\uFEFF' + json);
    assert.equal(parsed.app, 'TestApp');
    assert.equal(parsed.title, 'Mon schéma');

    store.resetNew();
    assert.equal(store.scene.title, '');
    assert.equal(store.undoStack.length, 0);
  });

  it('renderSingleSelectionActionsHTML et bindSingleSelectionActions câblent Dupliquer/Verrouiller/Supprimer', () => {
    const htmlUnlocked = renderSingleSelectionActionsHTML(false);
    assert.match(htmlUnlocked, /id="btnDupEl"/);
    assert.match(htmlUnlocked, /id="btnLockEl"/);
    assert.doesNotMatch(htmlUnlocked, /id="btnDelEl"[^>]*disabled/);

    const htmlLocked = renderSingleSelectionActionsHTML(true);
    assert.match(htmlLocked, /id="btnDelEl"[^>]*disabled/);

    const calls = [];
    const btns = {};
    for (const id of ['#btnDupEl', '#btnLockEl', '#btnDelEl']) {
      btns[id] = {
        addEventListener: (ev, fn) => { btns[id]._fn = fn; }
      };
    }
    const container = { querySelector: (sel) => btns[sel] || null };
    bindSingleSelectionActions(container, {
      store: {
        duplicateSelected: () => calls.push('dup'),
        toggleLockSelected: () => calls.push('lock'),
        deleteSelected: () => calls.push('del')
      },
      ctx: { renderScene: () => calls.push('scene') },
      renderInspector: () => calls.push('insp')
    });
    btns['#btnDupEl']._fn();
    btns['#btnLockEl']._fn();
    btns['#btnDelEl']._fn();
    assert.deepEqual(calls, ['dup', 'scene', 'insp', 'lock', 'scene', 'insp', 'del', 'scene', 'insp']);
  });

  it('createAlignDistributeHelpers aligne et distribue les éléments déverrouillés', () => {
    const items = [
      { id: '1', x: 0, y: 10, locked: false },
      { id: '2', x: 50, y: 20, locked: false },
      { id: '3', x: 200, y: 30, locked: false }
    ];
    let rendered = 0;
    const store = {
      getSelectedElements: () => items.map(el => ({ kind: 'item', id: el.id, el })),
      pushHistory: () => {}
    };
    const { alignSelectedElements, distributeSelectedElements } = createAlignDistributeHelpers({
      store,
      getElementWorldBounds: (_k, el) => ({ minX: el.x, minY: el.y, maxX: el.x + 20, maxY: el.y + 20 }),
      moveElementByDelta: (_k, el, dx, dy) => { el.x += dx; el.y += dy; },
      renderScene: () => { rendered++; }
    });

    alignSelectedElements('left');
    assert.deepEqual(items.map(i => i.x), [0, 0, 0]);
    assert.equal(rendered, 1);

    items[1].x = 30;
    items[2].x = 200;
    distributeSelectedElements('horizontal');
    assert.equal(items[1].x, 100);
    assert.equal(rendered, 2);
  });

  it('injectDiagramSvgStyles et modales injectées fonctionnent sans erreur', () => {
    const inserted = [];
    const svgEl = { firstChild: null, insertBefore: (el) => inserted.push(el) };
    const origCreateNS = document.createElementNS;
    const origGetById = document.getElementById;
    try {
      document.createElementNS = (_ns, tag) => ({ tagName: tag, textContent: '' });
      document.getElementById = () => null;
      injectDiagramSvgStyles(svgEl, '.foo { stroke: black; }', {});
      assert.equal(inserted.length, 1);
      assert.match(inserted[0].textContent, /\.foo/);

      // Contrôleurs modales retournent un objet valide même sans DOM de modale
      const expCtrl = createSharedExportModalController({ store: {}, editor: {}, notify: () => {} }, {});
      assert.equal(typeof expCtrl.openExportModal, 'function');
      const tplCtrl = createSharedTemplatesModalController({ store: {}, notify: () => {} }, { templates: [] });
      assert.equal(typeof tplCtrl.openTemplatesModal, 'function');
    } finally {
      document.createElementNS = origCreateNS;
      document.getElementById = origGetById;
    }
  });

  it('interactionsShell expose createContextMenuHelper et bindDiagramKeyboardAndWheel', () => {
    const winListeners = {};
    const origWinAdd = window.addEventListener;
    try {
      window.addEventListener = (ev, fn) => { (winListeners[ev] ||= []).push(fn); };
      let blurred = false;
      const helper = createContextMenuHelper({ onBlur: () => { blurred = true; } });
      assert.equal(typeof helper.openContextMenu, 'function');
      assert.equal(typeof helper.closeContextMenu, 'function');
      assert.equal(typeof bindDiagramKeyboardAndWheel, 'function');
      (winListeners.blur || []).forEach(fn => fn());
      assert.equal(blurred, true);
    } finally {
      window.addEventListener = origWinAdd;
    }
  });
});

describe('Modules factorisés du Lot 4 (Grapher, Audio, Tracker)', () => {
  it('MODEL_REGISTRY couvre tous les types supportés avec paramètres, nom, équation et fonction valides', () => {
    for (const type of SUPPORTED_MODEL_TYPES) {
      const n = getModelParamCount(type);
      assert.ok(n >= 1 && n <= 5, `Paramètres invalides pour ${type}`);
      assert.notEqual(getModelName(type), 'Modèle inconnu');
      const params = Array.from({ length: n }, (_, i) => ({ name: String.fromCharCode(97 + i) }));
      const eq = getModelEquationString(type, 'x', 'y', params);
      assert.ok(eq.includes('y ='), `Équation invalide pour ${type}: ${eq}`);
      const fn = getModelFunction(type);
      assert.ok(Number.isFinite(fn(new Array(n).fill(1), 2)), `Évaluation NaN pour ${type}`);
    }
  });

  it('Fourier.nayuki.transformRadix2 gère plusieurs tailles puissances de 2 via le cache', () => {
    const f = new Fourier(8);
    // Taille égale à this.n (8)
    const r8 = [1, 0, 0, 0, 0, 0, 0, 0];
    const i8 = [0, 0, 0, 0, 0, 0, 0, 0];
    f.nayuki.transformRadix2(r8, i8);
    for (let k = 0; k < 8; k++) assert.ok(Math.abs(r8[k] - 1) < 1e-5);

    // Taille différente de this.n (16) -> passe par getCachedNayuki(16)
    const r16 = new Array(16).fill(0);
    r16[0] = 1;
    const i16 = new Array(16).fill(0);
    f.nayuki.transformRadix2(r16, i16);
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(r16[k] - 1) < 1e-5);
  });

  it('PhyAudio._writeWavHeader génère un en-tête RIFF/WAVE identique pour generateWavFile et bufferToWave', () => {
    const audio = new PhyAudio();
    const buf1 = audio.generateWavFile(new Int16Array([0, 16384, -16384, 0]), 44100);
    const v1 = new DataView(buf1);
    assert.equal(buf1.byteLength, 44 + 8);
    assert.equal(v1.getUint32(0, true), 0x46464952); // RIFF
    assert.equal(v1.getUint32(8, true), 0x45564157); // WAVE
    assert.equal(v1.getUint32(24, true), 44100);
    assert.equal(v1.getUint32(40, true), 8);

    const mockAudioBuffer = {
      numberOfChannels: 1,
      sampleRate: 44100,
      getChannelData: () => new Float32Array([0, 0.5, -0.5, 0])
    };
    const buf2 = audio.bufferToWave(mockAudioBuffer, 4);
    assert.equal(buf2.byteLength, 44 + 8);
    // En-tête 44 octets strictement identique
    assert.deepEqual(new Uint8Array(buf1, 0, 44), new Uint8Array(buf2, 0, 44));
  });

  it('POINT_COLORS est exporté par tracker/modules/measurement.js avec 10 couleurs hex', () => {
    assert.equal(POINT_COLORS.length, 10);
    for (const c of POINT_COLORS) assert.match(c, /^#[0-9a-f]{6}$/i);
  });
});
