import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimateInitialGuess } from '../../grapher/modules/models/modelInitialGuess.js';
import { getModelFunction } from '../../grapher/modules/models/modelDefinitions.js';
import { parseCustomModelExpression } from '../../grapher/modules/models/customModel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerFilePath = path.resolve(__dirname, '../../grapher/modules/fitter.worker.js');
const workerCode = fs.readFileSync(workerFilePath, 'utf8');

async function fitPredefined(modelType, data, initialGuess) {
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
  const t0 = performance.now();
  await sandbox.onmessage({
    data: { data, modelType, initialGuess: guess }
  });
  const elapsedMs = performance.now() - t0;

  return {
    messages,
    elapsedMs,
    finalMsg: messages.find(m => m.type === 'final_result') || null,
    errorMsg: messages.find(m => m.type === 'error') || null
  };
}

async function fitCustom(expression, xTitle, yTitle, data) {
  const parsed = parseCustomModelExpression(expression, { xTitle, yTitle });
  assert.equal(parsed.isValid, true, `Expression invalide "${expression}": ${parsed.error}`);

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

  const t0 = performance.now();
  await sandbox.onmessage({
    data: {
      data,
      modelType: 'custom',
      initialGuess: new Array(parsed.paramNames.length).fill(1),
      compiledBody: parsed.compiledBody,
      isLinear: parsed.isLinear,
      paramCount: parsed.paramNames.length
    }
  });
  const elapsedMs = performance.now() - t0;

  return {
    parsed,
    messages,
    elapsedMs,
    finalMsg: messages.find(m => m.type === 'final_result') || null,
    errorMsg: messages.find(m => m.type === 'error') || null
  };
}

function calcR2(fn, params, data) {
  const vals = [];
  for (const [x, y] of data) {
    const p = fn(params, x);
    if (!Number.isFinite(p)) continue;
    vals.push([y, p]);
  }
  if (vals.length < 2) return -Infinity;
  const meanY = vals.reduce((s, [y]) => s + y, 0) / vals.length;
  let ssTot = 0;
  let ssRes = 0;
  for (const [y, p] of vals) {
    ssTot += (y - meanY) * (y - meanY);
    ssRes += (y - p) * (y - p);
  }
  return ssTot === 0 ? (ssRes === 0 ? 1 : 0) : 1 - ssRes / ssTot;
}

function calcRMSE(fn, params, data) {
  let sum = 0;
  let count = 0;
  for (const [x, y] of data) {
    const p = fn(params, x);
    if (!Number.isFinite(p)) continue;
    sum += (y - p) * (y - p);
    count++;
  }
  return count > 0 ? Math.sqrt(sum / count) : Infinity;
}

function makeNoise(seed = 12345) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

describe('Batterie de tests de régression — Modèles prédéfinis (cas difficiles & physiques)', () => {
  describe('Linéaires : linear, affine, quadratic, ln, log', () => {
    it('quadratic sur abscisses fortement décalées (x dans [2020, 2025])', async () => {
      const xs = [2020, 2021, 2022, 2023, 2024, 2025];
      const f = (x) => 0.5 * (x - 2020) * (x - 2020) - 2 * (x - 2020) + 10;
      const data = xs.map(x => [x, f(x)]);
      const { finalMsg } = await fitPredefined('quadratic', data);
      assert.ok(finalMsg && finalMsg.success);
      const rmse = calcRMSE(getModelFunction('quadratic'), finalMsg.params, data);
      assert.ok(rmse < 1e-6, `RMSE trop grand sur abscisses décalées: ${rmse}`);
    });

    it('affine et quadratic sur données constantes (pente nulle)', async () => {
      const data = [1, 2, 3, 4, 5].map(x => [x, 7.5]);
      const resAff = await fitPredefined('affine', data);
      assert.ok(resAff.finalMsg && resAff.finalMsg.success);
      assert.ok(Math.abs(resAff.finalMsg.params[0]) < 1e-12);
      assert.ok(Math.abs(resAff.finalMsg.params[1] - 7.5) < 1e-12);

      const resQuad = await fitPredefined('quadratic', data);
      assert.ok(resQuad.finalMsg && resQuad.finalMsg.success);
      assert.ok(Math.abs(resQuad.finalMsg.params[0]) < 1e-12);
      assert.ok(Math.abs(resQuad.finalMsg.params[1]) < 1e-12);
      assert.ok(Math.abs(resQuad.finalMsg.params[2] - 7.5) < 1e-12);
    });

    it('log décroissant à très petites concentrations (chimie : pH = -log10(c))', async () => {
      const cs = [1e-6, 5e-6, 1e-5, 5e-5, 1e-4, 1e-3, 1e-2];
      const data = cs.map(c => [c, -Math.log10(c)]);
      const { finalMsg } = await fitPredefined('log', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - (-1)) < 1e-10);
      assert.ok(Math.abs(finalMsg.params[1]) < 1e-10);
    });
  });

  describe('Puissance (power) : lois de Boyle-Mariotte, Kepler, amplitude négative', () => {
    it('exposant négatif (Boyle-Mariotte P = 101325 * V^-1)', async () => {
      const vs = [0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0];
      const data = vs.map(v => [v, 101325 * Math.pow(v, -1)]);
      const { finalMsg } = await fitPredefined('power', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 101325) / 101325 < 1e-5, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - (-1)) < 1e-5, `b=${finalMsg.params[1]}`);
    });

    it('loi en 1/r² (E = 9e9 * r^-2) avec un point x = 0 parasite', async () => {
      const data = [[0, 0], [0.1, 9e11], [0.2, 2.25e11], [0.5, 3.6e10], [1.0, 9e9], [2.0, 2.25e9]];
      const { finalMsg } = await fitPredefined('power', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 9e9) / 9e9 < 1e-4, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - (-2)) < 1e-4, `b=${finalMsg.params[1]}`);
    });

    it('loi de Kepler (T = 2.5 * a^1.5) bruitée', async () => {
      const rand = makeNoise(11);
      const data = [0.4, 0.7, 1.0, 1.5, 5.2, 9.5, 19.2].map(a => [a, 2.5 * Math.pow(a, 1.5) * (1 + 0.01 * rand())]);
      const { finalMsg } = await fitPredefined('power', data);
      assert.ok(finalMsg && finalMsg.success);
      const fn = getModelFunction('power');
      const rmseFit = calcRMSE(fn, finalMsg.params, data);
      const rmseTrue = calcRMSE(fn, [2.5, 1.5], data);
      assert.ok(rmseFit <= rmseTrue + 1e-9, `Le fit doit atteindre au moins le résidu des vrais paramètres (fit=${rmseFit}, true=${rmseTrue})`);
      assert.ok(calcR2(fn, finalMsg.params, data) > 0.9995);
      assert.ok(Math.abs(finalMsg.params[1] - 1.5) < 0.03, `b=${finalMsg.params[1]}`);
    });

    it('amplitude négative (y = -3.5 * x^1.8)', async () => {
      const data = [0.5, 1, 2, 3, 4, 5].map(x => [x, -3.5 * Math.pow(x, 1.8)]);
      const { finalMsg } = await fitPredefined('power', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - (-3.5)) < 1e-4, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 1.8) < 1e-4, `b=${finalMsg.params[1]}`);
    });
  });

  describe('Exponentielles (exp1, exp2) : échelles extrêmes, fenêtres tronquées, croissance, bruit', () => {
    it('exp1 très rapide (tau = 10 µs) et très lent (tau = 5000 s)', async () => {
      const fastData = Array.from({ length: 25 }, (_, i) => {
        const t = i * 2e-6;
        return [t, 8.0 * Math.exp(-t / 1e-5)];
      });
      const resFast = await fitPredefined('exp1', fastData);
      assert.ok(resFast.finalMsg && resFast.finalMsg.success);
      assert.ok(Math.abs(resFast.finalMsg.params[0] - 8.0) < 1e-4);
      assert.ok(Math.abs(resFast.finalMsg.params[1] - 1e-5) < 1e-9);

      const slowData = Array.from({ length: 25 }, (_, i) => {
        const t = i * 1000;
        return [t, 250 * Math.exp(-t / 5000)];
      });
      const resSlow = await fitPredefined('exp1', slowData);
      assert.ok(resSlow.finalMsg && resSlow.finalMsg.success);
      assert.ok(Math.abs(resSlow.finalMsg.params[0] - 250) < 1e-3);
      assert.ok(Math.abs(resSlow.finalMsg.params[1] - 5000) < 1e-2);
    });

    it('exp1 croissance exponentielle (b < 0 : y = 1.5 * exp(+x/4))', async () => {
      const data = Array.from({ length: 20 }, (_, i) => [i * 0.5, 1.5 * Math.exp(i * 0.5 / 4)]);
      const { finalMsg } = await fitPredefined('exp1', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 1.5) < 1e-4, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - (-4.0)) < 1e-4, `b=${finalMsg.params[1]}`);
    });

    it('exp1 bruité où certains points de queue deviennent légèrement négatifs', async () => {
      const rand = makeNoise(22);
      const data = Array.from({ length: 40 }, (_, i) => {
        const t = (i / 39) * 1.5;
        return [t, 5.0 * Math.exp(-t / 0.2) + rand() * 0.15];
      });
      const { finalMsg } = await fitPredefined('exp1', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 5.0) < 0.25, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 0.2) < 0.02, `b=${finalMsg.params[1]}`);
    });

    it('exp2 fenêtre tronquée avant le plateau (t dans [0, 1.2*tau])', async () => {
      const tau = 0.05;
      const data = Array.from({ length: 20 }, (_, i) => {
        const t = (i / 19) * (1.2 * tau);
        return [t, 10.0 * (1 - Math.exp(-t / tau))];
      });
      const { finalMsg } = await fitPredefined('exp2', data);
      assert.ok(finalMsg && finalMsg.success);
      assert.ok(Math.abs(finalMsg.params[0] - 10.0) < 1e-3, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - tau) < 1e-5, `b=${finalMsg.params[1]}`);
    });
  });

  describe('Périodiques (sin, cos) : peu/beaucoup de périodes, grand offset, HF, pas irrégulier', () => {
    it('sin sur moins d\'une période (0.7 période)', async () => {
      const data = Array.from({ length: 25 }, (_, i) => {
        const t = (i / 24) * 0.7;
        return [t, 3.0 * Math.sin(2 * Math.PI * t + 0.5) + 1.0];
      });
      const { finalMsg } = await fitPredefined('sin', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('sin'), finalMsg.params, data);
      assert.ok(r2 > 0.9999, `R²=${r2}, params=${finalMsg.params}`);
    });

    it('cos sur 8 périodes complètes (haute fréquence 1 kHz)', async () => {
      const f0 = 1000;
      const omega = 2 * Math.PI * f0;
      const data = Array.from({ length: 160 }, (_, i) => {
        const t = (i / 159) * 0.008;
        return [t, 2.5 * Math.cos(omega * t - 1.1) + 0.4];
      });
      const { finalMsg } = await fitPredefined('cos', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('cos'), finalMsg.params, data);
      assert.ok(r2 > 0.9999, `R²=${r2}, params=${finalMsg.params}`);
      assert.ok(Math.abs(finalMsg.params[1] - omega) / omega < 1e-3, `omega=${finalMsg.params[1]}`);
    });

    it('sin avec grand offset continu (d = 100, a = 2) et abscisses décalées [10, 12]', async () => {
      const data = Array.from({ length: 50 }, (_, i) => {
        const t = 10 + (i / 49) * 2.0;
        return [t, 2.0 * Math.sin(5.0 * t + 1.2) + 100.0];
      });
      const { finalMsg } = await fitPredefined('sin', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('sin'), finalMsg.params, data);
      assert.ok(r2 > 0.9999, `R²=${r2}, params=${finalMsg.params}`);
      assert.ok(Math.abs(finalMsg.params[0] - 2.0) < 1e-3, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[3] - 100.0) < 1e-3, `d=${finalMsg.params[3]}`);
    });

    it('sin bruité avec pas d\'échantillonnage irrégulier', async () => {
      const rand = makeNoise(33);
      const xs = Array.from({ length: 45 }, (_, i) => (i / 44) * 4.0 + 0.03 * rand()).sort((a, b) => a - b);
      const data = xs.map(t => [t, 4.0 * Math.sin(3.2 * t - 0.7) + 1.5 + 0.2 * rand()]);
      const { finalMsg } = await fitPredefined('sin', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('sin'), finalMsg.params, data);
      assert.ok(r2 > 0.99, `R²=${r2}, params=${finalMsg.params}`);
    });
  });

  describe('Oscillations amorties (dampedsin, dampedcos) : amortissement fort/faible, grand offset', () => {
    it('dampedcos à amortissement fort (extinction en ~1.5 période) avec offset', async () => {
      const data = Array.from({ length: 50 }, (_, i) => {
        const t = (i / 49) * 2.0;
        return [t, 6.0 * Math.cos(8.0 * t + 0.9) * Math.exp(-t / 0.35) + 12.0];
      });
      const { finalMsg } = await fitPredefined('dampedcos', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('dampedcos'), finalMsg.params, data);
      assert.ok(r2 > 0.9999, `R²=${r2}, params=${finalMsg.params}`);
      assert.ok(Math.abs(finalMsg.params[0] - 6.0) < 1e-2, `a=${finalMsg.params[0]}`);
      assert.ok(Math.abs(finalMsg.params[1] - 8.0) < 1e-2, `b=${finalMsg.params[1]}`);
      assert.ok(Math.abs(finalMsg.params[3] - 0.35) < 1e-2, `d=${finalMsg.params[3]}`);
      assert.ok(Math.abs(finalMsg.params[4] - 12.0) < 1e-2, `e=${finalMsg.params[4]}`);
    });

    it('dampedsin à amortissement faible (7 périodes visibles) bruité', async () => {
      const rand = makeNoise(44);
      const data = Array.from({ length: 140 }, (_, i) => {
        const t = (i / 139) * 7.0;
        return [t, 3.5 * Math.sin(2 * Math.PI * t + 2.1) * Math.exp(-t / 5.0) - 0.8 + 0.1 * rand()];
      });
      const { finalMsg } = await fitPredefined('dampedsin', data);
      assert.ok(finalMsg && finalMsg.success);
      const r2 = calcR2(getModelFunction('dampedsin'), finalMsg.params, data);
      assert.ok(r2 > 0.99, `R²=${r2}, params=${finalMsg.params}`);
      assert.ok(Math.abs(finalMsg.params[1] - 2 * Math.PI) < 0.05, `b=${finalMsg.params[1]}`);
    });
  });
});

describe('Batterie de tests de régression — Modèles personnalisés (physique & chimie)', () => {
  it('Loi de refroidissement de Newton : T = A*exp(-t/tau) + Tamb', async () => {
    const data = Array.from({ length: 25 }, (_, i) => {
      const t = i * 30; // 0 à 720 s
      return [t, 60 * Math.exp(-t / 180) + 21];
    });
    const { parsed, finalMsg } = await fitCustom('A*exp(-t/tau) + Tamb', 't', 'T', data);
    assert.ok(finalMsg && finalMsg.success);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.99999, `R²=${r2}, params=${finalMsg.params}`);
  });

  it('Loi de Cauchy optique (linéaire) : n = A + B/lambda^2', async () => {
    const lambdas = [400e-9, 450e-9, 500e-9, 550e-9, 600e-9, 650e-9, 700e-9];
    const data = lambdas.map(l => [l, 1.5046 + 4.2e-15 / (l * l)]);
    const { parsed, finalMsg } = await fitCustom('A + B/lambda^2', 'lambda', 'n', data);
    assert.ok(finalMsg && finalMsg.success);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999999, `R²=${r2}, params=${finalMsg.params}`);
  });

  it('Polynôme cubique (linéaire) : y = a*x^3 + b*x^2 + c*x + d', async () => {
    const data = [-3, -2, -1, 0, 1, 2, 3, 4].map(x => [x, 0.4 * x ** 3 - 1.5 * x ** 2 + 2.2 * x - 5]);
    const { parsed, finalMsg } = await fitCustom('a*x^3 + b*x^2 + c*x + d', 'x', 'y', data);
    assert.ok(finalMsg && finalMsg.success);
    assert.ok(calcRMSE(parsed.fn, finalMsg.params, data) < 1e-10);
  });

  it('Gaussienne (spectroscopie) : I = A*exp(-((x - x0)/sigma)^2) + y0', async () => {
    const data = Array.from({ length: 40 }, (_, i) => {
      const x = 500 + (i / 39) * 100; // 500..600 nm
      return [x, 80 * Math.exp(-Math.pow((x - 555) / 12, 2)) + 5];
    });
    const { parsed, finalMsg } = await fitCustom('A*exp(-((x - x0)/sigma)^2) + y0', 'x', 'I', data);
    assert.ok(finalMsg && finalMsg.success, `Échec Gaussienne`);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² Gaussienne=${r2}, params=${finalMsg.params}`);
  });

  it('Lorentzienne (résonance) : I = A / (1 + ((x - x0)/gamma)^2)', async () => {
    const data = Array.from({ length: 40 }, (_, i) => {
      const x = 900 + (i / 39) * 200; // 900..1100 Hz
      return [x, 12 / (1 + Math.pow((x - 1010) / 25, 2))];
    });
    const { parsed, finalMsg } = await fitCustom('A / (1 + ((x - x0)/gamma)^2)', 'x', 'I', data);
    assert.ok(finalMsg && finalMsg.success, `Échec Lorentzienne`);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² Lorentzienne=${r2}, params=${finalMsg.params}`);
  });

  it('Cinétique de Michaelis-Menten : v = Vmax * S / (Km + S)', async () => {
    const data = [0.1, 0.5, 1, 2, 5, 10, 20, 50].map(s => [s, (15 * s) / (3.2 + s)]);
    const { parsed, finalMsg } = await fitCustom('Vmax * S / (Km + S)', 'S', 'v', data);
    assert.ok(finalMsg && finalMsg.success);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.99999, `R²=${r2}, params=${finalMsg.params}`);
  });

  it('Sigmoïde / titrage : pH = y0 + A / (1 + exp(-k*(V - Ve)))', async () => {
    const data = Array.from({ length: 35 }, (_, i) => {
      const v = (i / 34) * 25;
      return [v, 2.5 + 9.0 / (1 + Math.exp(-1.2 * (v - 12.5)))];
    });
    const { parsed, finalMsg } = await fitCustom('y0 + A / (1 + exp(-k*(V - Ve)))', 'V', 'pH', data);
    assert.ok(finalMsg && finalMsg.success);
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² Sigmoïde=${r2}, params=${finalMsg.params}`);
  });

  it('Résonance en intensité RLC : I = Imax / sqrt(1 + Q^2 * (f/f0 - f0/f)^2)', async () => {
    const data = Array.from({ length: 45 }, (_, i) => {
      const f = 600 + (i / 44) * 800; // 600..1400 Hz
      return [f, 0.8 / Math.sqrt(1 + Math.pow(5 * (f / 1000 - 1000 / f), 2))];
    });
    const { parsed, finalMsg } = await fitCustom('Imax / sqrt(1 + Q^2 * (f/f0 - f0/f)^2)', 'f', 'I', data);
    assert.ok(finalMsg && finalMsg.success, 'Échec résonance RLC');
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² RLC=${r2}, params=${finalMsg.params}`);
  });

  it('Raie d\'absorption (Gaussienne inversée) : T = T0 - A*exp(-((x - x0)/sigma)^2)', async () => {
    const data = Array.from({ length: 40 }, (_, i) => {
      const x = 400 + (i / 39) * 100;
      return [x, 100 - 65 * Math.exp(-Math.pow((x - 455) / 10, 2))];
    });
    const { parsed, finalMsg } = await fitCustom('T0 - A*exp(-((x - x0)/sigma)^2)', 'x', 'T', data);
    assert.ok(finalMsg && finalMsg.success, 'Échec Gaussienne inversée');
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² Gaussienne inversée=${r2}, params=${finalMsg.params}`);
  });

  it('Oscillation personnalisée avec fréquence explicite : u = A*sin(2*pi*f*t + phi) + y0', async () => {
    const data = Array.from({ length: 50 }, (_, i) => {
      const t = (i / 49) * 0.04; // 2 périodes à 50 Hz
      return [t, 3.2 * Math.sin(2 * Math.PI * 50 * t + 0.4) + 1.1];
    });
    const { parsed, finalMsg } = await fitCustom('A*sin(2*pi*f*t + phi) + y0', 't', 'u', data);
    assert.ok(finalMsg && finalMsg.success, 'Échec oscillation personnalisée');
    const r2 = calcR2(parsed.fn, finalMsg.params, data);
    assert.ok(r2 > 0.999, `R² oscillation custom=${r2}, params=${finalMsg.params}`);
  });

  it('Performance : 2000 points EXAO sur dampedcos en moins de 150 ms', async () => {
    const rand = makeNoise(99);
    const data = Array.from({ length: 2000 }, (_, i) => {
      const t = (i / 1999) * 0.05;
      return [t, 5.0 * Math.cos(600 * t + 0.4) * Math.exp(-t / 0.015) + 0.1 + 0.05 * rand()];
    });
    const { finalMsg, elapsedMs } = await fitPredefined('dampedcos', data);
    assert.ok(finalMsg && finalMsg.success);
    const r2 = calcR2(getModelFunction('dampedcos'), finalMsg.params, data);
    assert.ok(r2 > 0.999, `R²=${r2}`);
    assert.ok(elapsedMs < 150, `Trop lent sur 2000 pts: ${elapsedMs.toFixed(1)} ms`);
  });
});
