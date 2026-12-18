import SymbolValidator from '../symbolValidator.js';
import {
  normalizeFunctionAliases,
  normalizeMathConstants,
  normalizeFunctionCases,
  preprocessSpecialCharacters,
  preprocessDecimalCommas
} from '../calculation/expressionPreprocessor.js';
import { translateMathError } from '../calculation/mathErrorTranslator.js';
import { stripInlineComment } from '../io/formulaUtils.js';
import { escapeHtml } from '../../../common/common.js';

export const CUSTOM_MODEL_TYPE = 'custom';

/**
 * Fonctions scalaires autorisées dans une expression de modèle personnalisé
 * et leur traduction vers des appels natifs `Math.*` (angles en radians).
 */
export const CUSTOM_MODEL_SCALAR_FUNCTIONS = {
  sin: { js: 'Math.sin', minArgs: 1, maxArgs: 1 },
  cos: { js: 'Math.cos', minArgs: 1, maxArgs: 1 },
  tan: { js: 'Math.tan', minArgs: 1, maxArgs: 1 },
  asin: { js: 'Math.asin', minArgs: 1, maxArgs: 1 },
  acos: { js: 'Math.acos', minArgs: 1, maxArgs: 1 },
  atan: { js: 'Math.atan', minArgs: 1, maxArgs: 1 },
  sinh: { js: 'Math.sinh', minArgs: 1, maxArgs: 1 },
  cosh: { js: 'Math.cosh', minArgs: 1, maxArgs: 1 },
  tanh: { js: 'Math.tanh', minArgs: 1, maxArgs: 1 },
  asinh: { js: 'Math.asinh', minArgs: 1, maxArgs: 1 },
  acosh: { js: 'Math.acosh', minArgs: 1, maxArgs: 1 },
  atanh: { js: 'Math.atanh', minArgs: 1, maxArgs: 1 },
  exp: { js: 'Math.exp', minArgs: 1, maxArgs: 1 },
  ln: { js: 'Math.log', minArgs: 1, maxArgs: 1 },
  log: { js: 'Math.log10', minArgs: 1, maxArgs: 1 },
  log10: { js: 'Math.log10', minArgs: 1, maxArgs: 1 },
  log2: { js: 'Math.log2', minArgs: 1, maxArgs: 1 },
  sqrt: { js: 'Math.sqrt', minArgs: 1, maxArgs: 1 },
  cbrt: { js: 'Math.cbrt', minArgs: 1, maxArgs: 1 },
  abs: { js: 'Math.abs', minArgs: 1, maxArgs: 1 },
  pow: { js: 'Math.pow', minArgs: 2, maxArgs: 2 }
};

const TRIG_DIRECT_FUNCTIONS = new Set(['sin', 'cos', 'tan']);
const TRIG_INVERSE_FUNCTIONS = new Set(['asin', 'acos', 'atan']);

const KNOWN_SCALAR_FN_NAMES = Object.keys(CUSTOM_MODEL_SCALAR_FUNCTIONS);

const UNSUPPORTED_KNOWN_FUNCTIONS = new Set([
  'diff', 'integrate', 'smooth',
  'mean', 'median', 'std', 'variance', 'min', 'max', 'sum',
  'round', 'floor', 'ceil', 'fix', 'sign', 'atan2', 'mod'
]);

const VALID_SYMBOL_REGEX = /^[a-zA-ZÀ-ÖØ-öø-ÿ][a-zA-Z0-9À-ÖØ-öø-ÿ]*$/;

/**
 * Prétraite les symboles typographiques courants (copier-coller depuis un sujet de TP).
 * @param {string} raw
 * @returns {string}
 */
export function normalizeTypographicOperators(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[\u00B7\u22C5\u00D7]/g, '*') // · ⋅ × -> *
    .replace(/[\u2212\u2013\u2014]/g, '-') // − – — -> -
    .replace(/\u00F7/g, '/');              // ÷ -> /
}

/**
 * Prétraite le membre de droite d'une expression de modèle personnalisé avant `math.parse`.
 * @param {string} rhs
 * @returns {string}
 */
export function preprocessCustomExpression(rhs) {
  if (!rhs || typeof rhs !== 'string') return '';
  let clean = stripInlineComment(rhs);
  clean = normalizeTypographicOperators(clean);
  clean = normalizeFunctionAliases(clean);
  clean = preprocessDecimalCommas(clean);
  clean = preprocessSpecialCharacters(clean);
  clean = normalizeMathConstants(clean);
  clean = normalizeFunctionCases(clean, KNOWN_SCALAR_FN_NAMES);
  return clean.trim();
}

/**
 * Extrait le membre de droite d'une expression saisie par l'utilisateur.
 * Tolère la saisie complète `U = U0 - r*I` ou `U(I) = U0 - r*I` lorsque le membre de gauche
 * correspond à `yTitle`, ainsi que la saisie directe `U0 - r*I`.
 *
 * @param {string} rawInput
 * @param {string} xTitle
 * @param {string} yTitle
 * @returns {{ rhs: string, error: string|null }}
 */
export function extractCustomModelRhs(rawInput, xTitle, yTitle) {
  const trimmed = stripInlineComment(String(rawInput ?? '')).trim();
  if (!trimmed) {
    return { rhs: '', error: 'Veuillez saisir une expression mathématique.' };
  }

  const eqMatches = trimmed.match(/=/g);
  if (eqMatches && eqMatches.length > 1) {
    return { rhs: '', error: 'L\'expression ne doit contenir qu\'un seul signe « = ».' };
  }

  const eqIdx = trimmed.indexOf('=');
  if (eqIdx === -1) {
    return { rhs: trimmed, error: null };
  }

  const lhs = trimmed.slice(0, eqIdx).trim();
  const rhs = trimmed.slice(eqIdx + 1).trim();

  if (!lhs || !rhs) {
    return { rhs: '', error: 'L\'expression est incomplète autour du signe « = ».' };
  }

  const normalizedLhs = lhs.replace(/\s+/g, '');
  const expectedSimple = yTitle || '';
  const expectedCall = (yTitle && xTitle) ? `${yTitle}(${xTitle})` : '';

  if (yTitle && normalizedLhs !== expectedSimple && normalizedLhs !== expectedCall) {
    return {
      rhs: '',
      error: `Le membre de gauche doit être « ${yTitle} » (ou omis, ex. : a*${xTitle || 'x'} + b).`
    };
  }

  return { rhs, error: null };
}

/**
 * Analyse l'AST d'une expression pour déterminer si elle est linéaire par rapport aux paramètres.
 * @param {object} node - Noeud AST math.js
 * @param {Map<string, number>} paramIndexMap
 * @returns {{ isLinear: boolean, hasParam: boolean }}
 */
function analyzeNodeLinearity(node, paramIndexMap) {
  if (!node) return { isLinear: false, hasParam: false };

  if (node.isConstantNode) {
    return { isLinear: true, hasParam: false };
  }

  if (node.isParenthesisNode) {
    return analyzeNodeLinearity(node.content, paramIndexMap);
  }

  if (node.isSymbolNode) {
    return { isLinear: true, hasParam: paramIndexMap.has(node.name) };
  }

  if (node.isOperatorNode) {
    const { fn, args } = node;
    if (fn === 'unaryPlus' || fn === 'unaryMinus') {
      return analyzeNodeLinearity(args[0], paramIndexMap);
    }
    if (fn === 'add' || fn === 'subtract') {
      const left = analyzeNodeLinearity(args[0], paramIndexMap);
      const right = analyzeNodeLinearity(args[1], paramIndexMap);
      return {
        isLinear: left.isLinear && right.isLinear,
        hasParam: left.hasParam || right.hasParam
      };
    }
    if (fn === 'multiply') {
      const left = analyzeNodeLinearity(args[0], paramIndexMap);
      const right = analyzeNodeLinearity(args[1], paramIndexMap);
      const isLinear = left.isLinear && right.isLinear && !(left.hasParam && right.hasParam);
      return { isLinear, hasParam: left.hasParam || right.hasParam };
    }
    if (fn === 'divide') {
      const left = analyzeNodeLinearity(args[0], paramIndexMap);
      const right = analyzeNodeLinearity(args[1], paramIndexMap);
      const isLinear = left.isLinear && right.isLinear && !right.hasParam;
      return { isLinear, hasParam: left.hasParam || right.hasParam };
    }
    if (fn === 'pow') {
      const left = analyzeNodeLinearity(args[0], paramIndexMap);
      const right = analyzeNodeLinearity(args[1], paramIndexMap);
      const hasParam = left.hasParam || right.hasParam;
      return { isLinear: !hasParam, hasParam };
    }
    return { isLinear: false, hasParam: true };
  }

  if (node.isFunctionNode) {
    const argResults = (node.args || []).map(arg => analyzeNodeLinearity(arg, paramIndexMap));
    const hasParam = argResults.some(r => r.hasParam);
    return { isLinear: !hasParam, hasParam };
  }

  return { isLinear: false, hasParam: true };
}

/**
 * Parse, valide et compile une expression de modèle personnalisé.
 *
 * @param {string} rawInput - Expression saisie (ex. "U = U0 - r*I" ou "U0 - r*I").
 * @param {object} options
 * @param {string} options.xTitle - Nom de la grandeur en abscisse (ex. "I").
 * @param {string} [options.yTitle=''] - Nom de la grandeur en ordonnée (ex. "U").
 * @param {object} [options.symbolValidator=null] - Instance de SymbolValidator pour vérifier les conflits.
 * @param {string[]} [options.ignoreSymbols=[]] - Symboles à ignorer lors de la vérification d'unicité (ex. paramètres actuels en édition).
 * @param {object} [options.mathLib] - Instance math.js (par défaut `globalThis.math`).
 * @returns {{
 *   isValid: boolean,
 *   error: string|null,
 *   expression: string,
 *   compiledBody: string|null,
 *   paramNames: string[],
 *   isLinear: boolean,
 *   fn: ((a: number[], x: number) => number)|null
 * }}
 */
export function parseCustomModelExpression(rawInput, {
  xTitle,
  yTitle = '',
  symbolValidator = null,
  ignoreSymbols = [],
  angleUnit = 'rad',
  mathLib = (typeof math !== 'undefined' ? math : null)
} = {}) {
  const fail = (error, partial = {}) => ({
    isValid: false,
    error,
    expression: partial.expression || '',
    compiledBody: null,
    paramNames: partial.paramNames || [],
    isLinear: false,
    fn: null
  });

  if (!xTitle || typeof xTitle !== 'string') {
    return fail('La variable d\'abscisse est introuvable.');
  }

  if (!mathLib || typeof mathLib.parse !== 'function') {
    return fail('La bibliothèque mathématique n\'est pas disponible.');
  }

  const { rhs, error: lhsError } = extractCustomModelRhs(rawInput, xTitle, yTitle);
  if (lhsError) {
    return fail(lhsError);
  }

  const displayExpression = normalizeTypographicOperators(stripInlineComment(rhs)).trim();
  const cleanRhs = preprocessCustomExpression(rhs);
  if (!cleanRhs) {
    return fail('Veuillez saisir une expression mathématique.');
  }

  let ast;
  try {
    ast = mathLib.parse(cleanRhs);
  } catch (err) {
    return fail(translateMathError(err), { expression: displayExpression });
  }

  const paramNames = [];
  const paramIndexMap = new Map();
  let usesX = false;

  const compileNode = (node, parent = null) => {
    if (!node) {
      throw new Error('Expression mathématique invalide.');
    }

    if (node.isParenthesisNode) {
      return `(${compileNode(node.content, node)})`;
    }

    if (node.isConstantNode) {
      const val = Number(node.value);
      if (typeof node.value === 'boolean' || typeof node.value === 'string' && !/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(node.value.trim()) || !Number.isFinite(val)) {
        throw new Error(`Constante invalide « ${node.value} » dans l'expression.`);
      }
      return String(val);
    }

    if (node.isSymbolNode) {
      const name = node.name;
      if (name === 'pi') return 'Math.PI';
      if (name === 'e') {
        const isEulerBase = Boolean(parent && parent.isOperatorNode && parent.fn === 'pow' && parent.args[0] === node);
        if (isEulerBase) {
          return 'Math.E';
        }
        throw new Error('Le symbole « e » est réservé à la constante d\'Euler (≈ 2,718) et ne peut pas être utilisé comme paramètre. Choisissez un autre nom de paramètre (ou utilisez exp(...) / e^(...) pour l\'exponentielle).');
      }
      if (name === xTitle) {
        usesX = true;
        return 'x';
      }

      if (yTitle && name === yTitle) {
        throw new Error(`La grandeur « ${yTitle} » est la courbe modélisée et ne peut pas être utilisée comme paramètre.`);
      }

      if (!VALID_SYMBOL_REGEX.test(name)) {
        throw new Error(`Le symbole « ${name} » est invalide. Il doit commencer par une lettre et ne contenir que des lettres et des chiffres.`);
      }

      if (SymbolValidator.isReserved(name)) {
        throw new Error(`Le symbole « ${name} » est un mot réservé (fonction ou constante mathématique). Veuillez en choisir un autre.`);
      }

      if (!paramIndexMap.has(name)) {
        if (symbolValidator && typeof symbolValidator.validate === 'function') {
          const validation = symbolValidator.validate(name, { ignoreList: ignoreSymbols });
          if (!validation.isValid) {
            throw new Error(validation.message);
          }
        }
        paramIndexMap.set(name, paramNames.length);
        paramNames.push(name);
      }

      return `a[${paramIndexMap.get(name)}]`;
    }

    if (node.isOperatorNode) {
      const { fn, op, args } = node;
      if (fn === 'unaryPlus' && args.length === 1) {
        return `(+${compileNode(args[0], node)})`;
      }
      if (fn === 'unaryMinus' && args.length === 1) {
        return `(-(${compileNode(args[0], node)}))`;
      }
      if (args.length === 2) {
        const left = compileNode(args[0], node);
        const right = compileNode(args[1], node);
        if (fn === 'add') return `(${left} + ${right})`;
        if (fn === 'subtract') return `(${left} - ${right})`;
        if (fn === 'multiply') return `(${left} * ${right})`;
        if (fn === 'divide') return `(${left} / ${right})`;
        if (fn === 'pow') return `Math.pow(${left}, ${right})`;
      }
      throw new Error(`L'opérateur « ${op} » n'est pas pris en charge dans un modèle.`);
    }

    if (node.isFunctionNode) {
      const fnName = node.fn && node.fn.isSymbolNode ? node.fn.name : '';
      const spec = CUSTOM_MODEL_SCALAR_FUNCTIONS[fnName];
      if (!spec) {
        if (UNSUPPORTED_KNOWN_FUNCTIONS.has(fnName.toLowerCase())) {
          throw new Error(`La fonction « ${fnName} » n'est pas disponible dans une expression de modèle.`);
        }
        throw new Error(`« ${fnName} » n'est pas une fonction reconnue (avez-vous oublié le signe * ? Ex. : ${fnName} * (...)).`);
      }

      const args = node.args || [];
      if (args.length < spec.minArgs) {
        throw new Error(`Pas assez d'arguments pour la fonction ${fnName}().`);
      }
      if (args.length > spec.maxArgs) {
        throw new Error(`Trop d'arguments pour la fonction ${fnName}().`);
      }

      const compiledArgs = args.map(arg => compileNode(arg, node));
      if (angleUnit === 'deg' && TRIG_DIRECT_FUNCTIONS.has(fnName)) {
        return `${spec.js}((${compiledArgs[0]}) * Math.PI / 180)`;
      }
      if (angleUnit === 'deg' && TRIG_INVERSE_FUNCTIONS.has(fnName)) {
        return `(${spec.js}(${compiledArgs[0]}) * 180 / Math.PI)`;
      }
      return `${spec.js}(${compiledArgs.join(', ')})`;
    }

    throw new Error('Syntaxe non prise en charge dans une expression de modèle.');
  };

  let compiledBody;
  try {
    compiledBody = compileNode(ast);
  } catch (err) {
    return fail(err.message || 'Expression invalide.', { expression: displayExpression, paramNames });
  }

  if (!usesX) {
    if (xTitle !== 'x' && paramNames.includes('x')) {
      return fail(
        `La variable d'abscisse est « ${xTitle} » (et non « x »).`,
        { expression: displayExpression, paramNames }
      );
    }
    const suspect = paramNames.find(p => p.length > xTitle.length && (p.endsWith(xTitle) || p.startsWith(xTitle)));
    if (suspect) {
      return fail(
        `La variable « ${xTitle} » n'apparaît pas dans la formule (avez-vous oublié le signe * dans « ${suspect} » ?).`,
        { expression: displayExpression, paramNames }
      );
    }
    return fail(
      `La variable d'abscisse « ${xTitle} » doit apparaître dans l'expression.`,
      { expression: displayExpression, paramNames }
    );
  }

  if (paramNames.length === 0) {
    return fail(
      `Aucun paramètre à ajuster détecté. Utilisez des lettres pour les inconnues (ex. : a*${xTitle} + b).`,
      { expression: displayExpression, paramNames }
    );
  }

  const linearity = analyzeNodeLinearity(ast, paramIndexMap);
  const fn = compileCustomFunctionBody(compiledBody);

  return {
    isValid: true,
    error: null,
    expression: displayExpression,
    compiledBody,
    paramNames,
    isLinear: linearity.isLinear,
    fn
  };
}

/**
 * Compile une chaîne JS déjà générée par `parseCustomModelExpression` en fonction exécutable `(a, x) => number`.
 * @param {string} compiledBody
 * @returns {(a: number[], x: number) => number}
 */
export function compileCustomFunctionBody(compiledBody) {
  if (!compiledBody || typeof compiledBody !== 'string') {
    return () => NaN;
  }
  return new Function('a', 'x', `return ${compiledBody};`);
}

/**
 * Formate de façon lisible et sécurisée (échappée HTML) une équation de modèle personnalisé.
 * Ex. : ("U", "U0 - r*I") -> "U = U0 - r·I"
 * Ex. : ("U", "E*(1 - e^(-t/tau))") -> "U = E·(1 - e<sup>-t/tau</sup>)"
 *
 * @param {string} yTitle
 * @param {string} expression
 * @returns {string}
 */
export function formatCustomEquationHTML(yTitle, expression) {
  const safeY = escapeHtml(yTitle || 'y');
  if (!expression || typeof expression !== 'string') {
    return `${safeY} = ?`;
  }

  let formatted = escapeHtml(normalizeTypographicOperators(expression).trim());

  // Exposants parenthésés simples sans imbrication : ^(-t/tau) -> <sup>-t/tau</sup>
  formatted = formatted.replace(/\^\(([^()]+)\)/g, '<sup>$1</sup>');
  // Exposants numériques courants 2 et 3 isolés : ^2 -> ², ^3 -> ³
  formatted = formatted.replace(/\^2(?![0-9a-zA-ZÀ-ÖØ-öø-ÿ])/g, '²');
  formatted = formatted.replace(/\^3(?![0-9a-zA-ZÀ-ÖØ-öø-ÿ])/g, '³');
  // Autres exposants simples (nombre ou identifiant) : ^b -> <sup>b</sup>
  formatted = formatted.replace(/\^([a-zA-Z0-9À-ÖØ-öø-ÿ.-]+)/g, '<sup>$1</sup>');

  // Multiplication : * -> · (sans espaces excessifs autour du point médian)
  formatted = formatted.replace(/\s*\*\s*/g, '·');

  // Constante pi -> π
  formatted = formatted.replace(/(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])pi(?![a-zA-Z0-9À-ÖØ-öø-ÿ_])/gi, 'π');

  return `${safeY} = ${formatted}`;
}

/**
 * Résout un système aux moindres carrés linéaires `min ||A * p - b||_2`
 * par décomposition QR de Householder (numériquement stable).
 *
 * @param {number[][]} matrixA - Matrice n x m (n >= m)
 * @param {number[]} vecB - Vecteur de longueur n
 * @returns {number[]|null} Le vecteur solution p de taille m, ou null si singulier/invalide.
 */
export function solveLinearLeastSquaresQR(matrixA, vecB) {
  const n = matrixA.length;
  if (n === 0) return null;
  const m = matrixA[0].length;
  if (m === 0 || n < m) return null;

  // Copie des colonnes pour équilibrage (scaling) et QR
  const colScales = new Array(m).fill(1);
  const R = Array.from({ length: n }, (_, i) => new Float64Array(m));
  for (let j = 0; j < m; j++) {
    let maxAbs = 0;
    for (let i = 0; i < n; i++) {
      const v = matrixA[i][j];
      if (!Number.isFinite(v)) return null;
      const av = Math.abs(v);
      if (av > maxAbs) maxAbs = av;
    }
    if (!Number.isFinite(maxAbs) || maxAbs === 0) return null;
    let normSq = 0;
    for (let i = 0; i < n; i++) {
      const scaled = matrixA[i][j] / maxAbs;
      normSq += scaled * scaled;
    }
    const scale = maxAbs * Math.sqrt(normSq);
    if (!Number.isFinite(scale) || scale === 0) return null;
    colScales[j] = scale;
    for (let i = 0; i < n; i++) {
      R[i][j] = matrixA[i][j] / scale;
    }
  }

  const rhs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(vecB[i])) return null;
    rhs[i] = vecB[i];
  }

  // Transformations de Householder
  for (let k = 0; k < m; k++) {
    let normSq = 0;
    for (let i = k; i < n; i++) {
      normSq += R[i][k] * R[i][k];
    }
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm < 1e-12) return null;

    const sign = R[k][k] >= 0 ? 1 : -1;
    const u0 = R[k][k] + sign * norm;
    const v = new Float64Array(n - k);
    v[0] = u0;
    let vNormSq = u0 * u0;
    for (let i = k + 1; i < n; i++) {
      v[i - k] = R[i][k];
      vNormSq += v[i - k] * v[i - k];
    }
    if (vNormSq < 1e-30) return null;

    const beta = 2 / vNormSq;

    // Applique H = I - beta * v * v^T aux colonnes k..m-1
    for (let j = k; j < m; j++) {
      let dot = 0;
      for (let i = k; i < n; i++) {
        dot += v[i - k] * R[i][j];
      }
      const factor = beta * dot;
      for (let i = k; i < n; i++) {
        R[i][j] -= factor * v[i - k];
      }
    }

    // Applique H au second membre rhs
    let dotB = 0;
    for (let i = k; i < n; i++) {
      dotB += v[i - k] * rhs[i];
    }
    const factorB = beta * dotB;
    for (let i = k; i < n; i++) {
      rhs[i] -= factorB * v[i - k];
    }
  }

  // Vérification de conditionnement sur la diagonale de R
  let maxDiag = 0;
  for (let i = 0; i < m; i++) {
    const absDiag = Math.abs(R[i][i]);
    if (absDiag > maxDiag) maxDiag = absDiag;
  }
  if (maxDiag < 1e-12) return null;

  // Remontée triangulaire
  const scaledP = new Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) {
    if (Math.abs(R[i][i]) < maxDiag * 1e-11) return null;
    let sum = rhs[i];
    for (let j = i + 1; j < m; j++) {
      sum -= R[i][j] * scaledP[j];
    }
    scaledP[i] = sum / R[i][i];
  }

  const params = scaledP.map((val, j) => val / colScales[j]);
  if (params.some(p => !Number.isFinite(p))) return null;
  return params;
}

/**
 * Résout directement un modèle personnalisé linéaire en ses paramètres
 * en évaluant f(0, x) et f(e_j, x) - f(0, x).
 *
 * @param {(a: number[], x: number) => number} f
 * @param {Array<[number, number]>} data
 * @param {number} paramCount
 * @returns {number[]|null}
 */
export function fitLinearCustomModel(f, data, paramCount) {
  if (!Array.isArray(data) || data.length < paramCount || paramCount < 1) {
    return null;
  }

  const zeroParams = new Array(paramCount).fill(0);
  const unitVectors = Array.from({ length: paramCount }, (_, j) => {
    const vec = new Array(paramCount).fill(0);
    vec[j] = 1;
    return vec;
  });

  const matrixA = [];
  const vecB = [];

  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const c = f(zeroParams, x);
    if (!Number.isFinite(c)) continue;

    const row = new Array(paramCount);
    let rowValid = true;
    for (let j = 0; j < paramCount; j++) {
      const val = f(unitVectors[j], x);
      if (!Number.isFinite(val)) {
        rowValid = false;
        break;
      }
      row[j] = val - c;
    }
    if (!rowValid) continue;

    matrixA.push(row);
    vecB.push(y - c);
  }

  if (matrixA.length < paramCount) return null;
  return solveLinearLeastSquaresQR(matrixA, vecB);
}
