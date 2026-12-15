import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Data, { Model } from '../../grapher/modules/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerFilePath = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');
const workerCode = fs.readFileSync(workerFilePath, 'utf8');

async function fitWithWorker(modelType, data, initialGuess) {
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

  await sandbox.onmessage({
    data: { data, modelType, initialGuess }
  });

  const finalMsg = messages.find(m => m.type === 'final_result');
  assert.ok(finalMsg && finalMsg.success, `Échec du fit ${modelType}: ${JSON.stringify(messages)}`);
  return finalMsg.params;
}

describe('Convergence du solveur maison et estimation de phase initiale (_estimateInitialGuess)', () => {
  const mockData = { parameters: {}, curves: [] };

  it('converge même avec un guess naïf (c = 0) sur une oscillation amortie en opposition grâce au multi-start', async () => {
    const N = 80;
    const data = [];
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 1.0;
      data.push([t, -5 * Math.cos(20 * t) * Math.exp(-t / 0.3)]);
    }

    const guessNaive = [5.0, 20.0, 0, 1.0, 0];
    const res = await fitWithWorker('dampedcos', data, guessNaive);

    const fCase = (an, x) => an[0] * Math.cos(an[1] * x + an[2]) * Math.exp(-x / an[3]) + an[4];
    const rmse = Math.sqrt(data.reduce((s, [x, y]) => s + Math.pow(y - fCase(res, x), 2), 0) / N);
    assert.ok(rmse < 1e-5, `RMSE après fit doit être négligeable (reçu: ${rmse})`);
    assert.ok(Math.abs(res[0] - 5.0) < 1e-3, `Amplitude positive a attendue ~5.0 (reçu: ${res[0]})`);
    assert.ok(Math.abs(res[1] - 20.0) < 1e-3, `Pulsation b attendue ~20.0 (reçu: ${res[1]})`);
    assert.ok(Math.abs(res[3] - 0.3) < 1e-3, `Temps d'amortissement attendu ~0.3 (reçu: ${res[3]})`);
  });

  it('avec l\'estimation de Model._estimateInitialGuess(), le solveur converge parfaitement sur l\'opposition de phase', async () => {
    const N = 80;
    const data = [];
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 1.0;
      data.push([t, -5 * Math.cos(20 * t) * Math.exp(-t / 0.3)]);
    }

    const model = new Model([], [], 'dampedcos', mockData);
    const guess = model._estimateInitialGuess(data);

    // Vérification que le guess estime bien la phase opposée
    const phaseError = Math.min(Math.abs(guess[2] - Math.PI), Math.abs(guess[2] + Math.PI));
    assert.ok(phaseError < 0.2, `La phase initiale estimée c doit être proche de ±pi (reçu: ${guess[2]})`);

    const res = await fitWithWorker('dampedcos', data, guess);

    const fCase = (an, x) => an[0] * Math.cos(an[1] * x + an[2]) * Math.exp(-x / an[3]) + an[4];
    const rmse = Math.sqrt(data.reduce((s, [x, y]) => s + Math.pow(y - fCase(res, x), 2), 0) / N);
    assert.ok(rmse < 1e-5, `RMSE après fit doit être négligeable (reçu: ${rmse})`);
    assert.ok(Math.abs(res[0] - 5.0) < 1e-3, `Amplitude positive a attendue ~5.0 (reçu: ${res[0]})`);
    assert.ok(Math.abs(res[1] - 20.0) < 1e-3, `Pulsation b attendue ~20.0 (reçu: ${res[1]})`);
    assert.ok(Math.abs(res[3] - 0.3) < 1e-3, `Temps d'amortissement attendu ~0.3 (reçu: ${res[3]})`);
  });

  it('converge correctement pour sinus en opposition y = -3*sin(6*t) amorti', async () => {
    const N = 60;
    const data = [];
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 3.0;
      data.push([t, -3 * Math.sin(6 * t) * Math.exp(-t)]);
    }

    const model = new Model([], [], 'dampedsin', mockData);
    const guess = model._estimateInitialGuess(data);
    const res = await fitWithWorker('dampedsin', data, guess);

    const fCase = (an, x) => an[0] * Math.sin(an[1] * x + an[2]) * Math.exp(-x / an[3]) + an[4];
    const rmse = Math.sqrt(data.reduce((s, [x, y]) => s + Math.pow(y - fCase(res, x), 2), 0) / N);
    assert.ok(rmse < 1e-5, `RMSE après fit doit être négligeable (reçu: ${rmse})`);
    assert.ok(Math.abs(res[0] - 3.0) < 1e-3, `Amplitude positive attendue ~3.0 (reçu: ${res[0]})`);
    assert.ok(Math.abs(res[1] - 6.0) < 1e-3, `Pulsation attendue ~6.0 (reçu: ${res[1]})`);
    assert.ok(Math.abs(res[3] - 1.0) < 1e-3, `Temps d'amortissement attendu ~1.0 (reçu: ${res[3]})`);
  });
});
