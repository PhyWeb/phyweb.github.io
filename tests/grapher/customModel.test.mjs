import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseCustomModelExpression,
  extractCustomModelRhs,
  formatCustomEquationHTML,
  fitLinearCustomModel
} from '../../grapher/modules/models/customModel.js';
import Data, { Model } from '../../grapher/modules/data.js';
import App from '../../grapher/modules/app.js';
import UIManager from '../../grapher/modules/ui.js';
import IOManager from '../../grapher/modules/ioManager.js';
import Grapher from '../../grapher/modules/grapher.js';
import SymbolValidator from '../../grapher/modules/symbolValidator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerFilePath = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');
const workerCode = fs.readFileSync(workerFilePath, 'utf8');

function createWorkerSandbox() {
  const messages = [];
  const sandbox = {};
  sandbox.self = sandbox;
  sandbox.postMessage = (msg) => {
    messages.push(msg);
  };
  sandbox.console = { error: () => {}, warn: () => {}, log: () => {} };
  sandbox.Math = Math;
  sandbox.Number = Number;
  sandbox.Array = Array;
  sandbox.Promise = Promise;
  sandbox.Error = Error;
  sandbox.Function = Function;

  const context = vm.createContext(sandbox);
  vm.runInContext(workerCode, context);
  return { self: sandbox, messages };
}

describe('customModel.js - Parsing, validation et formatage', () => {
  it('accepte U0 - r*I ainsi que U = U0 - r*I et U(I) = U0 - r*I', () => {
    for (const input of ['U0 - r*I', 'U = U0 - r*I', 'U(I) = U0 - r*I', 'U = U0 − r·I']) {
      const res = parseCustomModelExpression(input, { xTitle: 'I', yTitle: 'U' });
      assert.equal(res.isValid, true, `Devrait accepter "${input}" (erreur: ${res.error})`);
      assert.deepEqual(res.paramNames, ['U0', 'r']);
      assert.equal(res.isLinear, true);
      assert.equal(typeof res.fn, 'function');
      assert.ok(Math.abs(res.fn([4.5, 1.2], 2) - 2.1) < 1e-12);
    }
  });

  it('autorise E majuscule comme paramètre et e minuscule uniquement en base d\'exponentielle e^(...)', () => {
    const res = parseCustomModelExpression('U = E*(1 - e^(-t/tau))', { xTitle: 't', yTitle: 'U' });
    assert.equal(res.isValid, true, `Erreur inattendue: ${res.error}`);
    assert.deepEqual(res.paramNames, ['E', 'tau']);
    assert.equal(res.isLinear, false);

    const expected = 5 * (1 - Math.exp(-2 / 0.5));
    assert.ok(Math.abs(res.fn([5, 0.5], 2) - expected) < 1e-12);

    // En dehors de e^(...), "e" doit être signalé comme réservé plutôt que silencieusement évalué à 2,718
    const resStandalone = parseCustomModelExpression('y = a*x + e', { xTitle: 'x', yTitle: 'y' });
    assert.equal(resStandalone.isValid, false);
    assert.match(resStandalone.error, /réservé/i);
    assert.match(resStandalone.error, /Euler/i);

    const resExponent = parseCustomModelExpression('y = a*x^e', { xTitle: 'x', yTitle: 'y' });
    assert.equal(resExponent.isValid, false);
    assert.match(resExponent.error, /réservé/i);
  });

  it('gère les virgules décimales françaises, exposants Unicode, π et alias de fonctions', () => {
    const res = parseCustomModelExpression('0,5*g*t² + v0*t + z0', { xTitle: 't', yTitle: 'z' });
    assert.equal(res.isValid, true, `Erreur inattendue: ${res.error}`);
    assert.deepEqual(res.paramNames, ['g', 'v0', 'z0']);
    assert.equal(res.isLinear, true);
    assert.ok(Math.abs(res.fn([9.81, 2, 1], 3) - (0.5 * 9.81 * 9 + 6 + 1)) < 1e-12);

    const res2 = parseCustomModelExpression('a*racine(x) + b*π', { xTitle: 'x', yTitle: 'y' });
    assert.equal(res2.isValid, true, `Erreur inattendue: ${res2.error}`);
    assert.deepEqual(res2.paramNames, ['a', 'b']);
    assert.equal(res2.isLinear, true);
    assert.ok(Math.abs(res2.fn([2, 3], 4) - (4 + 3 * Math.PI)) < 1e-12);
  });

  it('distingue correctement les modèles linéaires et non linéaires en paramètres', () => {
    assert.equal(parseCustomModelExpression('a/x + b', { xTitle: 'x', yTitle: 'y' }).isLinear, true);
    assert.equal(parseCustomModelExpression('a*ln(x) + b', { xTitle: 'x', yTitle: 'y' }).isLinear, true);
    assert.equal(parseCustomModelExpression('A*sin(2*pi*50*t) + B*cos(2*pi*50*t)', { xTitle: 't', yTitle: 'u' }).isLinear, true);

    assert.equal(parseCustomModelExpression('a*x^b', { xTitle: 'x', yTitle: 'y' }).isLinear, false);
    assert.equal(parseCustomModelExpression('a/(x - x0) + c', { xTitle: 'x', yTitle: 'y' }).isLinear, false);
    assert.equal(parseCustomModelExpression('A*sin(w*t + phi)', { xTitle: 't', yTitle: 'y' }).isLinear, false);
  });

  it('rejette un membre de gauche incohérent ou plusieurs signes "="', () => {
    const wrongLhs = extractCustomModelRhs('V = U0 - r*I', 'I', 'U');
    assert.ok(wrongLhs.error && wrongLhs.error.includes('U'));

    const multiEq = extractCustomModelRhs('U = U0 = r*I', 'I', 'U');
    assert.ok(multiEq.error);
  });

  it('détecte l\'oubli du * (ex: U0 - rI) et une mauvaise variable d\'abscisse (x au lieu de I)', () => {
    const forgotStar = parseCustomModelExpression('U0 - rI', { xTitle: 'I', yTitle: 'U' });
    assert.equal(forgotStar.isValid, false);
    assert.match(forgotStar.error, /rI/);
    assert.match(forgotStar.error, /\*/);

    const wrongVar = parseCustomModelExpression('a*x + b', { xTitle: 'I', yTitle: 'U' });
    assert.equal(wrongVar.isValid, false);
    assert.match(wrongVar.error, /I/);
  });

  it('refuse une expression sans aucun paramètre à ajuster (0 paramètre)', () => {
    const res = parseCustomModelExpression('4,5 - 1,2*I', { xTitle: 'I', yTitle: 'U' });
    assert.equal(res.isValid, false);
    assert.match(res.error, /Aucun paramètre/i);
  });

  it('signale un conflit si un paramètre existe déjà dans la session (SymbolValidator)', () => {
    const data = new Data();
    data.addCurve('I', 'A');
    data.addCurve('U', 'V');
    data.parameters['r'] = { value: 10, unit: 'Ω', type: 'constant' };
    const validator = new SymbolValidator(data);

    const res = parseCustomModelExpression('U0 - r*I', {
      xTitle: 'I',
      yTitle: 'U',
      symbolValidator: validator
    });
    assert.equal(res.isValid, false);
    assert.match(res.error, /déjà utilisé/i);

    // En édition, ignoreSymbols permet de conserver ses propres paramètres
    const resEdit = parseCustomModelExpression('U0 - r*I', {
      xTitle: 'I',
      yTitle: 'U',
      symbolValidator: validator,
      ignoreSymbols: ['r']
    });
    assert.equal(resEdit.isValid, true);
  });

  it('refuse les fonctions vectorielles (diff, mean) et les noms non reconnus', () => {
    const resDiff = parseCustomModelExpression('a*diff(U, I)', { xTitle: 'I', yTitle: 'U' });
    assert.equal(resDiff.isValid, false);
    assert.match(resDiff.error, /n'est pas disponible/i);

    const resUnknown = parseCustomModelExpression('U0 - r(I)', { xTitle: 'I', yTitle: 'U' });
    assert.equal(resUnknown.isValid, false);
    assert.match(resUnknown.error, /\*/);
  });

  it('formate joliment l\'équation en HTML tout en échappant les caractères dangereux', () => {
    assert.equal(formatCustomEquationHTML('U', 'U0 - r*I'), 'U = U0 - r·I');
    assert.equal(formatCustomEquationHTML('U', 'E*(1 - e^(-t/tau))'), 'U = E·(1 - e<sup>-t/tau</sup>)');
    assert.equal(formatCustomEquationHTML('y', 'a*x^2 + b*x + c'), 'y = a·x² + b·x + c');
    assert.equal(formatCustomEquationHTML('y', 'A*sin(2*pi*f*t)'), 'y = A·sin(2·π·f·t)');

    const escaped = formatCustomEquationHTML('<img src=x>', 'a*x + <b>');
    assert.equal(escaped.includes('<img'), false);
    assert.equal(escaped.includes('<b>'), false);
    assert.ok(escaped.includes('&lt;img'));
  });
});

describe('fitter.worker.js - Ajustement des modèles personnalisés (linéaire QR et non linéaire LM)', () => {
  it('ajuste exactement U = U0 - r*I avec U0 > 0 et r > 0 (résolution linéaire QR instantanée)', async () => {
    const parsed = parseCustomModelExpression('U = U0 - r*I', { xTitle: 'I', yTitle: 'U' });
    const points = [
      [0.0, 4.50],
      [0.5, 3.90],
      [1.0, 3.30],
      [1.5, 2.70],
      [2.0, 2.10]
    ];

    const { self, messages } = createWorkerSandbox();
    await self.onmessage({
      data: {
        data: points,
        modelType: 'custom',
        initialGuess: [1, 1],
        compiledBody: parsed.compiledBody,
        isLinear: parsed.isLinear,
        paramCount: parsed.paramNames.length
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'final_result');
    assert.equal(messages[0].success, true);
    const [U0, r] = messages[0].params;
    assert.ok(Math.abs(U0 - 4.5) < 1e-10, `U0 attendu = 4.5, reçu ${U0}`);
    assert.ok(Math.abs(r - 1.2) < 1e-10, `r attendu = 1.2 (positif), reçu ${r}`);
  });

  it('ajuste exactement des modèles linéaires à ordres de grandeur extrêmes', () => {
    const parsed = parseCustomModelExpression('U0 - r*I', { xTitle: 'I', yTitle: 'U' });
    const points = [0, 1e-4, 2e-4, 5e-4, 1e-3].map(I => [I, 12000 - 2.5e6 * I]);
    const params = fitLinearCustomModel(parsed.fn, points, 2);
    assert.ok(params);
    assert.ok(Math.abs(params[0] - 12000) < 1e-6);
    assert.ok(Math.abs(params[1] - 2.5e6) < 1e-3);
  });

  it('ajuste avec précision un modèle non linéaire U = E*(1 - exp(-t/tau)) à petite échelle temporelle', async () => {
    const parsed = parseCustomModelExpression('U = E*(1 - exp(-t/tau))', { xTitle: 't', yTitle: 'U' });
    const trueE = 5.0;
    const trueTau = 0.002;
    const points = Array.from({ length: 15 }, (_, k) => {
      const t = k * 0.0008;
      return [t, trueE * (1 - Math.exp(-t / trueTau))];
    });

    const { self, messages } = createWorkerSandbox();
    await self.onmessage({
      data: {
        data: points,
        modelType: 'custom',
        initialGuess: [1, 1],
        compiledBody: parsed.compiledBody,
        isLinear: parsed.isLinear,
        paramCount: parsed.paramNames.length
      }
    });

    const finalMsg = messages.find(m => m.type === 'final_result');
    assert.ok(finalMsg && finalMsg.success, `Le fit non linéaire doit réussir (messages: ${JSON.stringify(messages)})`);
    const [E, tau] = finalMsg.params;
    assert.ok(Math.abs(E - trueE) < 1e-4, `E attendu=${trueE}, reçu=${E}`);
    assert.ok(Math.abs(tau - trueTau) < 1e-6, `tau attendu=${trueTau}, reçu=${tau}`);
  });

  it('ajuste un modèle homographique non linéaire y = a/(x - x0) + c', async () => {
    const parsed = parseCustomModelExpression('a/(x - x0) + c', { xTitle: 'x', yTitle: 'y' });
    const points = [1, 2, 3, 4, 5, 6, 8, 10].map(x => [x, 12 / (x - (-2)) + 3]);

    const { self, messages } = createWorkerSandbox();
    await self.onmessage({
      data: {
        data: points,
        modelType: 'custom',
        initialGuess: [1, 1, 1],
        compiledBody: parsed.compiledBody,
        isLinear: parsed.isLinear,
        paramCount: parsed.paramNames.length
      }
    });

    const finalMsg = messages.find(m => m.type === 'final_result');
    assert.ok(finalMsg && finalMsg.success);
    const [a, x0, c] = finalMsg.params;
    assert.ok(Math.abs(a - 12) < 1e-3, `a reçu=${a}`);
    assert.ok(Math.abs(x0 - (-2)) < 1e-3, `x0 reçu=${x0}`);
    assert.ok(Math.abs(c - 3) < 1e-3, `c reçu=${c}`);
  });

  it('filtre un point isolé hors domaine (x = 0) pour un modèle personnalisé linéaire y = a/x + b', async () => {
    const parsed = parseCustomModelExpression('a/x + b', { xTitle: 'x', yTitle: 'y' });
    const points = [[0, 99], [1, 7], [2, 4.5], [4, 3.25], [5, 3.0]]; // y = 5/x + 2

    const { self, messages } = createWorkerSandbox();
    await self.onmessage({
      data: {
        data: points,
        modelType: 'custom',
        initialGuess: [1, 1],
        compiledBody: parsed.compiledBody,
        isLinear: parsed.isLinear,
        paramCount: parsed.paramNames.length
      }
    });

    const finalMsg = messages.find(m => m.type === 'final_result');
    assert.ok(finalMsg && finalMsg.success, `Le modèle a/x + b doit filtrer x=0 et réussir (messages: ${JSON.stringify(messages)})`);
    assert.ok(Math.abs(finalMsg.params[0] - 5) < 1e-9, `a reçu=${finalMsg.params[0]}`);
    assert.ok(Math.abs(finalMsg.params[1] - 2) < 1e-9, `b reçu=${finalMsg.params[1]}`);
  });

  it('ajuste un modèle personnalisé non dérivable y = a*abs(x - x0) + b (filet de sécurité Nelder-Mead)', async () => {
    const parsed = parseCustomModelExpression('a*abs(x - x0) + b', { xTitle: 'x', yTitle: 'y' });
    const points = [-2, -1, 0, 1, 2, 3, 4, 5, 6].map(x => [x, 2.5 * Math.abs(x - 1.8) + 1.2]);

    const { self, messages } = createWorkerSandbox();
    await self.onmessage({
      data: {
        data: points,
        modelType: 'custom',
        initialGuess: [1, 1, 1],
        compiledBody: parsed.compiledBody,
        isLinear: parsed.isLinear,
        paramCount: parsed.paramNames.length
      }
    });

    const finalMsg = messages.find(m => m.type === 'final_result');
    assert.ok(finalMsg && finalMsg.success, `Le modèle non dérivable doit converger (messages: ${JSON.stringify(messages)})`);
    const [a, x0, b] = finalMsg.params;
    assert.ok(Math.abs(a - 2.5) < 1e-3, `a reçu=${a}`);
    assert.ok(Math.abs(x0 - 1.8) < 1e-3, `x0 reçu=${x0}`);
    assert.ok(Math.abs(b - 1.2) < 1e-3, `b reçu=${b}`);
  });
});

describe('Model, App, IOManager et UI - Intégration complète du modèle personnalisé', () => {
  it('calcule correctement équation, points haute résolution, RMSE et R² sur Model(custom)', () => {
    const data = new Data();
    const I = data.addCurve('I', 'A');
    const U = data.addCurve('U', 'V');
    I.push(0, 0.5, 1, 1.5, 2);
    U.push(4.5, 3.9, 3.3, 2.7, 2.1);

    const model = new Model(I, U, 'custom', data, '#2caffe', true, 2, 'Dash', {
      customExpression: 'U = U0 - r*I',
      symbolValidator: new SymbolValidator(data)
    });
    model._applyParams([4.5, 1.2], model._buildData());

    assert.equal(model.getModelName(), 'Personnalisé');
    assert.equal(model.getEquationString(), 'U = U0 - r·I');
    assert.deepEqual(model.parameters.map(p => p.name), ['U0', 'r']);
    assert.equal(data.parameters['U0'].value, 4.5);
    assert.equal(data.parameters['r'].value, 1.2);
    assert.ok(Math.abs(model.calculate(1.0) - 3.3) < 1e-12);
    assert.ok(model.rmse < 1e-12);
    assert.ok(Math.abs(model.rSquared - 1) < 1e-12);

    const highRes = model.getHighResData(0, 2, 5);
    assert.equal(highRes.length, 5);
    assert.ok(Math.abs(highRes[0][1] - 4.5) < 1e-12);
    assert.ok(Math.abs(highRes[4][1] - 2.1) < 1e-12);
  });

  it('met à jour customExpression lors du renommage de la courbe d\'abscisse dans App.renameCurve()', () => {
    const data = new Data();
    const I = data.addCurve('I', 'A');
    const U = data.addCurve('U', 'V');
    I.push(0, 1, 2);
    U.push(4.5, 3.3, 2.1);

    const model = new Model(I, U, 'custom', data, '#2caffe', true, 2, 'Dash', {
      customExpression: 'U0 - r*I'
    });
    model._applyParams([4.5, 1.2], model._buildData());
    data.models.push(model);

    const app = Object.create(App.prototype);
    app.data = data;
    app.symbolValidator = new SymbolValidator(data);
    app.grapher = {
      currentXCurve: 'I',
      chart: { series: [], redraw: () => {} },
      setXCurve: () => {},
      updateChart: () => {}
    };
    app.spreadsheet = { update: () => {} };
    app.uiManager = {
      updateSortUI: () => {},
      updateXAxisSelector: () => {},
      updateCalculationUI: () => {},
      updateModelPanel: () => {}
    };
    app.editor = { getValue: () => '', setValue: () => {} };

    app.renameCurve('I', 'I1', 'A');

    assert.equal(model.x.title, 'I1');
    assert.equal(model.customExpression, 'U0 - r*I1');
    assert.equal(model.getEquationString(), 'U = U0 - r·I1');
    assert.ok(Math.abs(model.calculate(1) - 3.3) < 1e-12);
  });

  it('sauvegarde et restaure un modèle personnalisé via .pw (avec compilation immédiate)', async () => {
    const data = new Data({ significantDigits: 4 });
    const I = data.addCurve('I', 'A');
    const U = data.addCurve('U', 'V');
    I.push(0, 1, 2);
    U.push(4.5, 3.3, 2.1);

    const model = new Model(I, U, 'custom', data, '#2caffe', true, 2, 'Dash', {
      customExpression: 'U0 - r*I'
    });
    model._applyParams([4.5, 1.2], model._buildData());
    data.models.push(model);

    const mockSeries = [];
    const mockChart = {
      series: mockSeries,
      get: (id) => mockSeries.find(s => s.options?.id === id),
      addSeries: (opts) => {
        const s = { name: opts.name, options: opts, data: opts.data, visible: true, setVisible() {}, setData() {}, update() {} };
        mockSeries.push(s);
        return s;
      },
      redraw: () => {},
      xAxis: [{ min: 0, max: 2, getExtremes: () => ({ min: 0, max: 2 }), setExtremes() {} }],
      yAxis: [{ min: 0, max: 5, getExtremes: () => ({ min: 0, max: 5 }), setExtremes() {} }]
    };

    const app = {
      data,
      grapher: {
        chart: mockChart,
        currentXCurve: 'I',
        hasUserZoom: false,
        setXCurve(t) { this.currentXCurve = t; },
        updateChart() {},
        setVisibilityFromList() {},
        addModelSeries(m) { Grapher.prototype.addModelSeries.call(this, m); },
        updateModelVisibility() {},
        reorderLegendByVisibility() {},
        resetZoom() {},
        clearAllAnnotations() { data.annotations = []; },
        deleteAllCurves() { mockSeries.length = 0; }
      },
      uiManager: {
        createModelPanel() {},
        updateCalculationUI() {},
        updateAllModelPanelVisibilityIcons() {},
        updateRecalculateButtonVisibility() {},
        updateModelToolVisibility() {},
        updateClearAnnotationsButtonVisibility() {},
        updateSortUI() {},
        updateXAxisSelector() {},
        resetZoomUI() {},
        resetSavedState() {}
      },
      spreadsheet: { focusFirstCell() {}, update() {}, clear() {} },
      editor: { getValue: () => '', setValue() {} },
      calculation: { angleUnit: 'rad', clear() {} },
      resetSession() {
        data.curves = [];
        data.parameters = {};
        data.models = [];
        mockSeries.length = 0;
      }
    };

    const ioManager = new IOManager(app);
    const pwJson = ioManager.generatePW();
    const parsedState = JSON.parse(pwJson);

    assert.equal(parsedState.data.models[0].type, 'custom');
    assert.equal(parsedState.data.models[0].customExpression, 'U0 - r*I');

    // Restauration dans une session vierge
    app.resetSession();
    await ioManager._processPWState(parsedState);

    assert.equal(data.models.length, 1);
    const restored = data.models[0];
    assert.equal(restored.type, 'custom');
    assert.equal(restored.customExpression, 'U0 - r*I');
    assert.equal(restored.getEquationString(), 'U = U0 - r·I');
    assert.ok(Math.abs(restored.calculate(1) - 3.3) < 1e-12);
    const pts = restored.getHighResData(0, 2, 5);
    assert.equal(pts.length, 5);
    assert.ok(Math.abs(pts[2][1] - 3.3) < 1e-12);
  });

  describe('ModelUI - Onglet Modèle personnalisé et édition', () => {
    afterEach(() => {
      global.__querySelectorOverride = null;
      global.__querySelectorAllOverride = null;
      global.__createElementOverride = null;
    });

    const createClassList = (initial = []) => {
      const set = new Set(initial);
      return {
        add: (...cls) => cls.forEach(c => set.add(c)),
        remove: (...cls) => cls.forEach(c => set.delete(c)),
        contains: (c) => set.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (set.has(c)) { set.delete(c); return false; }
            set.add(c); return true;
          }
          if (force) { set.add(c); return true; }
          set.delete(c); return false;
        }
      };
    };

    const createEl = (tag = 'div', classes = []) => {
      const listeners = {};
      return {
        tagName: tag.toUpperCase(),
        style: {},
        dataset: {},
        children: [],
        value: '',
        textContent: '',
        innerHTML: '',
        placeholder: '',
        disabled: false,
        classList: createClassList(classes),
        addEventListener(type, fn) {
          if (!listeners[type]) listeners[type] = [];
          listeners[type].push(fn);
        },
        async dispatch(type, event = {}) {
          for (const fn of (listeners[type] || [])) {
            await fn(event);
          }
        },
        appendChild(child) {
          this.children.push(child);
          if (this.tagName === 'SELECT' && this.children.length === 1 && !this.value) {
            this.value = child.value;
          }
          return child;
        },
        setAttribute() {},
        focus() {},
        querySelector: () => null,
        querySelectorAll: () => []
      };
    };

    it('permet de saisir et créer un modèle personnalisé dans l\'onglet dédié', async () => {
      const data = new Data({ significantDigits: 4 });
      const I = data.addCurve('I', 'A');
      const U = data.addCurve('U', 'V');
      I.push(0, 0.5, 1, 1.5);
      U.push(4.5, 3.9, 3.3, 2.7);

      const grapher = {
        currentXCurve: 'I',
        chart: { series: [{ name: 'U', visible: true, type: 'line' }] },
        showLoading: () => {},
        hideLoading: () => {}
      };
      const common = {
        modalManager: { closeAllModalsCalled: false, closeAllModals() { this.closeAllModalsCalled = true; } }
      };
      const addModelCalls = [];
      const app = {
        symbolValidator: new SymbolValidator(data),
        async addModel(x, y, type, options) {
          addModelCalls.push({ x, y, type, options });
          const m = new Model(I, U, type, data, '#2caffe', true, 2, 'Dash', options);
          m._applyParams([4.5, 1.2], m._buildData());
          data.models.push(m);
          return m;
        }
      };

      const ui = new UIManager(common, data, grapher, {}, {}, {});
      ui.setApp(app);
      let createdId = null;
      ui.createModelPanel = (id) => { createdId = id; };

      const addModelModal = createEl('div');
      const modelCurveSelect = createEl('select');
      const modelCurveSelectContainer = createEl('div');
      const addModelConfirmButton = createEl('button');
      const noCurveMessage = createEl('p', ['is-hidden']);
      const addModelButton = createEl('button');
      const showMoreButton = createEl('button');
      const predefinedTab = createEl('li', ['is-active']);
      const customTab = createEl('li');
      const predefinedPanel = createEl('div');
      const customPanel = createEl('div', ['is-hidden']);
      const customLhsPrefix = createEl('span');
      const customExprInput = createEl('input');
      const customErrorEl = createEl('p', ['is-hidden']);
      const customPreviewEl = createEl('div', ['is-hidden']);
      const customPreviewEqEl = createEl('div');
      const customPreviewTagsEl = createEl('div');

      const map = {
        '#add-model-modal': addModelModal,
        '#model-curve-select': modelCurveSelect,
        '#model-curve-select-container': modelCurveSelectContainer,
        '#add-model-confirm-button': addModelConfirmButton,
        '#no-curve-to-model-message': noCurveMessage,
        '#add-model-button': addModelButton,
        '#show-more-models-button': showMoreButton,
        '#model-tab-predefined': predefinedTab,
        '#model-tab-custom': customTab,
        '#model-predefined-panel': predefinedPanel,
        '#model-custom-panel': customPanel,
        '#custom-model-lhs-prefix': customLhsPrefix,
        '#custom-model-expression-input': customExprInput,
        '#custom-model-error': customErrorEl,
        '#custom-model-preview': customPreviewEl,
        '#custom-model-preview-equation': customPreviewEqEl,
        '#custom-model-preview-tags': customPreviewTagsEl
      };

      global.__querySelectorOverride = (sel) => map[sel] || createEl();
      global.__querySelectorAllOverride = () => [];
      global.__createElementOverride = (tag) => createEl(tag);

      ui.initAddModelModal();

      // 1. Ouverture de la modale
      await addModelButton.dispatch('click');
      assert.equal(predefinedTab.classList.contains('is-active'), true);
      assert.equal(customPanel.classList.contains('is-hidden'), true);
      assert.equal(customLhsPrefix.textContent, 'U =');
      assert.equal(addModelConfirmButton.disabled, true);

      // 2. Passage sur l'onglet Modèle personnalisé
      await customTab.dispatch('click');
      assert.equal(customTab.classList.contains('is-active'), true);
      assert.equal(customPanel.classList.contains('is-hidden'), false);
      assert.equal(predefinedPanel.classList.contains('is-hidden'), true);

      // 3. Saisie incomplète/invalide (oubli de *) : pas de rouge pendant la saisie
      customExprInput.value = 'U0 - rI';
      await customExprInput.dispatch('input');
      assert.equal(addModelConfirmButton.disabled, false);
      assert.equal(customErrorEl.classList.contains('is-hidden'), true);
      assert.equal(customExprInput.classList.contains('is-danger'), false);
      assert.equal(customPreviewEl.classList.contains('is-hidden'), true);

      // 3b. Clic sur Créer alors que la formule est invalide : affiche l'erreur sans fermer la modale
      await addModelConfirmButton.dispatch('click');
      assert.equal(common.modalManager.closeAllModalsCalled, false);
      assert.equal(addModelCalls.length, 0);
      assert.equal(customErrorEl.classList.contains('is-hidden'), false);
      assert.equal(customExprInput.classList.contains('is-danger'), true);
      assert.match(customErrorEl.textContent, /rI/);

      // 4. Correction vers une saisie valide : U = U0 - r*I (le rouge disparaît)
      customExprInput.value = 'U = U0 - r*I';
      await customExprInput.dispatch('input');
      assert.equal(addModelConfirmButton.disabled, false);
      assert.equal(customErrorEl.classList.contains('is-hidden'), true);
      assert.equal(customExprInput.classList.contains('is-danger'), false);
      assert.equal(customPreviewEl.classList.contains('is-hidden'), false);
      assert.equal(customPreviewEqEl.innerHTML, 'U = U0 - r·I');

      // 5. Confirmation
      await addModelConfirmButton.dispatch('click');
      assert.equal(common.modalManager.closeAllModalsCalled, true);
      assert.equal(addModelCalls.length, 1);
      assert.deepEqual(addModelCalls[0], {
        x: 'I',
        y: 'U',
        type: 'custom',
        options: { customExpression: 'U0 - r*I' }
      });
      assert.ok(createdId);
    });

    it('synchronise customExpression lorsqu\'un paramètre est renommé dans openEditModelModal', async () => {
      const data = new Data({ significantDigits: 4 });
      const I = data.addCurve('I', 'A');
      const U = data.addCurve('U', 'V');
      I.push(0, 1, 2, 3);
      U.push(4.5, 3.3, 2.1, 0.9);

      const model = new Model(I, U, 'custom', data, '#2caffe', true, 2, 'Dash', {
        customExpression: 'U0 - r*I'
      });
      model._applyParams([4.5, 1.2], model._buildData());
      data.models.push(model);

      let currentSaveBtn = null;
      const saveParent = { replaceChild: (btn) => { currentSaveBtn = btn; } };
      const saveButton = { parentNode: saveParent, cloneNode: () => ({ parentNode: saveParent, onclick: null }) };
      const parametersContainer = {
        innerHTML: '',
        children: [],
        appendChild(c) { this.children.push(c); },
        querySelectorAll(sel) {
          if (sel === 'input[data-old-name]') {
            return this.children.flatMap(c => c.inputs || []);
          }
          return [];
        }
      };

      const customExprInput = createEl('input');
      const map = {
        '#edit-model-modal': createEl('div'),
        '#model-edit-color-picker': createEl('select'),
        '#model-edit-linewidth-select': createEl('select'),
        '#model-edit-linestyle-select': createEl('select'),
        '#model-edit-borne-debut-input': createEl('input'),
        '#model-edit-borne-fin-input': createEl('input'),
        '#model-edit-borne-tout-checkbox': { checked: true },
        '#model-edit-parameters-container': parametersContainer,
        '#model-edit-save-button': saveButton,
        '#model-edit-custom-expression-section': createEl('div', ['is-hidden']),
        '#model-edit-custom-lhs-prefix': createEl('span'),
        '#model-edit-custom-expression-input': customExprInput,
        '#model-edit-custom-error': createEl('p', ['is-hidden']),
        '#model-edit-custom-tags': createEl('div')
      };

      global.__querySelectorOverride = (sel) => map[sel] || createEl();
      global.__createElementOverride = (tag) => createEl(tag);

      const grapher = {
        showLoading() {},
        hideLoading() {},
        updateModelVisibility() {},
        chart: { get: () => ({ update() {} }), redraw() {} }
      };
      const common = { modalManager: { closeAllModals() {} } };
      const ui = new UIManager(common, data, grapher, {}, {}, {});
      ui.setApp({ symbolValidator: new SymbolValidator(data) });
      ui.updateModelPanel = () => {};
      ui.updateCalculationUI = () => {};

      ui.openEditModelModal(model);
      assert.equal(customExprInput.value, 'U0 - r*I');

      parametersContainer.children = [
        { inputs: [{ value: 'E', dataset: { oldName: 'U0' } }] },
        { inputs: [{ value: 'r', dataset: { oldName: 'r' } }] }
      ];

      await currentSaveBtn.onclick();

      assert.equal(model.parameters[0].name, 'E');
      assert.equal(model.customExpression, 'E - r*I');
      assert.equal(model.getEquationString(), 'U = E - r·I');
      assert.ok(Math.abs(model.calculate(1) - 3.3) < 1e-12);
    });

    it('permet de modifier directement l\'expression d\'un modèle personnalisé dans openEditModelModal', async () => {
      const data = new Data({ significantDigits: 4 });
      const I = data.addCurve('I', 'A');
      const U = data.addCurve('U', 'V');
      I.push(0, 1, 2, 3);
      U.push(4.5, 3.3, 2.1, 0.9);

      const model = new Model(I, U, 'custom', data, '#2caffe', true, 2, 'Dash', {
        customExpression: 'U0 - r*I'
      });
      model._applyParams([4.5, 1.2], model._buildData());
      data.models.push(model);

      let fitCalled = false;
      model.fit = async () => {
        fitCalled = true;
        model._applyParams([4.5, 1.2, 0], model._buildData());
        return model;
      };

      let currentSaveBtn = null;
      const saveParent = { replaceChild: (btn) => { currentSaveBtn = btn; } };
      const saveButton = { parentNode: saveParent, cloneNode: () => ({ parentNode: saveParent, onclick: null }) };
      const parametersContainer = {
        innerHTML: '',
        children: [],
        appendChild(c) { this.children.push(c); },
        querySelectorAll(sel) {
          if (sel === 'input[data-old-name]') {
            return this.children.flatMap(c => c.inputs || []);
          }
          return [];
        }
      };

      const customExprInput = createEl('input');
      const map = {
        '#edit-model-modal': createEl('div'),
        '#model-edit-color-picker': createEl('select'),
        '#model-edit-linewidth-select': createEl('select'),
        '#model-edit-linestyle-select': createEl('select'),
        '#model-edit-borne-debut-input': createEl('input'),
        '#model-edit-borne-fin-input': createEl('input'),
        '#model-edit-borne-tout-checkbox': { checked: true },
        '#model-edit-parameters-container': parametersContainer,
        '#model-edit-save-button': saveButton,
        '#model-edit-custom-expression-section': createEl('div', ['is-hidden']),
        '#model-edit-custom-lhs-prefix': createEl('span'),
        '#model-edit-custom-expression-input': customExprInput,
        '#model-edit-custom-error': createEl('p', ['is-hidden']),
        '#model-edit-custom-tags': createEl('div')
      };

      global.__querySelectorOverride = (sel) => map[sel] || createEl();
      global.__createElementOverride = (tag) => createEl(tag);

      const grapher = {
        showLoading() {},
        hideLoading() {},
        updateModelVisibility() {},
        chart: { get: () => ({ update() {} }), redraw() {} }
      };
      const common = { modalManager: { closeAllModals() {} } };
      const ui = new UIManager(common, data, grapher, {}, {}, {});
      ui.setApp({ symbolValidator: new SymbolValidator(data) });
      ui.updateModelPanel = () => {};
      ui.updateCalculationUI = () => {};

      ui.openEditModelModal(model);
      customExprInput.value = 'E - r*I - k*I^2';
      customExprInput.oninput();

      await currentSaveBtn.onclick();

      assert.equal(fitCalled, true);
      assert.equal(model.customExpression, 'E - r*I - k*I^2');
      assert.deepEqual(model.parameters.map(p => p.name), ['E', 'r', 'k']);
      assert.equal(data.parameters['U0'], undefined, 'L\'ancien paramètre U0 doit être nettoyé');
      assert.ok(data.parameters['E']);
      assert.ok(data.parameters['k']);
    });
  });
});
