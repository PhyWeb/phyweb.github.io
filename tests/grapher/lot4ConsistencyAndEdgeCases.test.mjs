import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import Data, { Model } from '../../grapher/modules/data.js';
import App from '../../grapher/modules/app.js';
import Grapher from '../../grapher/modules/grapher.js';
import { Spreadsheet } from '../../grapher/modules/spreadsheet.js';
import { restorePWState } from '../../grapher/modules/io/pwCodec.js';
import { moveUnitSuffixToLHS } from '../../grapher/modules/io/rw3Codec.js';
import { estimateInitialGuess } from '../../grapher/modules/models/modelInitialGuess.js';
import { buildPrintHTML } from '../../grapher/modules/export/printTemplates.js';

function createPWTestApp() {
  const data = new Data({ significantDigits: 4 });
  return {
    data,
    calculation: { angleUnit: 'rad' },
    editor: { value: '', getValue() { return this.value; }, setValue(v) { this.value = v; } },
    spreadsheet: { focusFirstCell: () => {}, update: () => {}, clear: () => {}, build: () => {} },
    grapher: {
      currentXCurve: null,
      hasUserZoom: true,
      addModelSeries: () => {},
      updateModelVisibility: () => {},
      resetZoom: () => {},
      updateChart: () => {},
      setXCurve(title) { this.currentXCurve = title; },
      setVisibilityFromList: () => {},
      reorderLegendByVisibility: () => {},
      drawAnnotations: () => {},
      updateAutoZoomButtonVisibility: () => {},
      deleteCurve: () => {},
      chart: {
        series: [],
        xAxis: [{ setExtremes: () => {} }],
        yAxis: [{ setExtremes: () => {} }],
        redraw: () => {}
      }
    },
    uiManager: {
      exportCurveLabels: {},
      createModelPanel: () => {},
      updateCalculationUI: () => {},
      updateSortUI: () => {},
      updateXAxisSelector: () => {},
      updateRecalculateButtonVisibility: () => {},
      updateModelToolVisibility: () => {},
      updateClearAnnotationsButtonVisibility: () => {},
      updateAllModelPanelVisibilityIcons: () => {},
      updateAngleUnitUI: () => {},
      updateModelPanel: () => {},
      resetZoomUI: () => {}
    }
  };
}

describe('Lot 4 — Cohérence UI & cas limites', () => {
  describe('M3/M4 : pwCodec invariants Model & zoom undefined', () => {
    it('préserve x, y, data, remplace parameters:null par [] et ne déclenche pas hasUserZoom sur zoom vide', async () => {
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
            {
              id: 'm1',
              type: 'linear',
              xTitle: 't',
              yTitle: 'y',
              x: 'corrupted',
              y: 'corrupted',
              data: null,
              parameters: null
            }
          ],
          annotations: []
        },
        calculations: '',
        grapher: { xCurve: 't', yCurves: ['y'], zoom: {} },
        sort: {}
      });

      const model = app.data.models[0];
      assert.equal(model.x.title, 't');
      assert.equal(model.y.title, 'y');
      assert.equal(model.data, app.data);
      assert.deepEqual(model.parameters, []);
      assert.equal(app.grapher.hasUserZoom, false);
    });
  });

  describe('M6 : rw3Codec moveUnitSuffixToLHS (variables grecques & μ U+03BC)', () => {
    it('reconnaît les lettres grecques et μ (U+03BC)', () => {
      assert.equal(moveUnitSuffixToLHS('x = θ_rad + φ_rad'), 'x_rad = θ + φ');
      assert.equal(moveUnitSuffixToLHS('t = 10_μs'), 't_μs = 10');
    });
  });

  describe('M11 : Data.sortDataBy espaces et tableaux creux', () => {
    it('trie les chaînes d\'espaces en fin et convertit les trous en null', () => {
      const data = new Data({ significantDigits: 4 });
      const a = data.addCurve('a', '');
      const b = data.addCurve('b', '');
      a.push(10, '   ', 2);
      b[2] = 99; // trou à l'index 0 et 1

      data.sortDataBy('a', 'asc');
      assert.deepEqual(Array.from(a), [2, 10, '   ']);
      assert.strictEqual(b[1], null);
      assert.strictEqual(b[2], null);
      assert.strictEqual(b[0], 99);
    });
  });

  describe('M12 : modelInitialGuess invariant d\'échelle', () => {
    it('estime correctement exp1 et quadratic à l\'échelle microseconde', () => {
      const xs = [0, 1e-6, 2e-6, 3e-6, 4e-6];
      const expData = xs.map(x => [x, 5 * Math.exp(-x / 2e-6)]);
      const expGuess = estimateInitialGuess('exp1', expData);
      assert.ok(Math.abs(expGuess[0] - 5) < 1e-6);
      assert.ok(Math.abs(expGuess[1] - 2e-6) / 2e-6 < 1e-6);

      const quadData = xs.map(x => [x, 3e12 * x * x - 1e6 * x + 2]);
      const quadGuess = estimateInitialGuess('quadratic', quadData);
      assert.ok(Math.abs(quadGuess[0] / 3e12 - 1) < 1e-5);
      assert.ok(Math.abs(quadGuess[1] / -1e6 - 1) < 1e-5);
      assert.ok(Math.abs(quadGuess[2] - 2) < 1e-5);
    });
  });

  describe('M14 : Model.getHighResData() asymptotes & calculateRMSE() hors domaine', () => {
    it('coupe l\'asymptote de 1/x avec null sans casser une sinusoïde continue', () => {
      const data = new Data({ significantDigits: 4 });
      const x = data.addCurve('x', '');
      const y = data.addCurve('y', '');
      const invModel = new Model(x, y, 'custom', data, '#f00', true, 2, 'Solid', { customExpression: 'a / x' });
      invModel.parameters = [{ name: 'a', value: 1 }];
      const invPts = invModel.getHighResData(-5, 5, 400);
      assert.ok(invPts.some(pt => pt[1] === null), '1/x doit contenir une coupure null à l\'asymptote');

      const sinModel = new Model(x, y, 'sin', data);
      sinModel.parameters = [
        { name: 'a', value: 2 },
        { name: 'b', value: 10 },
        { name: 'c', value: 0 },
        { name: 'd', value: 0 }
      ];
      const sinPts = sinModel.getHighResData(0, 5, 400);
      assert.equal(sinPts.some(pt => pt[1] === null), false, 'sin ne doit pas être coupé');
    });
  });

  describe('M17 : App.renameCurve() / deleteCurve() et exportCurveLabels', () => {
    it('migre exportCurveLabels au renommage, supprime à la suppression et retourne un booléen', () => {
      const fake = createPWTestApp();
      fake.data.addCurve('t', 's');
      fake.data.addCurve('U', 'V');
      fake.grapher.currentXCurve = 't';
      fake.uiManager.exportCurveLabels = { U: { title: 'Tension', unit: 'mV' } };
      const app = new App(fake.data, fake.spreadsheet, fake.grapher, fake.calculation, fake.editor, fake.uiManager);

      assert.equal(app.renameCurve('U', 'sin', 'V'), false);
      assert.equal(app.renameCurve('U', 'U1', 'V'), true);
      assert.equal(fake.uiManager.exportCurveLabels.U, undefined);
      assert.deepEqual(fake.uiManager.exportCurveLabels.U1, { title: 'Tension', unit: 'mV' });

      app.deleteCurve('U1');
      assert.equal(fake.uiManager.exportCurveLabels.U1, undefined);
    });
  });

  describe('M22 : Grapher.zoom() ignore les bornes NaN ou nulles', () => {
    it('ne modifie pas hasUserZoom ni setExtremes sur un graphe vide/NaN', () => {
      const data = new Data({ significantDigits: 4 });
      const g = new Grapher(data, { significantDigits: 4 });
      let setCalls = 0;
      g.chart = {
        xAxis: [{ getExtremes: () => ({ min: NaN, max: NaN }), setExtremes: () => { setCalls++; } }],
        yAxis: [{ getExtremes: () => ({ min: 0, max: 0 }), setExtremes: () => { setCalls++; } }],
        redraw: () => {}
      };
      g.hasUserZoom = false;
      g.zoom('in');
      assert.equal(setCalls, 0);
      assert.equal(g.hasUserZoom, false);
    });
  });

  describe('M23 : printTemplates parsing numérique cohérent', () => {
    it('formate correctement "1,234", "3.14" et masque Infinity/NaN', () => {
      const html = buildPrintHTML({
        title: 'Test',
        includeGraph: false,
        includeModels: true,
        includeTable: true,
        tableLayout: 'vertical',
        models: [
          {
            type: 'linear',
            x: { title: 't', unit: 's' },
            y: { title: 'y', unit: 'm' },
            parameters: [{ name: 'a', value: 2 }],
            minX: NaN,
            maxX: 5,
            rmse: NaN,
            rSquared: Infinity,
            getModelName: () => 'Linéaire',
            getEquationString: () => 'y = a·t'
          }
        ],
        tableHeaders: ['t', 'y'],
        tableData: [['1,234', '3.14'], [Infinity, NaN]]
      });

      assert.ok(html.includes('1,234'));
      assert.ok(html.includes('3,140'));
      assert.ok(!html.includes('NaN'));
      assert.ok(!html.includes('Infinity'));
      assert.ok(html.includes('Indéfini'));
    });
  });

  describe('M26 : Spreadsheet.clear() réinitialise la pagination', () => {
    it('remet currentPage à 0 et appelle updatePaginationUI(0, 0, 0)', () => {
      const data = new Data({ significantDigits: 4 });
      const sheet = new Spreadsheet(data, () => {});
      sheet.currentPage = 3;
      let paginationArgs = null;
      sheet.updatePaginationUI = (...args) => { paginationArgs = args; };
      sheet.hot = { updateSettings: () => {} };

      sheet.clear();
      assert.equal(sheet.currentPage, 0);
      assert.deepEqual(paginationArgs, [0, 0, 0]);
    });
  });
});
