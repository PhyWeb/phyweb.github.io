import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Data, { Model } from '../../grapher/modules/data.js';
import { estimateInitialGuess } from '../../grapher/modules/models/modelInitialGuess.js';
import { getModelFunction } from '../../grapher/modules/models/modelDefinitions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerFilePath = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');
const workerCode = fs.readFileSync(workerFilePath, 'utf8');

async function runWorkerFit(modelType, data, initialGuess) {
  const messages = [];
  const sandbox = {
    self: null,
    postMessage: (msg) => messages.push(msg),
    console: { error: () => {}, warn: () => {}, log: () => {} },
    Math,
    Number,
    Array,
    Promise,
    Error,
    Function
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(workerCode, context);

  const guess = initialGuess !== undefined ? initialGuess : estimateInitialGuess(modelType, data);
  await sandbox.onmessage({
    data: { data, modelType, initialGuess: guess }
  });

  return {
    messages,
    finalMsg: messages.find(m => m.type === 'final_result') || null,
    errorMsg: messages.find(m => m.type === 'error') || null
  };
}

function computeRMSE(modelType, params, data) {
  const f = getModelFunction(modelType);
  let sum = 0;
  let count = 0;
  for (const [x, y] of data) {
    const pred = f(params, x);
    if (!Number.isFinite(pred)) continue;
    sum += (y - pred) * (y - pred);
    count++;
  }
  return count > 0 ? Math.sqrt(sum / count) : Infinity;
}

// Bruit déterministe (PRNG LCG simple) pour des tests 100 % reproductibles
function createDeterministicNoise(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1; // dans [-1, 1]
  };
}

describe('fitter.worker.js - Couverture complète des 12 modèles prédéfinis (solveur maison)', () => {
  describe('1. Données exactes : les 12 modèles prédéfinis', () => {
    const cases = [
      {
        type: 'linear',
        trueParams: [3.25],
        xs: [0, 1, 2, 3, 4, 5],
        tol: 1e-11
      },
      {
        type: 'affine',
        trueParams: [-2.4, 7.8],
        xs: [-2, -1, 0, 1, 2, 3, 4],
        tol: 1e-11
      },
      {
        type: 'quadratic',
        trueParams: [-4.905, 12.0, 1.5],
        xs: [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0],
        tol: 1e-10
      },
      {
        type: 'power',
        trueParams: [2.5, 1.75],
        xs: [0.5, 1, 1.5, 2, 3, 4, 5],
        tol: 1e-6
      },
      {
        type: 'exp1',
        trueParams: [6.0, 0.25],
        xs: Array.from({ length: 20 }, (_, i) => i * 0.05),
        tol: 1e-6
      },
      {
        type: 'exp2',
        trueParams: [12.0, 0.002],
        xs: Array.from({ length: 20 }, (_, i) => i * 0.0005),
        tol: 1e-5
      },
      {
        type: 'ln',
        trueParams: [4.2, -1.5],
        xs: [0.5, 1, 2, 4, 8, 16],
        tol: 1e-11
      },
      {
        type: 'log',
        trueParams: [20.0, 3.0],
        xs: [1, 10, 100, 1000, 10000],
        tol: 1e-10
      },
      {
        type: 'sin',
        trueParams: [3.5, 4.0, 0.6, -1.2],
        xs: Array.from({ length: 40 }, (_, i) => (i / 39) * 3.0),
        tol: 1e-5
      },
      {
        type: 'cos',
        trueParams: [2.0, 5.0, -0.8, 0.5],
        xs: Array.from({ length: 40 }, (_, i) => (i / 39) * 3.0),
        tol: 1e-5
      },
      {
        type: 'dampedsin',
        trueParams: [4.0, 10.0, 0.4, 0.8, 0.2],
        xs: Array.from({ length: 60 }, (_, i) => (i / 59) * 2.0),
        tol: 1e-4
      },
      {
        type: 'dampedcos',
        trueParams: [5.0, 12.0, -0.5, 0.6, -0.3],
        xs: Array.from({ length: 60 }, (_, i) => (i / 59) * 2.0),
        tol: 1e-4
      }
    ];

    for (const tc of cases) {
      it(`ajuste exactement le modèle "${tc.type}"`, async () => {
        const f = getModelFunction(tc.type);
        const data = tc.xs.map(x => [x, f(tc.trueParams, x)]);

        const { finalMsg, errorMsg } = await runWorkerFit(tc.type, data);
        assert.equal(errorMsg, null, `Erreur inattendue pour ${tc.type}: ${errorMsg?.error}`);
        assert.ok(finalMsg && finalMsg.success, `Le fit ${tc.type} doit réussir`);
        assert.equal(finalMsg.params.length, tc.trueParams.length);

        const rmse = computeRMSE(tc.type, finalMsg.params, data);
        assert.ok(rmse < tc.tol, `RMSE trop élevé pour ${tc.type}: ${rmse} (params=${finalMsg.params})`);

        for (let i = 0; i < tc.trueParams.length; i++) {
          assert.ok(
            Math.abs(finalMsg.params[i] - tc.trueParams[i]) < tc.tol * 10,
            `${tc.type} param[${i}] attendu=${tc.trueParams[i]}, reçu=${finalMsg.params[i]}`
          );
        }
      });
    }
  });

  describe('2. Données bruitées réalistes (TP de physique)', () => {
    it('ajuste une décharge RC bruitée (exp1) à l\'échelle des millisecondes', async () => {
      const rand = createDeterministicNoise(101);
      const data = Array.from({ length: 30 }, (_, i) => {
        const t = (i / 29) * 0.01;
        return [t, 5.0 * Math.exp(-t / 0.002) + rand() * 0.05];
      });

      const { finalMsg } = await runWorkerFit('exp1', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 5.0) < 0.1, `U0 reçu=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 0.002) < 1e-4, `tau reçu=${finalMsg.params[1]}`);
    });

    it('ajuste un oscillateur RLC amorti bruité (dampedcos)', async () => {
      const rand = createDeterministicNoise(202);
      const data = Array.from({ length: 80 }, (_, i) => {
        const t = (i / 79) * 0.02;
        return [t, 4.0 * Math.cos(1000 * t + 0.3) * Math.exp(-t / 0.006) + 0.5 + rand() * 0.08];
      });

      const { finalMsg } = await runWorkerFit('dampedcos', data);
      assert.ok(finalMsg && finalMsg.success);
      const [a, b, c, d, e] = finalMsg.params;
      assert.ok(a > 0 && Math.abs(a - 4.0) < 0.2, `a reçu=${a}`);
      assert.ok(b > 0 && Math.abs(b - 1000) < 10, `b reçu=${b}`);
      assert.ok(c >= -Math.PI && c <= Math.PI, `phase c normalisée dans [-pi, pi] (reçu=${c})`);
      assert.ok(Math.abs(d - 0.006) < 0.001, `d reçu=${d}`);
      assert.ok(Math.abs(e - 0.5) < 0.1, `e reçu=${e}`);
    });

    it('ajuste une loi de puissance bruitée avec point x = 0 (y = 2 * x^2)', async () => {
      const rand = createDeterministicNoise(303);
      const data = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4].map(x => [x, 2 * x * x + rand() * 0.05]);

      const { finalMsg } = await runWorkerFit('power', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 2.0) < 0.1, `a reçu=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 2.0) < 0.05, `b reçu=${finalMsg.params[1]}`);
    });
  });

  describe('3. Filtrage hors domaine (x <= 0) et cohérence RMSE / R²', () => {
    it('ajuste ln sur un tableau commençant à x = 0 en filtrant x <= 0', async () => {
      const data = [
        [0, 999], // point hors domaine (classique en début de tableau de TP)
        [1, 2.0],
        [Math.E, 5.0],
        [Math.E * Math.E, 8.0],
        [Math.exp(3), 11.0]
      ]; // y = 3*ln(x) + 2 sur x > 0

      const { finalMsg, errorMsg } = await runWorkerFit('ln', data);
      assert.equal(errorMsg, null);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 3.0) < 1e-10, `a reçu=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 2.0) < 1e-10, `b reçu=${finalMsg.params[1]}`);

      // Vérifie aussi que Model.calculateRMSE et calculateRSquared ignorent x = 0 au lieu de retourner null
      const model = new Model(data.map(p => p[0]), data.map(p => p[1]), 'ln', { parameters: {}, curves: [] });
      model._applyParams(finalMsg.params, data);
      assert.notEqual(model.rmse, null, 'RMSE ne doit pas devenir null à cause d\'un point x = 0');
      assert.notEqual(model.rSquared, null, 'R² ne doit pas devenir null à cause d\'un point x = 0');
      assert.ok(model.rmse < 1e-10, `RMSE attendu ~0 (reçu=${model.rmse})`);
      assert.ok(Math.abs(model.rSquared - 1) < 1e-10, `R² attendu ~1 (reçu=${model.rSquared})`);
    });

    it('ajuste log sur un tableau contenant des valeurs x <= 0 tant qu\'il reste >= 2 points x > 0', async () => {
      const data = [[-1, 0], [0, 0], [1, 3], [10, 23], [100, 43]]; // y = 20*log10(x) + 3

      const { finalMsg } = await runWorkerFit('log', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 20.0) < 1e-10);
      assert.ok(Math.abs(finalMsg.params[1] - 3.0) < 1e-10);
    });

    it('échoue proprement pour quadratic avec seulement 2 points', async () => {
      const { finalMsg, errorMsg } = await runWorkerFit('quadratic', [[1, 2], [2, 5]]);
      assert.equal(finalMsg, null);
      assert.ok(errorMsg && errorMsg.success === false);
      assert.match(errorMsg.error, /3 points|Pas assez/i);
    });
  });

  describe('4. Ordres de grandeur extrêmes et protocole partial_update', () => {
    it('ajuste une parabole avec des abscisses en microsecondes (1e-6) et ordonnées en milliers', async () => {
      const xs = [0, 1e-6, 2e-6, 3e-6, 4e-6, 5e-6];
      const trueA = 2e14;
      const trueB = -5e8;
      const trueC = 1200;
      const data = xs.map(x => [x, trueA * x * x + trueB * x + trueC]);

      const { finalMsg } = await runWorkerFit('quadratic', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - trueA) / trueA < 1e-9);
      assert.ok(Math.abs(finalMsg.params[1] - trueB) / Math.abs(trueB) < 1e-9);
      assert.ok(Math.abs(finalMsg.params[2] - trueC) / trueC < 1e-9);
    });

    it('émet au moins un message partial_update lors d\'un ajustement non linéaire', async () => {
      const data = Array.from({ length: 30 }, (_, i) => {
        const t = (i / 29) * 1.0;
        return [t, 5 * Math.exp(-t / 0.2)];
      });

      const { messages, finalMsg } = await runWorkerFit('exp1', data, [4.0, 0.1]);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(messages.some(m => m.type === 'partial_update'), 'Un partial_update doit être émis pour supporter stopFit()');
    });
  });
});
