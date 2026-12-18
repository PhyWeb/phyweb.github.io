import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import Calculation from '../../grapher/modules/calculation.js';
import Data, { Model } from '../../grapher/modules/data.js';
import App from '../../grapher/modules/app.js';
import { parseCustomModelExpression, solveLinearLeastSquaresQR } from '../../grapher/modules/models/customModel.js';
import { restorePWState } from '../../grapher/modules/io/pwCodec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');

function loadWorkerHarness() {
  const source = fs.readFileSync(WORKER_PATH, 'utf8');
  const messages = [];
  const sandbox = {
    Math,
    Number,
    Array,
    Float64Array,
    Error,
    isFinite,
    isNaN,
    console: { error: () => {}, warn: () => {}, log: () => {} },
    self: {
      postMessage: (msg) => messages.push(msg)
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'fitter.worker.js' });
  return {
    runMessage: (payload) => {
      messages.length = 0;
      sandbox.self.onmessage({ data: payload });
      return messages.find(m => m.type === 'final_result' || m.type === 'error') || null;
    },
    solveLinearQR: sandbox.solveLinearQR
  };
}

function createFakeWorkerClass() {
  const created = [];
  class FakeWorker {
    constructor() {
      this.terminated = false;
      this.onmessage = null;
      this.onerror = null;
      this.posted = [];
      created.push(this);
    }
    postMessage(msg) {
      this.posted.push(msg);
    }
    terminate() {
      this.terminated = true;
    }
  }
  return { FakeWorker, created };
}

describe('Lot 1 — Fiabilité calcul & modélisation', () => {
  describe('C1/E2/E4 : Calculation.evaluateBlock()', () => {
    const calc = new Calculation({ derivatePoints: 3, derivateEdges: true });

    it('diffère les variables utilisateur homonymes des constantes math.js (tau, E, phi, i)', () => {
      const { results, errors } = calc.evaluateBlock(
        [
          { variableName: 'u', expression: '10 * exp(-t / tau)', unit: 'V' },
          { variableName: 'tau', expression: 'R * C', unit: 's' },
          { variableName: 'Em', expression: 'E + 10', unit: 'J' },
          { variableName: 'E', expression: '[10, 20, 30]', unit: 'J' }
        ],
        {
          t: [0, 1, 2],
          R: { value: 1000, unit: 'Ω' },
          C: { value: 0.001, unit: 'F' }
        }
      );

      assert.equal(errors.length, 0, `Erreurs inattendues: ${JSON.stringify(errors)}`);
      const byName = Object.fromEntries(results.map(r => [r.variableName, r]));
      assert.equal(byName.tau.data.value, 1);
      assert.ok(Math.abs(byName.u.data[1] - 10 * Math.exp(-1)) < 1e-12);
      assert.equal(byName.Em.type, 'curve');
      assert.deepEqual(byName.Em.data, [20, 30, 40]);
    });

    it('rejette les propriétés héritées de Object.prototype (toString)', () => {
      const { results, errors } = calc.evaluateBlock(
        [{ variableName: 'bad', expression: 'toString', unit: '' }],
        {}
      );
      assert.equal(results.length, 0);
      assert.equal(errors.length, 1);
      assert.match(errors[0].error, /n'est pas définie/);
    });

    it('parse les décimales à virgule française et convertit Infinity en null', () => {
      const { results, errors } = calc.evaluateBlock(
        [
          { variableName: 'y1', expression: 'x * 2', unit: '' },
          { variableName: 'y2', expression: '1 / z', unit: '' }
        ],
        {
          x: ['1,5', '2,5', ''],
          z: [1, Infinity, 4]
        }
      );
      assert.equal(errors.length, 0);
      const byName = Object.fromEntries(results.map(r => [r.variableName, r.data]));
      assert.deepEqual(byName.y1, [3, 5, null]);
      assert.deepEqual(byName.y2, [1, null, 0.25]);
    });

    it('ré-aligne les courbes existantes du scope lorsqu\'une nouvelle courbe augmente maxCurveLength', () => {
      const { results, errors } = calc.evaluateBlock(
        [
          { variableName: 'a', expression: '[10, 20, 30, 40, 50]', unit: '' },
          { variableName: 'b', expression: 'x + a', unit: '' }
        ],
        { x: [1, 2, 3] }
      );
      assert.equal(errors.length, 0, `Erreurs inattendues: ${JSON.stringify(errors)}`);
      const byName = Object.fromEntries(results.map(r => [r.variableName, r.data]));
      assert.deepEqual(byName.b, [11, 22, 33, null, null]);
    });
  });

  describe('E1 : preprocessDecimalCommas()', () => {
    const calc = new Calculation({ derivatePoints: 5, derivateEdges: true });

    it('gère les appels multi-arguments sans espaces, avec ; et les matrices 2D', () => {
      assert.equal(calc.preprocessExpression('min(1,2,3)'), 'min(1, 2, 3)');
      assert.equal(calc.evaluate('min(1,2,3)', {}), 1);
      assert.equal(calc.evaluate('max(1,5, 2,5)', {}), 2.5);
      assert.equal(calc.evaluate('min(1,5; 2,5; 3,5)', {}), 1.5);
      assert.equal(calc.preprocessExpression('min(1,5, pow(2,3))'), 'min(1.5, pow(2, 3))');
      assert.equal(calc.evaluate('min(1,5, pow(2,3))', {}), 1.5);
      assert.equal(calc.preprocessExpression('[1,2;3,4]'), '[1, 2;3, 4]');
      assert.deepEqual(calc.evaluate('[1,2;3,4]', {}).size(), [2, 2]);
    });
  });

  describe('C2/C3/E9 : Cycle de vie des Workers et stopFit()', () => {
    it('stopFit() sans partial_update ne remplace pas les paramètres valides par [1, 1]', async () => {
      const originalWorker = global.Worker;
      const { FakeWorker, created } = createFakeWorkerClass();
      global.Worker = FakeWorker;
      try {
        const data = new Data({ significantDigits: 4 });
        const x = data.addCurve('x', 'm');
        const y = data.addCurve('y', 'm');
        x.push(0, 1, 2, 3);
        y.push(1, 3, 5, 7);

        const model = new Model(x, y, 'affine', data, '#f00', true, 2, 'Solid');
        model.parameters = [{ name: 'a', value: 2 }, { name: 'b', value: 1 }];
        data.parameters.a = { value: 2, unit: '', type: 'model' };
        data.parameters.b = { value: 1, unit: '', type: 'model' };

        const fitPromise = model.fit();
        assert.equal(created.length, 1);

        model.stopFit();
        await fitPromise;

        assert.equal(created[0].terminated, true);
        assert.equal(model.parameters[0].value, 2);
        assert.equal(model.parameters[1].value, 1);
      } finally {
        global.Worker = originalWorker;
      }
    });

    it('deleteModel() termine le worker et un onmessage tardif ne ressuscite pas les paramètres', async () => {
      const originalWorker = global.Worker;
      const { FakeWorker, created } = createFakeWorkerClass();
      global.Worker = FakeWorker;
      try {
        const data = new Data({ significantDigits: 4 });
        const x = data.addCurve('x', 'm');
        const y = data.addCurve('y', 'm');
        x.push(0, 1, 2, 3);
        y.push(0, 2, 4, 6);

        const model = new Model(x, y, 'linear', data, '#f00', true, 2, 'Solid');
        model.parameters = [{ name: 'a', value: 2 }];
        data.parameters.a = { value: 2, unit: '', type: 'model' };
        data.models.push(model);

        const fitPromise = model.fit();
        const worker = created[0];

        data.deleteModel(model.id);
        await fitPromise;

        assert.equal(worker.terminated, true);
        assert.equal(data.parameters.a, undefined);

        // Message tardif simulé
        worker.onmessage({ data: { type: 'final_result', success: true, params: [99] } });
        assert.equal(data.parameters.a, undefined);
      } finally {
        global.Worker = originalWorker;
      }
    });

    it('recalculateAllModels() utilise un snapshot sûr si un modèle est supprimé pendant le calcul', async () => {
      const data = new Data({ significantDigits: 4 });
      const x = data.addCurve('x', 'm');
      const y = data.addCurve('y', 'm');
      const m1 = new Model(x, y, 'linear', data);
      const m2 = new Model(x, y, 'affine', data);
      data.models.push(m1, m2);

      m1.fit = async () => {
        data.deleteModel(m1.id);
        return m1;
      };
      m2.fit = async () => {
        throw new Error('échec attendu');
      };

      const fakeSpreadsheet = { build: () => {}, update: () => {}, clear: () => {} };
      const app = new App(data, fakeSpreadsheet, {}, {}, {}, {});
      const { successful, failed } = await app.recalculateAllModels();

      assert.equal(successful.length, 0);
      assert.equal(failed.length, 1);
      assert.equal(failed[0].model, m2);
    });

    it('rejette et nettoie le worker si _applyParams() lève une exception', async () => {
      const originalWorker = global.Worker;
      const { FakeWorker, created } = createFakeWorkerClass();
      global.Worker = FakeWorker;
      try {
        const data = new Data({ significantDigits: 4 });
        const x = data.addCurve('x', 'm');
        const y = data.addCurve('y', 'm');
        x.push(0, 1, 2);
        y.push(0, 2, 4);

        const model = new Model(x, y, 'linear', data);
        model._applyParams = () => { throw new Error('boom'); };

        const fitPromise = model.fit();
        created[0].onmessage({ data: { type: 'final_result', success: true, params: [2] } });

        await assert.rejects(() => fitPromise, /boom/);
        assert.equal(created[0].terminated, true);
        assert.equal(model.activeWorker, null);
      } finally {
        global.Worker = originalWorker;
      }
    });
  });

  describe('E5 : angleUnit dans les modèles personnalisés', () => {
    it('compile sin/cos/tan/asin/acos/atan en degrés quand angleUnit === "deg"', () => {
      const parsed = parseCustomModelExpression('a * sin(theta)', {
        xTitle: 'theta',
        yTitle: 'y',
        angleUnit: 'deg'
      });
      assert.equal(parsed.isValid, true);
      assert.ok(Math.abs(parsed.fn([2], 30) - 1) < 1e-12);

      const inv = parseCustomModelExpression('a * asin(u)', {
        xTitle: 'u',
        yTitle: 'theta',
        angleUnit: 'deg'
      });
      assert.equal(inv.isValid, true);
      assert.ok(Math.abs(inv.fn([1], 0.5) - 30) < 1e-12);
    });

    it('restaure angleUnit avant de compiler un modèle personnalisé depuis un .pw', async () => {
      const data = new Data({ significantDigits: 4, angleUnit: 'rad' });
      const fakeApp = {
        data,
        calculation: { angleUnit: 'rad' },
        editor: { setValue: () => {} },
        spreadsheet: { focusFirstCell: () => {}, update: () => {} },
        grapher: {
          addModelSeries: () => {},
          updateModelVisibility: () => {},
          resetZoom: () => {},
          updateChart: () => {},
          setXCurve: () => {},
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

      const state = {
        version: '3.0',
        data: {
          curves: [
            { title: 'theta', unit: '°', values: [0, 30, 90] },
            { title: 'y', unit: '', values: [0, 1, 2] }
          ],
          parameters: {},
          models: [
            {
              type: 'custom',
              xTitle: 'theta',
              yTitle: 'y',
              customExpression: 'a*sin(theta)',
              parameters: [{ name: 'a', value: 2 }]
            }
          ],
          annotations: []
        },
        calculation: { angleUnit: 'deg' },
        calculations: '',
        grapher: { xCurve: 'theta', yCurves: ['y'] },
        sort: {}
      };

      await restorePWState(fakeApp, state);
      assert.equal(data.settings.angleUnit, 'deg');
      assert.ok(Math.abs(data.models[0].calculate(30) - 1) < 1e-12);
    });
  });

  describe('E6/E7/E8 : Échelles numériques et modèle puissance dans fitter.worker.js', () => {
    const harness = loadWorkerHarness();

    it('QR ajuste une parabole à l\'échelle nanoseconde (x ~ 1e-8)', () => {
      const xs = [0, 1e-8, 2e-8, 3e-8, 4e-8];
      const data = xs.map(x => [x, 2e16 * x * x + 3e8 * x + 1]);
      const res = harness.runMessage({ data, modelType: 'quadratic' });
      assert.equal(res.type, 'final_result');
      assert.equal(res.success, true);
      assert.ok(Math.abs(res.params[0] / 2e16 - 1) < 1e-6);
      assert.ok(Math.abs(res.params[1] / 3e8 - 1) < 1e-6);
      assert.ok(Math.abs(res.params[2] - 1) < 1e-6);

      // Parité customModel.solveLinearLeastSquaresQR
      const A = xs.map(x => [x * x, x, 1]);
      const b = data.map(p => p[1]);
      const qr = solveLinearLeastSquaresQR(A, b);
      assert.ok(Array.isArray(qr));
      assert.ok(Math.abs(qr[0] / 2e16 - 1) < 1e-6);
    });

    it('ajuste un modèle personnalisé exponentiel avec tau = 1e-8 s (Jacobienne adaptative)', () => {
      const parsed = parseCustomModelExpression('A * exp(-t / tau)', { xTitle: 't', yTitle: 'u' });
      const ts = [0, 5e-9, 1e-8, 2e-8, 3e-8, 4e-8, 5e-8];
      const data = ts.map(t => [t, 5 * Math.exp(-t / 1e-8)]);

      const res = harness.runMessage({
        data,
        modelType: 'custom',
        initialGuess: [1, 1e-8],
        compiledBody: parsed.compiledBody,
        isLinear: false,
        paramCount: 2
      });

      assert.equal(res.type, 'final_result');
      assert.equal(res.success, true);
      assert.ok(Math.abs(res.params[0] - 5) < 1e-3, `A attendu ≈ 5, obtenu ${res.params[0]}`);
      assert.ok(Math.abs(res.params[1] - 1e-8) / 1e-8 < 1e-3, `tau attendu ≈ 1e-8, obtenu ${res.params[1]}`);
    });

    it('ajuste le modèle power même avec des points x <= 0 et un exposant initial entier', () => {
      const data = [
        [-2, -8.2],
        [-1, -1.9],
        [0, 0],
        [1, -2.1],
        [2, -7.8]
      ];
      const res = harness.runMessage({
        data,
        modelType: 'power',
        initialGuess: [1, 1]
      });
      assert.equal(res.type, 'final_result');
      assert.equal(res.success, true);
      assert.ok(res.params[0] < -1.5 && res.params[0] > -2.5, `a inattendu: ${res.params[0]}`);
      assert.ok(res.params[1] > 1.5 && res.params[1] < 2.3, `b inattendu: ${res.params[1]}`);
    });
  });
});
