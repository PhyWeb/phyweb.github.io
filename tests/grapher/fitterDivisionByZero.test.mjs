import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerFilePath = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');
const workerCode = fs.readFileSync(workerFilePath, 'utf8');

function createWorkerSandbox() {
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
  return { sandbox, messages };
}

function evalResidualNorm(modelType, data, params) {
  const { sandbox } = createWorkerSandbox();
  const f = sandbox.getFunction(modelType);
  return sandbox.computeResidualNorm(f, data, params);
}

describe('Bug 2.2 : Modèles exp1, exp2, dampedsin, dampedcos - Protection contre division par zéro et non-finitude', () => {
  describe('1. Protection de computeResidualNorm dans fitter.worker.js : renvoi de la pénalité 1e30 au lieu de NaN / Infinity', () => {
    it('modèle exp1 : renvoie 1e30 au lieu de NaN si an[1] === 0 avec un point en x=0 (division -0/0)', () => {
      const data = [[0, 2], [1, 1]];
      const result = evalResidualNorm('exp1', data, [1, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle exp1 : renvoie 1e30 au lieu de Infinity si an[1] < 0 et très proche de 0 avec x > 0', () => {
      const data = [[1, 2], [2, 1]];
      const result = evalResidualNorm('exp1', data, [1, -1e-6]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle exp2 : renvoie 1e30 si an[1] === 0 avec un point en x=0', () => {
      const data = [[0, 0], [1, 2]];
      const result = evalResidualNorm('exp2', data, [1, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle exp2 : renvoie 1e30 si an[1] < 0 et très proche de 0 avec x > 0', () => {
      const data = [[1, 2], [2, 3]];
      const result = evalResidualNorm('exp2', data, [1, -1e-6]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle dampedsin : renvoie 1e30 si an[3] === 0 avec x=0', () => {
      const data = [[0, 0], [1, 1]];
      const result = evalResidualNorm('dampedsin', data, [1, 1, 0, 0, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle dampedsin : renvoie 1e30 si an[3] < 0 et très proche de 0 avec x > 0', () => {
      const data = [[1, 1], [2, 0.5]];
      const result = evalResidualNorm('dampedsin', data, [1, 1, 0, -1e-6, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle dampedcos : renvoie 1e30 si an[3] === 0 avec x=0', () => {
      const data = [[0, 1], [1, 0.5]];
      const result = evalResidualNorm('dampedcos', data, [1, 1, 0, 0, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });

    it('modèle dampedcos : renvoie 1e30 si an[3] < 0 et très proche de 0 avec x > 0', () => {
      const data = [[1, 1], [2, 0.5]];
      const result = evalResidualNorm('dampedcos', data, [1, 1, 0, -1e-6, 0]);
      assert.equal(result, 1e30);
      assert.equal(Number.isFinite(result), true);
    });
  });

  describe('2. Résolution complète du Worker autonome avec x = 0 et paramètres singuliers', () => {
    it('converge sans crash lors d\'un ajustement exp1 contenant x = 0 et un guess éloigné', async () => {
      const N = 25;
      const data = [];
      for (let i = 0; i < N; i++) {
        const t = (i / (N - 1)) * 1.0;
        data.push([t, 5 * Math.exp(-t / 0.2)]);
      }

      const { sandbox, messages } = createWorkerSandbox();
      await sandbox.onmessage({
        data: {
          data,
          modelType: 'exp1',
          initialGuess: [4.5, 0.05]
        }
      });

      const finalMsg = messages.find(m => m.type === 'final_result');
      assert.ok(finalMsg && finalMsg.success, `Le worker doit converger (messages: ${JSON.stringify(messages)})`);
      assert.ok(Math.abs(finalMsg.params[0] - 5.0) < 1e-4, `Amplitude a attendue ~5.0 (reçu: ${finalMsg.params[0]})`);
      assert.ok(Math.abs(finalMsg.params[1] - 0.2) < 1e-4, `Tau attendu ~0.2 (reçu: ${finalMsg.params[1]})`);
    });

    it('converge même si le paramètre de temps initial b vaut 0 (récupération par multi-start)', async () => {
      const N = 20;
      const data = [];
      for (let i = 0; i < N; i++) {
        const t = (i / (N - 1)) * 1.0;
        data.push([t, 3.5 * Math.exp(-t / 0.15)]);
      }

      const { sandbox, messages } = createWorkerSandbox();
      await sandbox.onmessage({
        data: {
          data,
          modelType: 'exp1',
          initialGuess: [3, 0]
        }
      });

      const finalMsg = messages.find(m => m.type === 'final_result');
      assert.ok(finalMsg && finalMsg.success, 'Le worker doit récupérer et converger malgré initialGuess b = 0');
      assert.ok(Math.abs(finalMsg.params[0] - 3.5) < 1e-4);
      assert.ok(Math.abs(finalMsg.params[1] - 0.15) < 1e-4);
    });

    it('renvoie un message error propre si le modèle ne peut pas évaluer les données (NaN systématique)', async () => {
      const { sandbox, messages } = createWorkerSandbox();
      await sandbox.onmessage({
        data: {
          data: [[0, 1], [1, 2], [2, 3]],
          modelType: 'custom',
          initialGuess: [1],
          compiledBody: 'Math.log(-1) + a[0] * x',
          isLinear: false,
          paramCount: 1
        }
      });

      const errMsg = messages.find(m => m.type === 'error');
      assert.ok(errMsg, 'Le worker doit poster un message error');
      assert.equal(errMsg.success, false);
      assert.ok(typeof errMsg.error === 'string' && errMsg.error.length > 0);
    });
  });
});
