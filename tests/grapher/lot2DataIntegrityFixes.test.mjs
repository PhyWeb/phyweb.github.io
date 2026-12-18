import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import Data, { Model } from '../../grapher/modules/data.js';
import { Spreadsheet } from '../../grapher/modules/spreadsheet.js';
import { replaceVariablesInExpression } from '../../grapher/modules/io/formulaUtils.js';
import { parseRW3Buffer } from '../../grapher/modules/io/rw3Codec.js';
import { restorePWState } from '../../grapher/modules/io/pwCodec.js';
import IOManager from '../../grapher/modules/ioManager.js';
import SessionUI from '../../grapher/modules/ui/sessionUI.js';
import ExchangeManager from '../../common/modules/ExchangeManager.js';
import { makeRegressiBinaryBuffer } from '../helpers/rw3Fixtures.mjs';

function createPWTestApp() {
  const data = new Data({ significantDigits: 4 });
  return {
    data,
    calculation: { angleUnit: 'rad' },
    editor: { value: '', getValue() { return this.value; }, setValue(v) { this.value = v; } },
    spreadsheet: { focusFirstCell: () => {}, update: () => {} },
    grapher: {
      currentXCurve: null,
      addModelSeries: () => {},
      updateModelVisibility: () => {},
      resetZoom: () => {},
      updateChart: () => {},
      setXCurve(title) { this.currentXCurve = title; },
      setVisibilityFromList: () => {},
      reorderLegendByVisibility: () => {},
      drawAnnotations: () => {},
      chart: { redraw: () => {} }
    },
    uiManager: {
      createModelPanel: () => {},
      updateCalculationUI: () => {},
      updateSortUI: () => {},
      updateXAxisSelector: () => {},
      updateRecalculateButtonVisibility: () => {},
      updateModelToolVisibility: () => {},
      updateClearAnnotationsButtonVisibility: () => {},
      updateAllModelPanelVisibilityIcons: () => {},
      updateAngleUnitUI: () => {},
      resetZoomUI: () => {}
    }
  };
}

describe('Lot 2 — Intégrité des données & fichiers', () => {
  describe('E10 : Spreadsheet pagination & minSpareRows', () => {
    it('désactive minSpareRows sur une page non finale et ignore les éditions hors page', () => {
      const data = new Data({ significantDigits: 4 });
      const x = data.addCurve('x', 'm');
      for (let i = 0; i < 15; i++) x.push(i);

      let lastSettings = null;
      const sheet = new Spreadsheet(data, () => {});
      sheet.pageSize = 10;
      sheet.currentPage = 0;
      sheet.hot = {
        getColHeader: () => [],
        getSettings: () => ({ columns: [] }),
        loadData: () => {},
        updateSettings: (s) => { lastSettings = s; },
        setDataAtCell: () => {},
        getData: () => []
      };

      // Page 1 sur 2 : minSpareRows doit valoir 0
      sheet.update();
      assert.equal(lastSettings.minSpareRows, 0);

      // Édition sur visualRow = pageSize (ligne vierge fictive) : ne doit pas écraser x[10]
      sheet.handleAfterChange([[10, 0, null, 999]], 'edit');
      assert.equal(x[10], 10);

      // Page 2 sur 2 : minSpareRows doit redevenir 1
      sheet.currentPage = 1;
      sheet.update();
      assert.equal(lastSettings.minSpareRows, 1);
    });
  });

  describe('E11 : SessionUI.markAsSaved() réservé au format .pw', () => {
    it('ne marque pas la session sauvegardée après un export .csv ou .rw3', () => {
      const listeners = {};
      const makeEl = (extra = {}) => ({
        value: '',
        checked: false,
        disabled: false,
        classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
        addEventListener: (ev, fn) => { listeners[`${extra.id}:${ev}`] = fn; },
        ...extra
      });

      const fileNameInput = makeEl({ id: 'file-name-input', value: 'tp1' });
      const csvBtn = makeEl({ id: 'csv-button' });
      const rw3Btn = makeEl({ id: 'rw3-button' });
      const pwBtn = makeEl({ id: 'pw-button' });
      const downloadBtn = makeEl({ id: 'download-file-button' });

      const map = {
        '#file-name-input': fileNameInput,
        '#csv-button': csvBtn,
        '#rw3-button': rw3Btn,
        '#pw-button': pwBtn,
        '#download-file-button': downloadBtn,
        '#save-format-warning': makeEl({ id: 'save-format-warning' }),
        '#csv-options': makeEl({ id: 'csv-options' }),
        '#csv-unit-format-select': makeEl({ id: 'csv-unit-format-select', value: 'parentheses' }),
        '#csv-format-select': makeEl({ id: 'csv-format-select', value: 'excel-fr' })
      };

      const prevOverride = global.__querySelectorOverride;
      const prevGetById = global.document.getElementById;
      global.__querySelectorOverride = (sel) => map[sel] || makeEl({ id: sel });
      global.document.getElementById = (id) => map[`#${id}`] || makeEl({ id });

      let markedSaved = 0;
      const savedFormats = [];
      try {
        const ui = {
          app: { ioManager: { saveFile: (_name, fmt) => savedFormats.push(fmt) } },
          markAsSaved: () => { markedSaved++; },
          common: { modalManager: { closeAllModals: () => {} } }
        };
        const sessionUI = new SessionUI(ui);
        sessionUI.initSaveModal();

        listeners['csv-button:click']();
        listeners['download-file-button:click']();
        assert.equal(markedSaved, 0);

        listeners['rw3-button:click']();
        listeners['download-file-button:click']();
        assert.equal(markedSaved, 0);

        listeners['pw-button:click']();
        listeners['download-file-button:click']();
        assert.equal(markedSaved, 1);

        assert.deepEqual(savedFormats, ['csv', 'rw3', 'pw']);
      } finally {
        global.__querySelectorOverride = prevOverride;
        global.document.getElementById = prevGetById;
      }
    });
  });

  describe('E12 : rw3Codec.js préservation de l\'espace avant les commentaires \'', () => {
    it('préserve un espace devant un commentaire Regressi séparé par espace', () => {
      const buf = makeRegressiBinaryBuffer([
        'EVARISTE REGRESSI WINDOWS 1.0',
        '£2 NOM VAR',
        't',
        'x',
        '£2 UNITE VAR',
        's',
        'm',
        '£2 GENRE VAR',
        '0',
        '0',
        '£2 MEMO GRANDEURS',
        "v = diff(x, t)_m/s ' vitesse",
        "' commentaire seul",
        '£2 VALEUR VAR',
        '0\t0',
        '1\t2'
      ]);
      const parsed = parseRW3Buffer(buf);
      assert.match(parsed.pages[0].finalText, /v_m\/s = diff\(x, t\) ' vitesse/);
      assert.match(parsed.pages[0].finalText, /^' commentaire seul/m);
    });
  });

  describe('E13 : formulaUtils.replaceVariablesInExpression() en une passe', () => {
    it('évite les collisions chaînées lors des renommages simultanés', () => {
      const res = replaceVariablesInExpression('v_x + vX', { v_x: 'vX', vX: 'vX2' });
      assert.equal(res, 'vX + vX2');
    });
  });

  describe('E14 : nameMap séparés entre courbes et paramètres/constantes', () => {
    it('pwCodec ne réécrit pas une courbe homonyme d\'un paramètre en collision', async () => {
      const app = createPWTestApp();
      const state = {
        version: '3.0',
        data: {
          curves: [
            { title: 't', unit: 's', values: [0, 1, 2] },
            { title: 'a', unit: 'm/s²', values: [1, 2, 3] }
          ],
          parameters: {
            a: { value: 9.81, unit: 'm/s²' }
          },
          models: [
            {
              id: 'm-1',
              type: 'linear',
              xTitle: 't',
              yTitle: 'a',
              parameters: [{ name: 'a', value: 1 }]
            }
          ],
          annotations: [
            { id: 'ann-1', type: 'tangent-method', seriesName: 'a', xCurve: 't' }
          ]
        },
        calculations: 'b = 2 * a',
        grapher: { xCurve: 't', yCurves: ['a'] },
        sort: { lastSortVariable: 'a' }
      };

      await restorePWState(app, state);
      assert.equal(app.data.models.length, 1);
      assert.equal(app.data.models[0].y.title, 'a');
      assert.equal(app.data.annotations[0].seriesName, 'a');
      assert.equal(app.data.lastSortVariable, 'a');
      assert.equal(app.editor.value, 'b = 2 * a');
      assert.ok(app.data.parameters.a2 !== undefined || app.data.parameters.a !== undefined);
    });

    it('rw3Codec ne réécrit pas une variable homonyme d\'une constante dans MEMO GRANDEURS ni graphY', () => {
      const buf = makeRegressiBinaryBuffer([
        'EVARISTE REGRESSI WINDOWS 1.0',
        '£2 NOM VAR',
        't',
        'm',
        '£2 UNITE VAR',
        's',
        'kg',
        '£2 GENRE VAR',
        '0',
        '0',
        '£1 NOM CONST',
        'm',
        '£1 UNITE CONST',
        'kg',
        '£1 GENRE CONST',
        '0',
        '£0 GRAPHE VAR',
        '&1 X',
        't',
        '&1 Y',
        'm',
        '£1 MEMO GRANDEURS',
        'y = 2 * m',
        '&1 VALEUR CONST',
        '5',
        '£2 VALEUR VAR',
        '0\t1',
        '1\t2'
      ]);
      const parsed = parseRW3Buffer(buf);
      assert.deepEqual(parsed.graphY, ['m']);
      assert.match(parsed.pages[0].finalText, /y\s*=\s*2\s*\*\s*m/);
      assert.doesNotMatch(parsed.pages[0].finalText, /y\s*=\s*2\s*\*\s*m2/);
    });
  });

  describe('E15 : Non-collision des IDs modèles/annotations après restauration .pw', () => {
    it('avance Highcharts.uniqueKey() et évite les collisions lors de la création d\'un nouveau modèle', async () => {
      const prevHC = global.Highcharts;
      let counter = 0;
      global.Highcharts = {
        uniqueKey: () => `highcharts-${counter++}`
      };

      try {
        const app = createPWTestApp();
        await restorePWState(app, {
          version: '3.0',
          data: {
            curves: [
              { title: 't', unit: 's', values: [0, 1, 2] },
              { title: 'y', unit: 'm', values: [0, 2, 4] }
            ],
            parameters: {},
            models: [
              { id: 'highcharts-5', type: 'linear', xTitle: 't', yTitle: 'y', parameters: [{ name: 'a', value: 2 }] }
            ],
            annotations: [
              { id: 'highcharts-7', type: 'text', x: 1, y: 2, text: 'Note' }
            ]
          },
          calculations: '',
          grapher: { xCurve: 't', yCurves: ['y'] },
          sort: {}
        });

        const newModel = new Model(app.data.curves[0], app.data.curves[1], 'linear', app.data);
        assert.notEqual(newModel.id, 'highcharts-5');
        assert.notEqual(newModel.id, 'highcharts-7');
      } finally {
        global.Highcharts = prevHC;
      }
    });
  });

  describe('M1 : ExchangeManager transferts Web concurrents isolés via window.name', () => {
    it('stocke et relit chaque transfert sur une clé IndexedDB distincte sans écrasement', async () => {
      const storeMap = new Map();
      const prevGetDB = ExchangeManager._getDB;
      const prevOpen = global.window.open;
      const prevName = global.window.name;
      const prevElectron = global.window.electronAPI;
      delete global.window.electronAPI;

      const tabs = [];
      global.window.open = () => {
        const t = { closed: false, name: '', location: { href: '' }, close: () => {} };
        tabs.push(t);
        return t;
      };
      ExchangeManager._getDB = async () => ({
        transaction: () => {
          const tx = {
            objectStore: () => ({
              put: (payload, key) => {
                storeMap.set(key, payload);
                const req = {};
                queueMicrotask(() => { req.onsuccess?.(); tx.oncomplete?.(); });
                return req;
              },
              get: (key) => {
                const req = { result: storeMap.get(key) };
                queueMicrotask(() => { req.onsuccess?.(); tx.oncomplete?.(); });
                return req;
              },
              delete: (key) => {
                storeMap.delete(key);
                return {};
              }
            })
          };
          return tx;
        },
        close: () => {}
      });

      try {
        await ExchangeManager.sendToGrapher('PAYLOAD_1', '../grapher/index.html');
        await ExchangeManager.sendToGrapher('PAYLOAD_2', '../grapher/index.html');
        assert.equal(storeMap.size, 2);
        assert.notEqual(tabs[0].name, tabs[1].name);

        const received = [];
        global.window.name = tabs[0].name;
        await ExchangeManager.checkStartupData((data) => received.push(data));
        assert.equal(global.window.name, '');

        global.window.name = tabs[1].name;
        await ExchangeManager.checkStartupData((data) => received.push(data));

        assert.deepEqual(received, ['PAYLOAD_1', 'PAYLOAD_2']);
        assert.equal(storeMap.size, 0);
      } finally {
        ExchangeManager._getDB = prevGetDB;
        global.window.open = prevOpen;
        global.window.name = prevName;
        global.window.electronAPI = prevElectron;
      }
    });
  });

  describe('M2 : Rollback de session dans IOManager en cas d\'échec après resetSession()', () => {
    it('restaure la session précédente si loadClipboard échoue pendant loadTabularRows', () => {
      const app = createPWTestApp();
      const orig = app.data.addCurve('x', 'm');
      orig.push(1, 2, 3);
      app.editor.value = 'y = 2 * x';
      app.resetSession = () => {
        app.data.deleteAllCurves();
        app.data.parameters = {};
        app.editor.value = '';
      };

      const io = new IOManager(app);
      io.loadTabularRows = () => { throw new Error('injection failure'); };

      assert.throws(() => io.loadClipboard('a\tb\n1\t2\n3\t4'), /injection failure/);
      assert.equal(app.data.curves.length, 1);
      assert.equal(app.data.curves[0].title, 'x');
      assert.deepEqual(Array.from(app.data.curves[0]), [1, 2, 3]);
      assert.equal(app.editor.value, 'y = 2 * x');
    });
  });
});
