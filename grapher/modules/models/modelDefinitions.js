import { escapeHtml } from '../../../common/common.js';
import { CUSTOM_MODEL_TYPE, formatCustomEquationHTML } from './customModel.js';

export const DEFAULT_MODEL_RESOLUTION = 400; // Nombre de points pour le tracé du modèle

export { CUSTOM_MODEL_TYPE };

/**
 * Registre unique des modèles prédéfinis.
 * ATTENTION : `fn` doit rester strictement identique à `getFunction` dans `fitter.worker.js`
 * (vérifié par `tests/grapher/modelWorkerParity.test.mjs`).
 */
const MODEL_REGISTRY = {
  linear: {
    params: 1,
    name: "Linéaire",
    equation: (x, y, p) => `${y} = ${p[0].name}·${x}`,
    fn: (a_n, x) => a_n[0] * x
  },
  affine: {
    params: 2,
    name: "Affine",
    equation: (x, y, p) => `${y} = ${p[0].name}·${x} + ${p[1].name}`,
    fn: (a_n, x) => a_n[0] * x + a_n[1]
  },
  quadratic: {
    params: 3,
    name: "Parabole",
    equation: (x, y, p) => `${y} = ${p[0].name}·${x}² + ${p[1].name}·${x} + ${p[2].name}`,
    fn: (a_n, x) => a_n[0] * Math.pow(x, 2) + a_n[1] * x + a_n[2]
  },
  power: {
    params: 2,
    name: "Puissance",
    equation: (x, y, p) => `${y} = ${p[0].name}·${x}<sup>${p[1].name}</sup>`,
    fn: (a_n, x) => a_n[0] * Math.pow(x, a_n[1])
  },
  exp1: {
    params: 2,
    name: "Exponentielle 1",
    equation: (x, y, p) => `${y} = ${p[0].name}·e<sup>-${x}/${p[1].name}</sup>`,
    fn: (a_n, x) => a_n[0] * Math.exp(-x / a_n[1])
  },
  exp2: {
    params: 2,
    name: "Exponentielle 2",
    equation: (x, y, p) => `${y} = ${p[0].name}·(1 - e<sup>-${x}/${p[1].name}</sup>)`,
    fn: (a_n, x) => a_n[0] * (1 - Math.exp(-x / a_n[1]))
  },
  ln: {
    params: 2,
    name: "Logarithme népérien",
    equation: (x, y, p) => `${y} = ${p[0].name}·ln(${x}) + ${p[1].name}`,
    fn: (a_n, x) => a_n[0] * Math.log(x) + a_n[1]
  },
  log: {
    params: 2,
    name: "Logarithme décimal",
    equation: (x, y, p) => `${y} = ${p[0].name}·log(${x}) + ${p[1].name}`,
    fn: (a_n, x) => a_n[0] * Math.log10(x) + a_n[1]
  },
  sin: {
    params: 4,
    name: "Sinus",
    equation: (x, y, p) => `${y} = ${p[0].name}·sin(${p[1].name}·${x} + ${p[2].name}) + ${p[3].name}`,
    fn: (a_n, x) => a_n[0] * Math.sin(a_n[1] * x + a_n[2]) + a_n[3]
  },
  cos: {
    params: 4,
    name: "Cosinus",
    equation: (x, y, p) => `${y} = ${p[0].name}·cos(${p[1].name}·${x} + ${p[2].name}) + ${p[3].name}`,
    fn: (a_n, x) => a_n[0] * Math.cos(a_n[1] * x + a_n[2]) + a_n[3]
  },
  dampedsin: {
    params: 5,
    name: "Sin amorti",
    equation: (x, y, p) => `${y} = ${p[0].name}·sin(${p[1].name}·${x} + ${p[2].name})·e<sup>-${x}/${p[3].name}</sup> + ${p[4].name}`,
    fn: (a_n, x) => a_n[0] * Math.sin(a_n[1] * x + a_n[2]) * Math.exp(-x / a_n[3]) + a_n[4]
  },
  dampedcos: {
    params: 5,
    name: "Cos amorti",
    equation: (x, y, p) => `${y} = ${p[0].name}·cos(${p[1].name}·${x} + ${p[2].name})·e<sup>-${x}/${p[3].name}</sup> + ${p[4].name}`,
    fn: (a_n, x) => a_n[0] * Math.cos(a_n[1] * x + a_n[2]) * Math.exp(-x / a_n[3]) + a_n[4]
  }
};

export const SUPPORTED_MODEL_TYPES = new Set(Object.keys(MODEL_REGISTRY));

export function isSupportedModelType(type) {
  return type === CUSTOM_MODEL_TYPE || SUPPORTED_MODEL_TYPES.has(type);
}

export function getModelParamCount(type) {
  return MODEL_REGISTRY[type]?.params ?? 2;
}

export function getModelName(type) {
  if (type === CUSTOM_MODEL_TYPE) return "Personnalisé";
  return MODEL_REGISTRY[type]?.name ?? "Modèle inconnu";
}

export function getModelEquationString(type, xTitle, yTitle, parameters, customExpression = null) {
  if (type === CUSTOM_MODEL_TYPE) {
    return formatCustomEquationHTML(yTitle, customExpression);
  }
  const entry = MODEL_REGISTRY[type];
  if (!entry) return "Modèle non défini";
  const safeX = escapeHtml(xTitle ?? '');
  const safeY = escapeHtml(yTitle ?? '');
  const safeParams = Array.isArray(parameters)
    ? parameters.map(p => ({ ...p, name: escapeHtml(p?.name ?? '') }))
    : [];
  return entry.equation(safeX, safeY, safeParams);
}

export function getModelFunction(type) {
  return MODEL_REGISTRY[type]?.fn ?? (() => 0);
}
