/**
 * fitter.worker.js
 * Ce Web Worker est dédié à l'ajustement de modèle (fitting) en utilisant Alglib.
 * Il reçoit les données, le type de modèle et une estimation initiale,
 * puis effectue le calcul en arrière-plan pour ne pas geler l'interface utilisateur.
 */

// On importe la librairie Alglib dans le scope du worker.
let alglibLoadError = null;
try {
  // Charge le script Alglib dans le scope global du worker.
  importScripts('../../common/alglib/alglib-v1.1.0.js'); 
} catch (e) {
  alglibLoadError = e;
  console.error("Alglib n'a pas pu être chargé via importScripts.", e);
}

/**
 * Recrée la fonction mathématique du modèle à partir de son type.
 * Cette fonction est une copie de `getFunction` de la classe Model,
 * mais elle est autonome et ne dépend pas de `this`.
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
 * Résout min ||A * p - b||_2 par décomposition QR de Householder (tableaux JS standards).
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
    let normSq = 0;
    for (let i = 0; i < n; i++) {
      const v = matrixA[i][j];
      if (!Number.isFinite(v)) return null;
      normSq += v * v;
    }
    const scale = Math.sqrt(normSq);
    if (!Number.isFinite(scale) || scale < 1e-15) return null;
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
 * Résolution exacte pour un modèle personnalisé linéaire en ses paramètres.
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
    const c = f(zero, x);
    if (!Number.isFinite(c)) return null;

    const row = new Array(paramCount);
    for (let j = 0; j < paramCount; j++) {
      const val = f(unitVectors[j], x);
      if (!Number.isFinite(val)) return null;
      row[j] = val - c;
    }
    matrixA.push(row);
    vecB.push(y - c);
  }

  return solveLinearQR(matrixA, vecB);
}

/**
 * Résout un petit système linéaire M * x = b par élimination de Gauss avec pivot partiel.
 */
function solveSmallLinearSystem(M, b) {
  const n = b.length;
  const A = new Array(n);
  const rhs = b.slice();
  for (let i = 0; i < n; i++) A[i] = M[i].slice();

  for (let k = 0; k < n; k++) {
    let pivotRow = k;
    let maxVal = Math.abs(A[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(A[i][k]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = i;
      }
    }
    if (!Number.isFinite(maxVal) || maxVal < 1e-18) return null;
    if (pivotRow !== k) {
      const tmpRow = A[k]; A[k] = A[pivotRow]; A[pivotRow] = tmpRow;
      const tmpVal = rhs[k]; rhs[k] = rhs[pivotRow]; rhs[pivotRow] = tmpVal;
    }

    for (let i = k + 1; i < n; i++) {
      const factor = A[i][k] / A[k][k];
      for (let j = k + 1; j < n; j++) {
        A[i][j] -= factor * A[k][j];
      }
      rhs[i] -= factor * rhs[k];
    }
  }

  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = rhs[i];
    for (let j = i + 1; j < n; j++) sum -= A[i][j] * x[j];
    const val = sum / A[i][i];
    if (!Number.isFinite(val)) return null;
    x[i] = val;
  }
  return x;
}

/**
 * Évalue la norme L2 des résidus avec pénalité hors domaine.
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
 * Optimisation non linéaire par Levenberg-Marquardt amorti avec Jacobienne par différences finies centrées.
 */
function runLevenbergMarquardt(f, data, startParams, maxIterations) {
  const n = data.length;
  const m = startParams.length;
  let params = startParams.slice();
  let currentCost = 0;

  const residuals = new Array(n);
  for (let i = 0; i < n; i++) {
    const val = f(params, data[i][0]);
    if (!Number.isFinite(val)) return null;
    const r = data[i][1] - val;
    residuals[i] = r;
    currentCost += r * r;
  }
  if (!Number.isFinite(currentCost)) return null;

  let lambda = 1e-3;
  const J = new Array(n);
  for (let i = 0; i < n; i++) J[i] = new Array(m);

  for (let iter = 0; iter < maxIterations; iter++) {
    // Jacobienne d(f)/dp_j
    let jacobianValid = true;
    for (let j = 0; j < m; j++) {
      const h = Math.max(Math.abs(params[j]) * 1e-6, 1e-7);
      const pPlus = params.slice();
      const pMinus = params.slice();
      pPlus[j] += h;
      pMinus[j] -= h;

      for (let i = 0; i < n; i++) {
        const x = data[i][0];
        const fPlus = f(pPlus, x);
        const fMinus = f(pMinus, x);
        if (Number.isFinite(fPlus) && Number.isFinite(fMinus)) {
          J[i][j] = (fPlus - fMinus) / (2 * h);
        } else if (Number.isFinite(fPlus)) {
          const fCurr = f(params, x);
          J[i][j] = Number.isFinite(fCurr) ? (fPlus - fCurr) / h : 0;
        } else if (Number.isFinite(fMinus)) {
          const fCurr = f(params, x);
          J[i][j] = Number.isFinite(fCurr) ? (fCurr - fMinus) / h : 0;
        } else {
          jacobianValid = false;
          break;
        }
      }
      if (!jacobianValid) break;
    }
    if (!jacobianValid) break;

    // J^T J et J^T r
    const JTJ = new Array(m);
    const JTr = new Array(m).fill(0);
    for (let r = 0; r < m; r++) {
      JTJ[r] = new Array(m).fill(0);
      for (let c = 0; c < m; c++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += J[i][r] * J[i][c];
        JTJ[r][c] = sum;
      }
      let sumR = 0;
      for (let i = 0; i < n; i++) sumR += J[i][r] * residuals[i];
      JTr[r] = sumR;
    }

    let stepAccepted = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const damped = new Array(m);
      for (let r = 0; r < m; r++) {
        damped[r] = JTJ[r].slice();
        const diag = Math.max(damped[r][r], 1e-12);
        damped[r][r] += lambda * diag;
      }

      const delta = solveSmallLinearSystem(damped, JTr);
      if (!delta) {
        lambda *= 10;
        continue;
      }

      const candidate = new Array(m);
      let maxRelStep = 0;
      for (let j = 0; j < m; j++) {
        candidate[j] = params[j] + delta[j];
        const rel = Math.abs(delta[j]) / Math.max(Math.abs(params[j]), 1e-8);
        if (rel > maxRelStep) maxRelStep = rel;
      }

      let newCost = 0;
      const newResiduals = new Array(n);
      let valid = true;
      for (let i = 0; i < n; i++) {
        const val = f(candidate, data[i][0]);
        if (!Number.isFinite(val)) {
          valid = false;
          break;
        }
        const r = data[i][1] - val;
        newResiduals[i] = r;
        newCost += r * r;
      }

      if (valid && Number.isFinite(newCost) && newCost < currentCost) {
        const improvement = (currentCost - newCost) / Math.max(currentCost, 1e-30);
        params = candidate;
        for (let i = 0; i < n; i++) residuals[i] = newResiduals[i];
        currentCost = newCost;
        lambda = Math.max(lambda * 0.3, 1e-12);
        stepAccepted = true;
        if (maxRelStep < 1e-9 || improvement < 1e-12) {
          return { params, norm: Math.sqrt(currentCost) };
        }
        break;
      } else {
        lambda = Math.min(lambda * 5, 1e12);
      }
    }

    if (!stepAccepted && lambda >= 1e11) {
      break;
    }
  }

  return { params, norm: Math.sqrt(currentCost) };
}

/**
 * Génère des estimations initiales multi-échelles adaptées aux ordres de grandeur des données
 * pour les modèles personnalisés non linéaires.
 */
function generateCustomStartCandidates(f, data, paramCount) {
  let minX = data[0][0], maxX = data[0][0];
  let minY = data[0][1], maxY = data[0][1];
  let sumY = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i][0];
    const y = data[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumY += y;
  }

  const spanX = (maxX - minX) > 1e-12 ? (maxX - minX) : (Math.max(Math.abs(maxX), 1));
  const scaleY = Math.max(Math.abs(maxY), Math.abs(minY), 1e-6);
  const ampY = (maxY - minY) / 2 || scaleY;
  const meanY = sumY / data.length;
  const tauGuess = spanX / 3;

  // Estimation grossière de pulsation si oscillations détectées
  const sorted = data.slice().sort((p1, p2) => p1[0] - p2[0]);
  let crossings = 0;
  for (let i = 1; i < sorted.length; i++) {
    if ((sorted[i][1] - meanY) * (sorted[i - 1][1] - meanY) < 0) crossings++;
  }
  const omegaGuess = crossings > 0 ? (Math.PI * crossings / spanX) : (Math.PI / spanX);
  const freqGuess = omegaGuess / (2 * Math.PI);

  const rawCandidates = [
    new Array(paramCount).fill(1),
    new Array(paramCount).fill(0.5),
    new Array(paramCount).fill(-1),
    new Array(paramCount).fill(scaleY),
    new Array(paramCount).fill(tauGuess)
  ];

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
    makePattern([1, minX - spanX * 0.5, meanY]),
    makePattern([scaleY, maxX + spanX * 0.5, meanY])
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
  for (let i = 0; i < scored.length && selected.length < 4; i++) {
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

// Écouteur pour les messages venant du thread principal
self.onmessage = async function (e) {
  const { data, modelType, initialGuess, compiledBody, isLinear, paramCount } = e.data;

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

      // 1. Si le modèle est linéaire en ses paramètres : résolution exacte par QR
      if (isLinear) {
        const linearParams = fitLinearCustom(f, data, m);
        if (linearParams && linearParams.every(p => Number.isFinite(p))) {
          self.postMessage({ type: 'final_result', success: true, params: linearParams });
          return;
        }
      }

      // 2. Modèle non linéaire (ou repli si matrice singulière) : multi-start + Levenberg-Marquardt
      const candidates = generateCustomStartCandidates(f, data, m);
      let bestParams = null;
      let bestNorm = Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const lmResult = runLevenbergMarquardt(f, data, candidates[i].params, 100);
        if (lmResult && Number.isFinite(lmResult.norm) && lmResult.norm < bestNorm) {
          bestNorm = lmResult.norm;
          bestParams = lmResult.params;
        }
      }

      if (bestParams) {
        self.postMessage({ type: 'partial_update', params: bestParams.slice() });
      }

      // 3. Raffinage ou secours via Alglib si disponible et si le résidu n'est pas déjà quasi nul
      let maxAbsY = 1;
      for (let i = 0; i < data.length; i++) {
        const ay = Math.abs(data[i][1]);
        if (ay > maxAbsY) maxAbsY = ay;
      }
      const needsAlglib = !bestParams || bestNorm > 1e-11 * maxAbsY * Math.sqrt(data.length);

      if (needsAlglib && self.Alglib) {
        let iterationCount = 0;
        const fn1 = function (a) {
          iterationCount++;
          if (iterationCount % 1000 === 0) {
            self.postMessage({ type: 'partial_update', params: Array.from(a) });
          }
          return computeResidualNorm(f, data, a);
        };

        const startGuess = bestParams || candidates[0].params || initialGuess || new Array(m).fill(1);
        const scales = startGuess.map(v => {
          const av = Math.abs(v);
          return Number.isFinite(av) && av > 1e-6 ? av : 1;
        });

        let solver = new Alglib();
        solver.add_function(fn1);
        await solver.promise;
        solver.solve('min', startGuess, scales);
        const alglibParams = solver.get_results();
        const termType = solver.termType;
        solver.remove();

        if (termType !== -8 && Array.isArray(alglibParams) && alglibParams.every(p => Number.isFinite(p))) {
          const alglibNorm = computeResidualNorm(f, data, alglibParams);
          if (alglibNorm < bestNorm) {
            bestNorm = alglibNorm;
            bestParams = alglibParams;
          }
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

  if (!self.Alglib) {
    self.postMessage({
      type: 'error',
      success: false,
      error: alglibLoadError
        ? `Alglib n'a pas pu être chargé : ${alglibLoadError.message || alglibLoadError}`
        : "La bibliothèque Alglib n'a pas pu être chargée dans le Web Worker."
    });
    return;
  }

  let iterationCount = 0; // Compteur d'itérations

  try {
    const f = getFunction(modelType);

    const fn1 = function (a) {
      iterationCount++;

      // Notification périodique de l'état intermédiaire
      if (iterationCount % 1000 === 0) {
        self.postMessage({ 
          type: 'partial_update', 
          params: Array.from(a) 
        });
      }

      // Calcul des moindres carrés avec protection contre les singularités et divisions par zéro
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const val = f(a, data[i][0]);
        if (!Number.isFinite(val)) return 1e30; // Pénalité forte si le paramètre sort du domaine
        const diff = data[i][1] - val;
        sum += diff * diff;
      }
      const norm = Math.sqrt(sum);
      if (!Number.isFinite(norm)) return 1e30;
      return norm;
    };

    let solver = new Alglib();
    solver.add_function(fn1);
    await solver.promise;

    solver.solve('min', initialGuess);
    let params = solver.get_results();
    const termType = solver.termType;
    solver.remove();

    if (termType === -8 || (Array.isArray(params) && params.some(p => !Number.isFinite(p)))) {
      self.postMessage({
        type: 'error',
        success: false,
        error: "L'ajustement a échoué : divergence numérique dans Alglib."
      });
      return;
    }

    // Émission du résultat final
    self.postMessage({ type: 'final_result', success: true, params: params });

  } catch (error) {
    self.postMessage({ type: 'error', success: false, error: error.message });
  }
};
