/**
 * fitter.worker.js
 * Web Worker autonome dédié à l'ajustement de modèles (linéaires et non linéaires)
 * sans dépendance externe :
 * - Modèles linéaires en paramètres (prédéfinis & personnalisés) : résolution exacte par QR de Householder.
 * - Modèles non linéaires : Levenberg-Marquardt amorti (QR de Moré/MINPACK + stratégie de Nielsen),
 *   Jacobiennes analytiques pour les modèles prédéfinis, différences finies centrées pour les modèles
 *   personnalisés, multi-start ciblé (avec projection linéaire de variables) et filet de sécurité Nelder-Mead.
 */

const PREDEFINED_PARAM_COUNTS = {
  linear: 1,
  affine: 2,
  quadratic: 3,
  power: 2,
  exp1: 2,
  exp2: 2,
  ln: 2,
  log: 2,
  sin: 4,
  cos: 4,
  dampedsin: 5,
  dampedcos: 5
};

const LINEAR_PREDEFINED_TYPES = {
  linear: true,
  affine: true,
  quadratic: true,
  ln: true,
  log: true
};

/**
 * Recrée la fonction mathématique du modèle à partir de son type.
 * ATTENTION : doit rester strictement identique à `MODEL_REGISTRY[type].fn`
 * dans `grapher/modules/models/modelDefinitions.js`
 * (vérifié par `tests/grapher/modelWorkerParity.test.mjs`).
 * @param {string} type - Le type de modèle (ex: 'linear', 'quadratic').
 * @returns {Function} La fonction mathématique correspondante.
 */
function getFunction(type) {
  switch (type) {
    case 'linear': // y = ax
      return (an, x) => an[0] * x;
    case 'affine': // y = ax + b
      return (an, x) => an[0] * x + an[1];
    case 'quadratic': // y = ax^2 + bx + c
      return (an, x) => an[0] * Math.pow(x, 2) + an[1] * x + an[2];
    case 'power': // y = ax^b
      return (an, x) => an[0] * Math.pow(x, an[1]);
    case 'exp1': // y = a*e^(-x/b)
      return (an, x) => an[0] * Math.exp(-x / an[1]);
    case 'exp2': // y = a*(1 - e^(-x/b))
      return (an, x) => an[0] * (1 - Math.exp(-x / an[1]));
    case 'ln': // y = a*ln(x) + b
      return (an, x) => an[0] * Math.log(x) + an[1];
    case 'log': // y = a*log10(x) + b
      return (an, x) => an[0] * Math.log10(x) + an[1];
    case 'sin': // y = a*sin(b*x+c) + d
      return (an, x) => an[0] * Math.sin(an[1] * x + an[2]) + an[3];
    case 'cos': // y = a*cos(b*x+c) + d
      return (an, x) => an[0] * Math.cos(an[1] * x + an[2]) + an[3];
    case 'dampedsin': // y = a*sin(b*x+c)*e^(-x/d) + e
      return (an, x) => an[0] * Math.sin(an[1] * x + an[2]) * Math.exp(-x / an[3]) + an[4];
    case 'dampedcos': // y = a*cos(b*x+c)*e^(-x/d) + e
      return (an, x) => an[0] * Math.cos(an[1] * x + an[2]) * Math.exp(-x / an[3]) + an[4];
    default:
      return () => 0;
  }
}

/**
 * Retourne la Jacobienne analytique df/dp(an, x) pour les modèles prédéfinis non linéaires.
 * Écrit directement dans le tampon `out` (zéro allocation en boucle chaude) et retourne true si valide.
 * @param {string} type
 * @returns {((an: number[], x: number, out: number[]) => boolean)|null}
 */
function getJacobian(type) {
  switch (type) {
    case 'power': // y = a * x^b
      return (an, x, out) => {
        const a = an[0];
        const b = an[1];
        const xb = Math.pow(x, b);
        if (!Number.isFinite(xb)) return false;
        let db;
        if (x === 0) {
          db = b > 0 ? 0 : NaN;
        } else if (x > 0) {
          db = a * xb * Math.log(x);
        } else {
          return false;
        }
        if (!Number.isFinite(db)) return false;
        out[0] = xb;
        out[1] = db;
        return true;
      };

    case 'exp1': // y = a * e^(-x/b)
      return (an, x, out) => {
        const a = an[0];
        const b = an[1];
        if (b === 0 || !Number.isFinite(b)) return false;
        const e = Math.exp(-x / b);
        if (!Number.isFinite(e)) return false;
        const db = (a * e * x) / (b * b);
        if (!Number.isFinite(db)) return false;
        out[0] = e;
        out[1] = db;
        return true;
      };

    case 'exp2': // y = a * (1 - e^(-x/b))
      return (an, x, out) => {
        const a = an[0];
        const b = an[1];
        if (b === 0 || !Number.isFinite(b)) return false;
        const e = Math.exp(-x / b);
        if (!Number.isFinite(e)) return false;
        const db = (-a * e * x) / (b * b);
        if (!Number.isFinite(db)) return false;
        out[0] = 1 - e;
        out[1] = db;
        return true;
      };

    case 'sin': // y = a * sin(b*x + c) + d
      return (an, x, out) => {
        const a = an[0];
        const u = an[1] * x + an[2];
        const s = Math.sin(u);
        const c = Math.cos(u);
        const ac = a * c;
        out[0] = s;
        out[1] = ac * x;
        out[2] = ac;
        out[3] = 1;
        return true;
      };

    case 'cos': // y = a * cos(b*x + c) + d
      return (an, x, out) => {
        const a = an[0];
        const u = an[1] * x + an[2];
        const s = Math.sin(u);
        const c = Math.cos(u);
        const mas = -a * s;
        out[0] = c;
        out[1] = mas * x;
        out[2] = mas;
        out[3] = 1;
        return true;
      };

    case 'dampedsin': // y = a * sin(b*x + c) * e^(-x/d) + e
      return (an, x, out) => {
        const a = an[0];
        const d = an[3];
        if (d === 0 || !Number.isFinite(d)) return false;
        const e = Math.exp(-x / d);
        if (!Number.isFinite(e)) return false;
        const u = an[1] * x + an[2];
        const s = Math.sin(u);
        const c = Math.cos(u);
        const se = s * e;
        const ace = a * c * e;
        const dd = (a * se * x) / (d * d);
        if (!Number.isFinite(dd)) return false;
        out[0] = se;
        out[1] = ace * x;
        out[2] = ace;
        out[3] = dd;
        out[4] = 1;
        return true;
      };

    case 'dampedcos': // y = a * cos(b*x + c) * e^(-x/d) + e
      return (an, x, out) => {
        const a = an[0];
        const d = an[3];
        if (d === 0 || !Number.isFinite(d)) return false;
        const e = Math.exp(-x / d);
        if (!Number.isFinite(e)) return false;
        const u = an[1] * x + an[2];
        const s = Math.sin(u);
        const c = Math.cos(u);
        const ce = c * e;
        const mase = -a * s * e;
        const dd = (a * ce * x) / (d * d);
        if (!Number.isFinite(dd)) return false;
        out[0] = ce;
        out[1] = mase * x;
        out[2] = mase;
        out[3] = dd;
        out[4] = 1;
        return true;
      };

    default:
      return null;
  }
}

/**
 * Résout min ||A * p - b||_2 par décomposition QR de Householder avec équilibrage des colonnes.
 */
function solveLinearQR(matrixA, vecB) {
  const n = matrixA.length;
  if (n === 0) return null;
  const m = matrixA[0].length;
  if (m === 0 || n < m) return null;

  const colScales = new Array(m);
  const R = new Array(n);
  for (let i = 0; i < n; i++) R[i] = new Array(m);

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

  const rhs = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(vecB[i])) return null;
    rhs[i] = vecB[i];
  }

  for (let k = 0; k < m; k++) {
    let normSq = 0;
    for (let i = k; i < n; i++) {
      normSq += R[i][k] * R[i][k];
    }
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm < 1e-12) return null;

    const sign = R[k][k] >= 0 ? 1 : -1;
    const u0 = R[k][k] + sign * norm;
    const v = new Array(n - k);
    v[0] = u0;
    let vNormSq = u0 * u0;
    for (let i = k + 1; i < n; i++) {
      v[i - k] = R[i][k];
      vNormSq += v[i - k] * v[i - k];
    }
    if (vNormSq < 1e-30) return null;

    const beta = 2 / vNormSq;
    for (let j = k; j < m; j++) {
      let dot = 0;
      for (let i = k; i < n; i++) dot += v[i - k] * R[i][j];
      const factor = beta * dot;
      for (let i = k; i < n; i++) R[i][j] -= factor * v[i - k];
    }

    let dotB = 0;
    for (let i = k; i < n; i++) dotB += v[i - k] * rhs[i];
    const factorB = beta * dotB;
    for (let i = k; i < n; i++) rhs[i] -= factorB * v[i - k];
  }

  let maxDiag = 0;
  for (let i = 0; i < m; i++) {
    const absDiag = Math.abs(R[i][i]);
    if (absDiag > maxDiag) maxDiag = absDiag;
  }
  if (maxDiag < 1e-12) return null;

  const scaledP = new Array(m);
  for (let i = m - 1; i >= 0; i--) {
    if (Math.abs(R[i][i]) < maxDiag * 1e-11) return null;
    let sum = rhs[i];
    for (let j = i + 1; j < m; j++) sum -= R[i][j] * scaledP[j];
    scaledP[i] = sum / R[i][i];
  }

  const params = new Array(m);
  for (let j = 0; j < m; j++) {
    const p = scaledP[j] / colScales[j];
    if (!Number.isFinite(p)) return null;
    params[j] = p;
  }
  return params;
}

/**
 * Calcule en place la factorisation QR de Householder de A (n x m, n >= m)
 * et projette vecB dans rhsBuf, puis écrit R (m x m) et q (m) sans allocation par itération.
 * Tolère les colonnes nulles ou de rang déficient.
 */
function factorizeQRInPlace(A, vecB, n, m, R, q, rhsBuf, vBuf) {
  for (let i = 0; i < n; i++) rhsBuf[i] = vecB[i];

  for (let k = 0; k < m; k++) {
    let normSq = 0;
    for (let i = k; i < n; i++) {
      const val = A[i][k];
      normSq += val * val;
    }
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm < 1e-30) continue;

    const sign = A[k][k] >= 0 ? 1 : -1;
    const u0 = A[k][k] + sign * norm;
    vBuf[0] = u0;
    let vNormSq = u0 * u0;
    for (let i = k + 1; i < n; i++) {
      const vi = A[i][k];
      vBuf[i - k] = vi;
      vNormSq += vi * vi;
    }
    if (vNormSq < 1e-60) continue;

    const beta = 2 / vNormSq;
    for (let j = k; j < m; j++) {
      let dot = 0;
      for (let i = k; i < n; i++) dot += vBuf[i - k] * A[i][j];
      const factor = beta * dot;
      for (let i = k; i < n; i++) A[i][j] -= factor * vBuf[i - k];
    }

    let dotB = 0;
    for (let i = k; i < n; i++) dotB += vBuf[i - k] * rhsBuf[i];
    const factorB = beta * dotB;
    for (let i = k; i < n; i++) rhsBuf[i] -= factorB * vBuf[i - k];
  }

  for (let i = 0; i < m; i++) {
    const rRow = R[i];
    const aRow = A[i];
    for (let j = 0; j < i; j++) rRow[j] = 0;
    for (let j = i; j < m; j++) rRow[j] = aRow[j];
    q[i] = rhsBuf[i];
  }
}

/**
 * Résout le système augmenté amorti de Levenberg-Marquardt :
 *   min || [ R ; sqrt(lambda)*I ] * delta - [ q ; 0 ] ||_2
 * par décomposition QR de Householder sur une matrice (2m x m), coût O(m^3).
 */
function solveDampedQRStep(R, q, lambda) {
  const m = q.length;
  const sqrtLambda = Math.sqrt(lambda);
  const rows = 2 * m;

  const M = new Array(rows);
  const rhs = new Array(rows).fill(0);
  for (let i = 0; i < m; i++) {
    M[i] = R[i].slice();
    rhs[i] = q[i];
  }
  for (let i = 0; i < m; i++) {
    const row = new Array(m).fill(0);
    row[i] = sqrtLambda;
    M[m + i] = row;
  }

  for (let k = 0; k < m; k++) {
    let normSq = 0;
    for (let i = k; i < rows; i++) {
      normSq += M[i][k] * M[i][k];
    }
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm < 1e-30) return null;

    const sign = M[k][k] >= 0 ? 1 : -1;
    const u0 = M[k][k] + sign * norm;
    const v = new Array(rows - k);
    v[0] = u0;
    let vNormSq = u0 * u0;
    for (let i = k + 1; i < rows; i++) {
      v[i - k] = M[i][k];
      vNormSq += v[i - k] * v[i - k];
    }
    if (vNormSq < 1e-60) return null;

    const beta = 2 / vNormSq;
    for (let j = k; j < m; j++) {
      let dot = 0;
      for (let i = k; i < rows; i++) dot += v[i - k] * M[i][j];
      const factor = beta * dot;
      for (let i = k; i < rows; i++) M[i][j] -= factor * v[i - k];
    }

    let dotB = 0;
    for (let i = k; i < rows; i++) dotB += v[i - k] * rhs[i];
    const factorB = beta * dotB;
    for (let i = k; i < rows; i++) rhs[i] -= factorB * v[i - k];
  }

  const delta = new Array(m);
  for (let i = m - 1; i >= 0; i--) {
    if (!Number.isFinite(M[i][i]) || Math.abs(M[i][i]) < 1e-30) return null;
    let sum = rhs[i];
    for (let j = i + 1; j < m; j++) sum -= M[i][j] * delta[j];
    const val = sum / M[i][i];
    if (!Number.isFinite(val)) return null;
    delta[i] = val;
  }
  return delta;
}

/**
 * Résolution exacte par QR pour les 5 modèles prédéfinis linéaires en paramètres
 * (`linear`, `affine`, `quadratic`, `ln`, `log`).
 * Filtre les points hors domaine (ex. x <= 0 pour `ln` / `log`) et ne renvoie une erreur
 * que s'il ne reste pas assez de points valides.
 */
function fitLinearPredefined(modelType, data) {
  const m = PREDEFINED_PARAM_COUNTS[modelType];
  const matrixA = [];
  const vecB = [];
  let outOfDomainCount = 0;

  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    if (modelType === 'linear') {
      matrixA.push([x]);
      vecB.push(y);
    } else if (modelType === 'affine') {
      matrixA.push([x, 1]);
      vecB.push(y);
    } else if (modelType === 'quadratic') {
      matrixA.push([x * x, x, 1]);
      vecB.push(y);
    } else if (modelType === 'ln') {
      if (x <= 0) {
        outOfDomainCount++;
        continue;
      }
      matrixA.push([Math.log(x), 1]);
      vecB.push(y);
    } else if (modelType === 'log') {
      if (x <= 0) {
        outOfDomainCount++;
        continue;
      }
      matrixA.push([Math.log10(x), 1]);
      vecB.push(y);
    }
  }

  if (matrixA.length < m) {
    if ((modelType === 'ln' || modelType === 'log') && outOfDomainCount > 0) {
      return {
        params: null,
        error: "Pas assez de points avec une abscisse strictement positive (x > 0) pour un modèle logarithmique."
      };
    }
    return {
      params: null,
      error: `Pas assez de points valides pour ajuster ce modèle (minimum ${m} points).`
    };
  }

  const params = solveLinearQR(matrixA, vecB);
  if (!params || params.some(p => !Number.isFinite(p))) {
    return {
      params: null,
      error: "Impossible d'ajuster le modèle : les points sont trop alignés verticalement ou redondants."
    };
  }

  return { params, error: null };
}

/**
 * Résolution exacte pour un modèle personnalisé linéaire en ses paramètres.
 * Ignore les points isolés hors domaine (ex. x = 0 pour a/x + b ou x <= 0 pour a*ln(x) + b)
 * tant qu'il reste au moins `paramCount` points valides.
 */
function fitLinearCustom(f, data, paramCount) {
  if (!Array.isArray(data) || data.length < paramCount || paramCount < 1) return null;
  const zero = new Array(paramCount).fill(0);
  const unitVectors = [];
  for (let j = 0; j < paramCount; j++) {
    const vec = new Array(paramCount).fill(0);
    vec[j] = 1;
    unitVectors.push(vec);
  }

  const matrixA = [];
  const vecB = [];
  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const c = f(zero, x);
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
  return solveLinearQR(matrixA, vecB);
}

/**
 * Évalue la norme L2 des résidus avec pénalité 1e30 hors domaine ou en cas de non-finitude.
 */
function computeResidualNorm(f, data, params) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const val = f(params, data[i][0]);
    if (!Number.isFinite(val)) return 1e30;
    const diff = data[i][1] - val;
    sum += diff * diff;
  }
  const norm = Math.sqrt(sum);
  return Number.isFinite(norm) ? norm : 1e30;
}

/**
 * Optimisation non linéaire par Levenberg-Marquardt amorti :
 * - Normalisation dynamique des colonnes de la Jacobienne (invariant d'échelle).
 * - Résolution du pas amorti par QR de Householder (évite la perte de conditionnement de J^T J).
 * - Stratégie d'amortissement adaptative de Nielsen.
 * - Supporte une Jacobienne analytique optionnelle ou des différences finies centrées.
 */
function runLevenbergMarquardt(f, data, startParams, options) {
  const opts = typeof options === 'number' ? { maxIterations: options } : (options || {});
  const maxIterations = opts.maxIterations || 250;
  const jacobianFn = opts.jacobianFn || null;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  const n = data.length;
  const m = startParams.length;
  if (n < m || m < 1) return null;

  let params = startParams.slice();
  if (params.some(p => !Number.isFinite(p))) return null;

  let currentCost = 0;
  let maxAbsY = 1e-12;
  const xs = new Array(n);
  const ys = new Array(n);
  let residuals = new Array(n);
  let newResiduals = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = data[i][0];
    const y = data[i][1];
    xs[i] = x;
    ys[i] = y;
    if (Math.abs(y) > maxAbsY) maxAbsY = Math.abs(y);
    const val = f(params, x);
    if (!Number.isFinite(val)) return null;
    const r = y - val;
    residuals[i] = r;
    currentCost += r * r;
  }
  if (!Number.isFinite(currentCost)) return null;

  const costStopThreshold = 1e-13 * maxAbsY * Math.sqrt(n);
  if (Math.sqrt(currentCost) <= costStopThreshold) {
    return { params, norm: Math.sqrt(currentCost) };
  }

  let lambda = 1e-3;
  let nu = 2;

  // Tampons pré-alloués (zéro allocation par itération)
  const J = new Array(n);
  for (let i = 0; i < n; i++) J[i] = new Array(m);
  const colScale = new Array(m);
  const gradScaled = new Array(m);
  const R = new Array(m);
  for (let i = 0; i < m; i++) R[i] = new Array(m);
  const q = new Array(m);
  const rhsBuf = new Array(n);
  const vBuf = new Array(n);
  const pPlus = new Array(m);
  const pMinus = new Array(m);
  const candidate = new Array(m);

  for (let iter = 0; iter < maxIterations; iter++) {
    // 1. Calcul de la Jacobienne df/dp_j directement dans J
    let jacobianValid = true;
    if (jacobianFn) {
      for (let i = 0; i < n; i++) {
        if (!jacobianFn(params, xs[i], J[i])) {
          jacobianValid = false;
          break;
        }
      }
    } else {
      for (let k = 0; k < m; k++) {
        pPlus[k] = params[k];
        pMinus[k] = params[k];
      }
      for (let j = 0; j < m; j++) {
        const orig = params[j];
        const absOrig = Math.abs(orig);
        const h = 6e-6 * (absOrig > 0 ? absOrig : 1);
        const inv2h = 0.5 / h;
        const invh = 1 / h;
        pPlus[j] = orig + h;
        pMinus[j] = orig - h;

        for (let i = 0; i < n; i++) {
          const x = xs[i];
          const fPlus = f(pPlus, x);
          const fMinus = f(pMinus, x);
          let deriv;
          if (Number.isFinite(fPlus) && Number.isFinite(fMinus)) {
            deriv = (fPlus - fMinus) * inv2h;
          } else if (Number.isFinite(fPlus)) {
            const fCurr = ys[i] - residuals[i];
            deriv = (fPlus - fCurr) * invh;
          } else if (Number.isFinite(fMinus)) {
            const fCurr = ys[i] - residuals[i];
            deriv = (fCurr - fMinus) * invh;
          } else {
            deriv = NaN;
          }
          if (!Number.isFinite(deriv)) {
            jacobianValid = false;
            break;
          }
          J[i][j] = deriv;
        }
        pPlus[j] = orig;
        pMinus[j] = orig;
        if (!jacobianValid) break;
      }
    }
    if (!jacobianValid) break;

    // 2. Normalisation en place des colonnes de J et gradient normalisé J_s^T r
    let maxGrad = 0;
    for (let j = 0; j < m; j++) {
      let normSq = 0;
      for (let i = 0; i < n; i++) {
        const val = J[i][j];
        normSq += val * val;
      }
      const s = Math.sqrt(normSq);
      const scale = (Number.isFinite(s) && s > 1e-15) ? s : 1;
      colScale[j] = scale;
      const invScale = 1 / scale;
      let g = 0;
      for (let i = 0; i < n; i++) {
        const val = J[i][j] * invScale;
        J[i][j] = val;
        g += val * residuals[i];
      }
      gradScaled[j] = g;
      if (Math.abs(g) > maxGrad) maxGrad = Math.abs(g);
    }

    const currentNorm = Math.sqrt(currentCost);
    if (maxGrad < 1e-12 * Math.max(currentNorm, maxAbsY)) {
      break;
    }

    // 3. Factorisation QR en place de J normalisée une seule fois par itération externe
    factorizeQRInPlace(J, residuals, n, m, R, q, rhsBuf, vBuf);

    // 4. Recherche du facteur d'amortissement lambda (stratégie de Nielsen)
    let stepAccepted = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const deltaScaled = solveDampedQRStep(R, q, lambda);
      if (!deltaScaled) {
        lambda = Math.min(lambda * nu, 1e14);
        nu = Math.min(nu * 2, 1e6);
        continue;
      }

      let maxRelStep = 0;
      let predRed = 0;
      for (let j = 0; j < m; j++) {
        const step = deltaScaled[j] / colScale[j];
        candidate[j] = params[j] + step;
        const rel = Math.abs(step) / Math.max(Math.abs(params[j]), 1e-12);
        if (rel > maxRelStep) maxRelStep = rel;
        predRed += deltaScaled[j] * (gradScaled[j] + lambda * deltaScaled[j]);
      }

      let newCost = 0;
      let valid = true;
      for (let i = 0; i < n; i++) {
        const val = f(candidate, xs[i]);
        if (!Number.isFinite(val)) {
          valid = false;
          break;
        }
        const r = ys[i] - val;
        newResiduals[i] = r;
        newCost += r * r;
      }

      if (valid && Number.isFinite(newCost) && newCost < currentCost) {
        const actualRed = currentCost - newCost;
        const rho = predRed > 0 ? actualRed / predRed : 1;
        const relImprovement = actualRed / Math.max(currentCost, 1e-30);

        for (let j = 0; j < m; j++) params[j] = candidate[j];
        const tmpRes = residuals;
        residuals = newResiduals;
        newResiduals = tmpRes;
        currentCost = newCost;

        const factor = Math.max(1 / 3, 1 - Math.pow(2 * rho - 1, 3));
        lambda = Math.max(lambda * factor, 1e-12);
        nu = 2;
        stepAccepted = true;

        if (onProgress && (iter + 1) % 25 === 0) {
          onProgress(params);
        }

        if (maxRelStep < 1e-10 || relImprovement < 1e-14 || Math.sqrt(currentCost) <= costStopThreshold) {
          return { params, norm: Math.sqrt(currentCost) };
        }
        break;
      } else {
        lambda = Math.min(lambda * nu, 1e14);
        nu = Math.min(nu * 2, 1e6);
        if (lambda >= 1e13) break;
      }
    }

    if (!stepAccepted) {
      break;
    }
  }

  return { params, norm: Math.sqrt(currentCost) };
}

/**
 * Optimisation sans dérivée par la méthode du simplexe de Nelder-Mead.
 * Sert de filet de sécurité pour les modèles non dérivables (ex. custom avec abs(...))
 * ou les vallées difficiles où LM stagne.
 */
function runNelderMead(f, data, startParams, options) {
  const opts = options || {};
  const m = startParams.length;
  if (m < 1 || startParams.some(p => !Number.isFinite(p))) return null;

  const maxIterations = opts.maxIterations || Math.min(2000, 400 * m);
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const alpha = 1.0;
  const gamma = 2.0;
  const rho = 0.5;
  const sigma = 0.5;

  const evalFn = (p) => computeResidualNorm(f, data, p);

  const simplex = new Array(m + 1);
  simplex[0] = { x: startParams.slice(), f: evalFn(startParams) };

  for (let j = 0; j < m; j++) {
    const baseStep = Math.abs(startParams[j]) > 1e-6 ? startParams[j] * 0.05 : 0.05;
    let chosen = null;
    const stepTrials = [baseStep, -baseStep, baseStep * 0.1, -baseStep * 0.1];
    for (let t = 0; t < stepTrials.length; t++) {
      const candidate = startParams.slice();
      candidate[j] += stepTrials[t];
      const val = evalFn(candidate);
      if (val < 1e29) {
        chosen = { x: candidate, f: val };
        break;
      }
    }
    if (!chosen) {
      const candidate = startParams.slice();
      candidate[j] += baseStep;
      chosen = { x: candidate, f: evalFn(candidate) };
    }
    simplex[j + 1] = chosen;
  }

  for (let iter = 0; iter < maxIterations; iter++) {
    simplex.sort((a, b) => a.f - b.f);

    const best = simplex[0];
    const worst = simplex[m];
    const secondWorst = simplex[m - 1];

    // Critère d'arrêt : convergence du simplexe en valeur et en paramètres
    let maxParamSpread = 0;
    for (let i = 1; i <= m; i++) {
      for (let j = 0; j < m; j++) {
        const spread = Math.abs(simplex[i].x[j] - best.x[j]) / Math.max(Math.abs(best.x[j]), 1e-12);
        if (spread > maxParamSpread) maxParamSpread = spread;
      }
    }
    const fSpread = Math.abs(worst.f - best.f);
    if (fSpread <= 1e-12 * Math.max(best.f, 1e-12) && maxParamSpread < 1e-9) {
      break;
    }

    if (onProgress && (iter + 1) % 150 === 0 && best.f < 1e29) {
      onProgress(best.x);
    }

    // Centroïde des m meilleurs sommets
    const centroid = new Array(m).fill(0);
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) centroid[j] += simplex[i].x[j];
    }
    for (let j = 0; j < m; j++) centroid[j] /= m;

    // Réflexion
    const xr = new Array(m);
    for (let j = 0; j < m; j++) xr[j] = centroid[j] + alpha * (centroid[j] - worst.x[j]);
    const fr = evalFn(xr);

    if (fr < secondWorst.f && fr >= best.f) {
      simplex[m] = { x: xr, f: fr };
      continue;
    }

    // Expansion
    if (fr < best.f) {
      const xe = new Array(m);
      for (let j = 0; j < m; j++) xe[j] = centroid[j] + gamma * (xr[j] - centroid[j]);
      const fe = evalFn(xe);
      simplex[m] = fe < fr ? { x: xe, f: fe } : { x: xr, f: fr };
      continue;
    }

    // Contraction (externe ou interne)
    const xc = new Array(m);
    if (fr < worst.f) {
      for (let j = 0; j < m; j++) xc[j] = centroid[j] + rho * (xr[j] - centroid[j]);
    } else {
      for (let j = 0; j < m; j++) xc[j] = centroid[j] + rho * (worst.x[j] - centroid[j]);
    }
    const fc = evalFn(xc);
    if (fc < Math.min(fr, worst.f)) {
      simplex[m] = { x: xc, f: fc };
      continue;
    }

    // Réduction (shrink) vers le meilleur sommet
    for (let i = 1; i <= m; i++) {
      const xs = new Array(m);
      for (let j = 0; j < m; j++) {
        xs[j] = best.x[j] + sigma * (simplex[i].x[j] - best.x[j]);
      }
      simplex[i] = { x: xs, f: evalFn(xs) };
    }
  }

  simplex.sort((a, b) => a.f - b.f);
  if (!Number.isFinite(simplex[0].f) || simplex[0].f >= 1e29) return null;
  return { params: simplex[0].x, norm: simplex[0].f };
}

/**
 * Calcule des statistiques de base sur les données [x, y] (incluant positions du pic et du creux).
 */
function computeDataStats(data) {
  let minX = data[0][0], maxX = data[0][0];
  let minY = data[0][1], maxY = data[0][1];
  let xAtMinY = data[0][0], xAtMaxY = data[0][0];
  let sumY = 0;
  let maxAbsY = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) {
      minY = y;
      xAtMinY = x;
    }
    if (y > maxY) {
      maxY = y;
      xAtMaxY = x;
    }
    sumY += y;
    if (Math.abs(y) > maxAbsY) maxAbsY = Math.abs(y);
  }
  const meanY = sumY / data.length;
  let ssTot = 0;
  for (let i = 0; i < data.length; i++) {
    const dy = data[i][1] - meanY;
    ssTot += dy * dy;
  }
  const spanX = (maxX - minX) > 1e-12 ? (maxX - minX) : Math.max(Math.abs(maxX), 1);
  const spanY = (maxY - minY) > 1e-12 ? (maxY - minY) : Math.max(maxAbsY, 1e-6);
  return {
    minX,
    maxX,
    minY,
    maxY,
    xAtMinY,
    xAtMaxY,
    spanX,
    spanY,
    meanY,
    ssTot,
    stdNormY: Math.sqrt(ssTot),
    maxAbsY: Math.max(maxAbsY, 1e-12)
  };
}

/**
 * Normalise la représentation canonique des paramètres périodiques/amortis :
 * pulsation b >= 0, amplitude a >= 0, phase c dans [-pi, pi].
 * Préserve rigoureusement la valeur de f(params, x) pour tout x.
 */
function normalizePeriodicParams(modelType, params) {
  if (!Array.isArray(params)) return params;
  const isSin = modelType === 'sin' || modelType === 'dampedsin';
  const isCos = modelType === 'cos' || modelType === 'dampedcos';
  if (!isSin && !isCos) return params;

  const out = params.slice();
  let a = out[0];
  let b = out[1];
  let c = out[2];

  if (b < 0) {
    b = -b;
    c = isSin ? (Math.PI - c) : (-c);
  }
  if (a < 0) {
    a = -a;
    c += Math.PI;
  }
  c = ((c + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;

  out[0] = a;
  out[1] = b;
  out[2] = c;
  return out;
}

/**
 * Projection linéaire pour déterminer (a, c, d) optimaux à pulsation b (et amortissement d) fixés
 * pour `sin`, `cos`, `dampedsin`, `dampedcos`.
 */
function projectPeriodicLinear(modelType, data, b, decay) {
  if (!Number.isFinite(b) || Math.abs(b) < 1e-12) return null;
  const isDamped = modelType === 'dampedsin' || modelType === 'dampedcos';
  if (isDamped && (!Number.isFinite(decay) || Math.abs(decay) < 1e-12)) return null;

  const matrixA = new Array(data.length);
  const vecB = new Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    const env = isDamped ? Math.exp(-x / decay) : 1;
    if (!Number.isFinite(env)) return null;
    matrixA[i] = [Math.sin(b * x) * env, Math.cos(b * x) * env, 1];
    vecB[i] = y;
  }

  const sol = solveLinearQR(matrixA, vecB);
  if (!sol) return null;
  const alpha = sol[0];
  const beta = sol[1];
  const offset = sol[2];
  const amp = Math.sqrt(alpha * alpha + beta * beta);
  if (!Number.isFinite(amp) || amp < 1e-12) return null;

  const isSin = modelType === 'sin' || modelType === 'dampedsin';
  const phase = isSin ? Math.atan2(beta, alpha) : Math.atan2(-alpha, beta);
  return isDamped ? [amp, b, phase, decay, offset] : [amp, b, phase, offset];
}

/**
 * Génère des candidats de départ ciblés pour les 7 modèles prédéfinis non linéaires
 * lorsque la première passe LM ne suffit pas.
 */
function generatePredefinedMultiStartCandidates(modelType, f, data, initialGuess, stats) {
  const raw = [];
  const addIfValid = (cand) => {
    if (cand && cand.every(v => Number.isFinite(v))) {
      raw.push(cand);
    }
  };

  if (modelType === 'exp1' || modelType === 'exp2') {
    const b0 = initialGuess[1];
    const tauList = [
      b0 * 0.25,
      b0 * 0.5,
      b0 * 2,
      b0 * 4,
      stats.spanX / 3,
      stats.spanX,
      -stats.spanX / 3
    ];
    for (let k = 0; k < tauList.length; k++) {
      const tau = tauList[k];
      if (!Number.isFinite(tau) || Math.abs(tau) < 1e-12) continue;
      let num = 0;
      let den = 0;
      let ok = true;
      for (let i = 0; i < data.length; i++) {
        const e = Math.exp(-data[i][0] / tau);
        if (!Number.isFinite(e)) {
          ok = false;
          break;
        }
        const basis = modelType === 'exp1' ? e : (1 - e);
        num += basis * data[i][1];
        den += basis * basis;
      }
      if (ok && den > 1e-30 && Number.isFinite(num / den)) {
        addIfValid([num / den, tau]);
      }
    }
  } else if (modelType === 'power') {
    const expList = [initialGuess[1], 1, 2, 0.5, -1, -2, 3, -0.5];
    for (let k = 0; k < expList.length; k++) {
      const b = expList[k];
      if (!Number.isFinite(b)) continue;
      let num = 0;
      let den = 0;
      let ok = true;
      for (let i = 0; i < data.length; i++) {
        const xb = Math.pow(data[i][0], b);
        if (!Number.isFinite(xb)) {
          ok = false;
          break;
        }
        num += xb * data[i][1];
        den += xb * xb;
      }
      if (ok && den > 1e-30 && Number.isFinite(num / den)) {
        addIfValid([num / den, b]);
      }
    }
  } else if (modelType === 'sin' || modelType === 'cos') {
    const b0 = Math.abs(initialGuess[1]) > 1e-12 ? Math.abs(initialGuess[1]) : (Math.PI / stats.spanX);
    const freqFactors = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0];
    for (let k = 0; k < freqFactors.length; k++) {
      const projected = projectPeriodicLinear(modelType, data, b0 * freqFactors[k], null);
      addIfValid(projected);
    }
    addIfValid([initialGuess[0], b0, initialGuess[2] + Math.PI, initialGuess[3]]);
  } else if (modelType === 'dampedsin' || modelType === 'dampedcos') {
    const b0 = Math.abs(initialGuess[1]) > 1e-12 ? Math.abs(initialGuess[1]) : (Math.PI / stats.spanX);
    const d0 = Math.abs(initialGuess[3]) > 1e-12 ? Math.abs(initialGuess[3]) : stats.spanX;
    const freqFactors = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
    const decayValues = [stats.spanX * 0.25, stats.spanX * 0.6, d0, stats.spanX * 2.5];
    for (let fi = 0; fi < freqFactors.length; fi++) {
      for (let di = 0; di < decayValues.length; di++) {
        const projected = projectPeriodicLinear(modelType, data, b0 * freqFactors[fi], decayValues[di]);
        addIfValid(projected);
      }
    }
    addIfValid([initialGuess[0], b0, initialGuess[2] + Math.PI, d0, initialGuess[4]]);
  }

  const scored = [];
  for (let i = 0; i < raw.length; i++) {
    const norm = computeResidualNorm(f, data, raw[i]);
    if (norm < 1e29) {
      scored.push({ params: raw[i], norm });
    }
  }
  scored.sort((a, b) => a.norm - b.norm);

  const selected = [];
  for (let i = 0; i < scored.length && selected.length < 5; i++) {
    const cand = scored[i];
    const isDuplicate = selected.some(s =>
      s.params.every((v, idx) => Math.abs(v - cand.params[idx]) < 1e-6 * Math.max(Math.abs(v), 1))
    );
    if (!isDuplicate) selected.push(cand);
  }
  return selected;
}

/**
 * Génère des estimations initiales multi-échelles adaptées aux ordres de grandeur des données
 * pour les modèles personnalisés non linéaires.
 */
function generateCustomStartCandidates(f, data, paramCount, initialGuess, precomputedStats) {
  const stats = precomputedStats || computeDataStats(data);
  const spanX = stats.spanX;
  const spanY = stats.spanY;
  const scaleY = Math.max(Math.abs(stats.maxY), Math.abs(stats.minY), 1e-6);
  const ampY = (stats.maxY - stats.minY) / 2 || scaleY;
  const meanY = stats.meanY;
  const tauGuess = spanX / 3;
  const midX = (stats.minX + stats.maxX) / 2;
  const widthGuess = spanX / 6;
  const xPeak = stats.xAtMaxY;
  const xDip = stats.xAtMinY;

  // Estimation grossière de pulsation si oscillations détectées
  const sorted = data.slice().sort((p1, p2) => p1[0] - p2[0]);
  let crossings = 0;
  for (let i = 1; i < sorted.length; i++) {
    if ((sorted[i][1] - meanY) * (sorted[i - 1][1] - meanY) < 0) crossings++;
  }
  const omegaGuess = crossings > 0 ? (Math.PI * crossings / spanX) : (Math.PI / spanX);
  const freqGuess = omegaGuess / (2 * Math.PI);

  const rawCandidates = [];
  if (Array.isArray(initialGuess) && initialGuess.length === paramCount && initialGuess.every(v => Number.isFinite(v))) {
    rawCandidates.push(initialGuess.slice());
  }

  rawCandidates.push(
    new Array(paramCount).fill(1),
    new Array(paramCount).fill(0.5),
    new Array(paramCount).fill(-1),
    new Array(paramCount).fill(scaleY),
    new Array(paramCount).fill(tauGuess)
  );

  const makePattern = (vals) => {
    const arr = new Array(paramCount);
    for (let i = 0; i < paramCount; i++) {
      arr[i] = vals[i % vals.length];
    }
    return arr;
  };

  rawCandidates.push(
    makePattern([scaleY, tauGuess, meanY, 0]),
    makePattern([-scaleY, tauGuess, meanY, 0]),
    makePattern([scaleY, 1 / tauGuess, meanY, 0]),
    makePattern([ampY, omegaGuess, 0, meanY, tauGuess]),
    makePattern([ampY, freqGuess, 0, meanY, tauGuess]),
    makePattern([scaleY, 1, meanY, tauGuess]),
    makePattern([scaleY, -1, meanY, tauGuess]),
    makePattern([meanY, scaleY / spanX, tauGuess, 1]),
    makePattern([meanY, -scaleY / spanX, tauGuess, 1]),
    makePattern([1, stats.minX - spanX * 0.5, meanY]),
    makePattern([scaleY, stats.maxX + spanX * 0.5, meanY]),
    makePattern([scaleY / spanX, midX, stats.minY]),
    makePattern([-scaleY / spanX, midX, stats.maxY]),
    // Motifs centrés sur pic / creux (Gaussienne, Lorentzienne, résonance RLC, diffraction, sigmoïde)
    makePattern([spanY, xPeak, widthGuess, stats.minY]),
    makePattern([scaleY, xPeak, widthGuess, stats.minY]),
    makePattern([spanY, xDip, widthGuess, stats.maxY]),
    makePattern([stats.maxY, spanY, xDip, widthGuess]),
    makePattern([stats.minY, spanY, xPeak, widthGuess]),
    makePattern([scaleY, 5, xPeak, stats.minY]),
    makePattern([stats.minY, spanY, 4 / spanX, midX]),
    makePattern([stats.minY, spanY, -4 / spanX, midX])
  );

  // Évaluation et tri des candidats valides
  const scored = [];
  for (let i = 0; i < rawCandidates.length; i++) {
    const cand = rawCandidates[i];
    if (cand.some(v => !Number.isFinite(v))) continue;
    const norm = computeResidualNorm(f, data, cand);
    if (norm < 1e29) {
      scored.push({ params: cand, norm });
    }
  }

  scored.sort((a, b) => a.norm - b.norm);

  // Sélection des candidats distincts les plus prometteurs
  const selected = [];
  for (let i = 0; i < scored.length && selected.length < 6; i++) {
    const cand = scored[i];
    const isDuplicate = selected.some(s =>
      s.params.every((v, idx) => Math.abs(v - cand.params[idx]) < 1e-9)
    );
    if (!isDuplicate) selected.push(cand);
  }

  if (selected.length === 0) {
    selected.push({ params: new Array(paramCount).fill(1), norm: 1e30 });
  }
  return selected;
}

/**
 * Ajuste un modèle prédéfini non linéaire (power, exp1, exp2, sin, cos, dampedsin, dampedcos).
 */
function fitNonlinearPredefined(modelType, f, rawData, initialGuess) {
  const m = PREDEFINED_PARAM_COUNTS[modelType];
  let data = rawData;

  let startGuess = (Array.isArray(initialGuess) && initialGuess.length === m && initialGuess.every(v => Number.isFinite(v)))
    ? initialGuess.slice()
    : new Array(m).fill(1);

  // Pour le modèle puissance : si un point x <= 0 empêche l'évaluation (ex. exposant négatif ou non entier)
  // ou rend la Jacobienne invalide (ln(x) indéfini pour x <= 0), filtrer sur x > 0 s'il reste suffisamment de points valides.
  if (modelType === 'power' && (computeResidualNorm(f, data, startGuess) >= 1e29 || data.some(pt => pt[0] <= 0))) {
    const positiveData = data.filter(pt => pt[0] > 0);
    if (positiveData.length >= m) {
      data = positiveData;
    }
  }

  if (data.length < m) {
    return {
      params: null,
      error: `Pas assez de points valides pour ajuster ce modèle (minimum ${m} points).`
    };
  }

  const stats = computeDataStats(data);
  const jacobianFn = getJacobian(modelType);
  // Seuils basés sur R² pour éviter de lancer multi-start / Nelder-Mead sur des données bruitées déjà bien ajustées :
  // R² >= 0.985 <=> norm <= sqrt(0.015) * stdNormY ≈ 0.122 * stdNormY
  // R² >= 0.95  <=> norm <= sqrt(0.05)  * stdNormY ≈ 0.224 * stdNormY
  const refNorm = stats.stdNormY > 1e-12 ? stats.stdNormY : (stats.spanY * Math.sqrt(data.length));
  const multiStartThreshold = 0.12 * refNorm;
  const nelderMeadThreshold = 0.22 * refNorm;
  const excellentNorm = 1e-6 * refNorm;

  let bestParams = null;
  let bestNorm = Infinity;

  const reportProgress = (p) => {
    self.postMessage({ type: 'partial_update', params: p.slice() });
  };

  // 1. Passe LM principale à partir de initialGuess
  const primaryLM = runLevenbergMarquardt(f, data, startGuess, {
    maxIterations: 250,
    jacobianFn,
    onProgress: reportProgress
  });
  if (primaryLM && Number.isFinite(primaryLM.norm) && primaryLM.norm < bestNorm) {
    bestNorm = primaryLM.norm;
    bestParams = primaryLM.params;
    reportProgress(bestParams);
  }

  // 2. Multi-start ciblé uniquement si la première passe n'a pas atteint un bon R²
  if (!bestParams || bestNorm > multiStartThreshold) {
    const candidates = generatePredefinedMultiStartCandidates(modelType, f, data, startGuess, stats);
    for (let i = 0; i < candidates.length; i++) {
      const lmRes = runLevenbergMarquardt(f, data, candidates[i].params, {
        maxIterations: 200,
        jacobianFn
      });
      if (lmRes && Number.isFinite(lmRes.norm) && lmRes.norm < bestNorm) {
        bestNorm = lmRes.norm;
        bestParams = lmRes.params;
        reportProgress(bestParams);
        if (bestNorm <= excellentNorm) break;
      }
    }
  }

  // 3. Filet de sécurité sans dérivée (Nelder-Mead) uniquement si LM a échoué ou stagné
  if (!bestParams || bestNorm > nelderMeadThreshold) {
    const nmBudget = Math.min(1200, Math.max(250, Math.floor(200000 / Math.max(data.length, 1))));
    const nmStart = bestParams || startGuess;
    const nmRes = runNelderMead(f, data, nmStart, { maxIterations: nmBudget, onProgress: reportProgress });
    if (nmRes && Number.isFinite(nmRes.norm) && nmRes.norm < bestNorm) {
      bestNorm = nmRes.norm;
      bestParams = nmRes.params;
      // Petit raffinage LM depuis le point trouvé par Nelder-Mead
      const refined = runLevenbergMarquardt(f, data, bestParams, {
        maxIterations: 100,
        jacobianFn
      });
      if (refined && Number.isFinite(refined.norm) && refined.norm < bestNorm) {
        bestNorm = refined.norm;
        bestParams = refined.params;
      }
    }
  }

  if (!bestParams || !Number.isFinite(bestNorm) || bestNorm >= 1e29 || bestParams.some(p => !Number.isFinite(p))) {
    return {
      params: null,
      error: "L'ajustement du modèle n'a pas pu converger sur ces données."
    };
  }

  return {
    params: normalizePeriodicParams(modelType, bestParams),
    error: null
  };
}

// Écouteur pour les messages venant du thread principal
self.onmessage = async function (e) {
  const { data, modelType, initialGuess, compiledBody, isLinear, paramCount } = e.data || {};

  if (!Array.isArray(data) || data.length === 0) {
    self.postMessage({
      type: 'error',
      success: false,
      error: "Données insuffisantes pour effectuer la modélisation."
    });
    return;
  }

  // --- Cas 1 : Modèle personnalisé ---
  if (modelType === 'custom') {
    try {
      if (!compiledBody || typeof compiledBody !== 'string') {
        self.postMessage({
          type: 'error',
          success: false,
          error: "Expression du modèle personnalisé manquante ou invalide."
        });
        return;
      }

      const f = new Function('a', 'x', `return ${compiledBody};`);
      const m = paramCount || (Array.isArray(initialGuess) ? initialGuess.length : 0);
      if (m < 1) {
        self.postMessage({
          type: 'error',
          success: false,
          error: "Aucun paramètre à ajuster dans le modèle personnalisé."
        });
        return;
      }

      // 1a. Modèle linéaire en ses paramètres : résolution exacte par QR
      if (isLinear) {
        const linearParams = fitLinearCustom(f, data, m);
        if (linearParams && linearParams.every(p => Number.isFinite(p))) {
          self.postMessage({ type: 'final_result', success: true, params: linearParams });
          return;
        }
      }

      // 1b. Modèle non linéaire (ou repli si matrice singulière) : multi-start + LM amélioré
      const stats = computeDataStats(data);
      const refNorm = stats.stdNormY > 1e-12 ? stats.stdNormY : (stats.spanY * Math.sqrt(data.length));
      const excellentNorm = 1e-7 * refNorm;
      const candidates = generateCustomStartCandidates(f, data, m, initialGuess, stats);
      let bestParams = null;
      let bestNorm = Infinity;

      const reportProgress = (p) => {
        self.postMessage({ type: 'partial_update', params: p.slice() });
      };

      for (let i = 0; i < candidates.length; i++) {
        const lmResult = runLevenbergMarquardt(f, data, candidates[i].params, {
          maxIterations: 200,
          onProgress: reportProgress
        });
        if (lmResult && Number.isFinite(lmResult.norm) && lmResult.norm < bestNorm) {
          bestNorm = lmResult.norm;
          bestParams = lmResult.params;
          if (bestNorm <= excellentNorm) break;
        }
      }

      if (bestParams) {
        reportProgress(bestParams);
      }

      // 1c. Filet de sécurité sans dérivée (Nelder-Mead) pour les fonctions non dérivables (ex. abs) ou vallées plates
      const needsNelderMead = !bestParams || bestNorm > 5e-3 * refNorm;
      if (needsNelderMead) {
        const nmBudget = Math.min(1600, Math.max(300, Math.floor(200000 / Math.max(data.length, 1))));
        const nmStart = bestParams || ((candidates[0] && candidates[0].norm < 1e29) ? candidates[0].params : new Array(m).fill(1));
        const nmResult = runNelderMead(f, data, nmStart, {
          maxIterations: nmBudget,
          onProgress: reportProgress
        });
        if (nmResult && Number.isFinite(nmResult.norm) && nmResult.norm < bestNorm) {
          bestNorm = nmResult.norm;
          bestParams = nmResult.params;
        }
      }

      if (!bestParams || !Number.isFinite(bestNorm) || bestNorm >= 1e29 || bestParams.some(p => !Number.isFinite(p))) {
        self.postMessage({
          type: 'error',
          success: false,
          error: "L'ajustement du modèle personnalisé n'a pas pu converger sur ces données."
        });
        return;
      }

      self.postMessage({ type: 'final_result', success: true, params: bestParams });
    } catch (error) {
      self.postMessage({ type: 'error', success: false, error: error.message });
    }
    return;
  }

  // --- Cas 2 : Modèles prédéfinis ---
  if (!PREDEFINED_PARAM_COUNTS[modelType]) {
    self.postMessage({
      type: 'error',
      success: false,
      error: `Type de modèle non pris en charge : ${modelType}`
    });
    return;
  }

  try {
    // 2a. Modèles prédéfinis linéaires : résolution directe et exacte par QR
    if (LINEAR_PREDEFINED_TYPES[modelType]) {
      const { params, error } = fitLinearPredefined(modelType, data);
      if (error || !params) {
        self.postMessage({
          type: 'error',
          success: false,
          error: error || "L'ajustement linéaire a échoué."
        });
        return;
      }
      self.postMessage({ type: 'final_result', success: true, params });
      return;
    }

    // 2b. Modèles prédéfinis non linéaires : LM analytique + multi-start + Nelder-Mead
    const f = getFunction(modelType);
    const { params, error } = fitNonlinearPredefined(modelType, f, data, initialGuess);
    if (error || !params) {
      self.postMessage({
        type: 'error',
        success: false,
        error: error || "L'ajustement du modèle a échoué."
      });
      return;
    }

    self.postMessage({ type: 'final_result', success: true, params });
  } catch (error) {
    self.postMessage({ type: 'error', success: false, error: error.message });
  }
};
