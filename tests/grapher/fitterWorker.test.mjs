import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Data, { Model } from '../../grapher/modules/data.js';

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
  sandbox.console = {
    error: () => {},
    warn: () => {},
    log: () => {}
  };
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

describe('fitter.worker.js - Solveur autonome et gestion des erreurs', () => {
  it('effectue le calcul linéaire exact et poste final_result sans aucune dépendance externe', async () => {
    const { self, messages } = createWorkerSandbox();

    assert.equal(typeof self.onmessage, 'function', 'self.onmessage doit être défini par le worker');

    await self.onmessage({
      data: {
        data: [[1, 2], [2, 4], [3, 6]],
        modelType: 'linear',
        initialGuess: [1]
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'final_result');
    assert.equal(messages[0].success, true);
    assert.ok(Math.abs(messages[0].params[0] - 2.0) < 1e-12);
  });

  it('effectue un ajustement non linéaire (exp1) et poste final_result', async () => {
    const { self, messages } = createWorkerSandbox();
    const data = Array.from({ length: 15 }, (_, i) => {
      const t = i * 0.1;
      return [t, 4.0 * Math.exp(-t / 0.5)];
    });

    await self.onmessage({
      data: {
        data,
        modelType: 'exp1',
        initialGuess: [3.5, 0.3]
      }
    });

    const finalMsg = messages.find(m => m.type === 'final_result');
    assert.ok(finalMsg, 'Le worker doit poster final_result');
    assert.equal(finalMsg.success, true);
    assert.ok(Math.abs(finalMsg.params[0] - 4.0) < 1e-6);
    assert.ok(Math.abs(finalMsg.params[1] - 0.5) < 1e-6);
  });

  it('poste un message d\'erreur si le type de modèle est inconnu', async () => {
    const { self, messages } = createWorkerSandbox();

    await self.onmessage({
      data: {
        data: [[1, 2], [2, 4]],
        modelType: 'unknown_model',
        initialGuess: [1]
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    assert.equal(messages[0].success, false);
    assert.ok(messages[0].error.includes('unknown_model'));
  });

  it('poste un message d\'erreur si les données sont vides ou insuffisantes', async () => {
    const { self, messages } = createWorkerSandbox();

    await self.onmessage({
      data: {
        data: [],
        modelType: 'linear',
        initialGuess: [1]
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    assert.equal(messages[0].success, false);
  });

  it('poste un message d\'erreur explicite si un modèle logarithmique n\'a pas assez de points x > 0', async () => {
    const { self, messages } = createWorkerSandbox();

    await self.onmessage({
      data: {
        data: [[-2, 1], [-1, 2], [0, 3]],
        modelType: 'ln',
        initialGuess: [1, 1]
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    assert.equal(messages[0].success, false);
    assert.match(messages[0].error, /x > 0|logarithmique/i);
  });

  it('poste un message d\'erreur propre si une expression personnalisée lève une exception', async () => {
    const { self, messages } = createWorkerSandbox();

    await self.onmessage({
      data: {
        data: [[1, 2], [2, 4]],
        modelType: 'custom',
        initialGuess: [1],
        compiledBody: '(() => { throw new Error("Erreur interne simulée"); })()',
        isLinear: false,
        paramCount: 1
      }
    });

    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'error');
    assert.equal(messages[0].success, false);
    assert.equal(messages[0].error, 'Erreur interne simulée');
  });
});

describe('Model.fit() - Intégration et gestion des réponses du Worker', () => {
  let originalWorker;
  let dispatchedEvents = [];
  const eventListener = (e) => {
    dispatchedEvents.push(e.type);
  };

  class MockWorkerInstance {
    constructor(scriptPath) {
      this.scriptPath = scriptPath;
      this.onmessage = null;
      this.onerror = null;
      this.terminated = false;
      MockWorkerInstance.latestInstance = this;
    }

    postMessage(data) {
      this.postedData = data;
      if (MockWorkerInstance.onPostMessage) {
        MockWorkerInstance.onPostMessage(this, data);
      }
    }

    terminate() {
      this.terminated = true;
    }
  }

  beforeEach(() => {
    originalWorker = global.Worker;
    global.Worker = MockWorkerInstance;
    MockWorkerInstance.latestInstance = null;
    MockWorkerInstance.onPostMessage = null;
    dispatchedEvents = [];
    document.addEventListener('model-fit-start', eventListener);
    document.addEventListener('model-fit-end', eventListener);
  });

  afterEach(() => {
    global.Worker = originalWorker;
    document.removeEventListener('model-fit-start', eventListener);
    document.removeEventListener('model-fit-end', eventListener);
  });

  const createTestModel = () => {
    const x = [1, 2, 3];
    const y = [2, 4, 6];
    const mockData = {
      parameters: {},
      curves: []
    };
    return new Model(x, y, 'linear', mockData);
  };

  it('doit rejeter la promesse model.fit() et déclencher model-fit-end si le worker renvoie une erreur', async () => {
    MockWorkerInstance.onPostMessage = (worker) => {
      setTimeout(() => {
        worker.onmessage({
          data: {
            type: 'error',
            success: false,
            error: "L'ajustement du modèle n'a pas pu converger sur ces données."
          }
        });
      }, 5);
    };

    const model = createTestModel();
    await assert.rejects(
      async () => {
        await model.fit();
      },
      (err) => {
        assert.equal(err.message, "L'ajustement du modèle n'a pas pu converger sur ces données.");
        return true;
      }
    );

    assert.equal(model.activeWorker, null, 'activeWorker doit être réinitialisé à null');
    assert.ok(dispatchedEvents.includes('model-fit-start'), 'model-fit-start doit avoir été émis');
    assert.ok(dispatchedEvents.includes('model-fit-end'), 'model-fit-end doit avoir été émis même en cas d\'erreur');
    assert.equal(MockWorkerInstance.latestInstance.terminated, true, 'Le worker doit être terminé pour éviter les fuites');
  });

  it('doit résoudre la promesse model.fit(), terminer le worker et déclencher model-fit-end en cas de succès', async () => {
    MockWorkerInstance.onPostMessage = (worker) => {
      setTimeout(() => {
        worker.onmessage({
          data: {
            type: 'final_result',
            success: true,
            params: [2.0]
          }
        });
      }, 5);
    };

    const model = createTestModel();
    const result = await model.fit();

    assert.equal(result, model);
    assert.equal(model.activeWorker, null);
    assert.ok(dispatchedEvents.includes('model-fit-start'));
    assert.ok(dispatchedEvents.includes('model-fit-end'));
    assert.equal(MockWorkerInstance.latestInstance.terminated, true, 'Le worker doit être terminé après le résultat final');
  });

  it('instancie le Worker avec une URL absolue résolue via import.meta.url', async () => {
    MockWorkerInstance.onPostMessage = (worker) => {
      setTimeout(() => {
        worker.onmessage({
          data: {
            type: 'final_result',
            success: true,
            params: [2.0]
          }
        });
      }, 5);
    };

    const model = createTestModel();
    await model.fit();

    assert.ok(MockWorkerInstance.latestInstance, 'Une instance de Worker doit avoir été créée');
    const workerScript = MockWorkerInstance.latestInstance.scriptPath;
    const expectedUrl = new URL('../../grapher/modules/fitter.worker.js', import.meta.url).href;
    assert.equal(new URL(workerScript).href, expectedUrl, 'Le chemin du Worker doit être résolu via import.meta.url');
  });

  it('démontre que si le worker ne renvoie aucun message, la promesse reste bloquée', async () => {
    MockWorkerInstance.onPostMessage = () => {};

    const model = createTestModel();
    let isSettled = false;
    model.fit().then(() => { isSettled = true; }, () => { isSettled = true; });

    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.equal(isSettled, false, 'Sans message du worker, la promesse ne se résout ni ne se rejette jamais');
    assert.notEqual(model.activeWorker, null, 'Le worker reste actif indéfiniment');
    assert.equal(dispatchedEvents.includes('model-fit-end'), false, 'model-fit-end n\'est jamais émis et l\'UI reste bloquée');
  });
});
