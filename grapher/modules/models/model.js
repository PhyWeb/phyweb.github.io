import SymbolValidator from '../symbolValidator.js';
import { parseCellValue } from './parseCellValue.js';
import {
  CUSTOM_MODEL_TYPE,
  DEFAULT_MODEL_RESOLUTION,
  SUPPORTED_MODEL_TYPES,
  isSupportedModelType,
  getModelEquationString,
  getModelFunction,
  getModelName,
  getModelParamCount
} from './modelDefinitions.js';
import { parseCustomModelExpression } from './customModel.js';
import { estimateInitialGuess } from './modelInitialGuess.js';

let fallbackModelIdCounter = 0;

function generateModelId(data = null) {
  const existingIds = new Set(
    Array.isArray(data?.models) ? data.models.map(m => m?.id).filter(Boolean) : []
  );
  if (typeof Highcharts !== 'undefined' && typeof Highcharts.uniqueKey === 'function') {
    let candidate = Highcharts.uniqueKey();
    let guard = 0;
    while (existingIds.has(candidate) && guard < 10000) {
      candidate = Highcharts.uniqueKey();
      guard++;
    }
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  let candidate;
  do {
    fallbackModelIdCounter += 1;
    candidate = `model-${fallbackModelIdCounter}`;
  } while (existingIds.has(candidate));
  return candidate;
}

export class Model {
  constructor(x, y, type, data, color, line, lineWidth, lineStyle, options = {}) {
    this.x = x; // Courbe pour les valeurs x
    this.y = y; // Courbe pour les valeurs y

    this.id = generateModelId(data);

    this.data = data; // On stocke l'instance complète de Data

    this.type = type; // Ex: "linear", "quadratic", "custom"
    this.visible = true; // Si le modèle est visible sur le graphe
    this.parameters = []; // Paramètres du modèle (a, b, c...)

    this.customExpression = null; // Expression libre pour les modèles de type "custom"
    this._compiledCustomBody = null;
    this._compiledCustomFn = null;
    this._customParamNames = [];
    this._customIsLinear = false;

    this.rmse = 0; // Ecart quadratique moyen
    this.rSquared = 0; // Coefficient de corrélation

    this.color = color;
    this.line = line;
    this.lineWidth = lineWidth;
    this.lineStyle = lineStyle;

    this.minX = null; // Bornes pour le tracé du modèle
    this.maxX = null; // Bornes pour le tracé du modèle

    this.activeWorker = null;
    this.resolveFit = null;
    this.lastPartialParams = null;

    if (this.type === CUSTOM_MODEL_TYPE && options && options.customExpression) {
      this.setCustomExpression(options.customExpression, {
        symbolValidator: options.symbolValidator || null,
        ignoreSymbols: options.ignoreSymbols || [],
        angleUnit: options.angleUnit
      });
    }
  }

  _getAngleUnit(explicitAngleUnit) {
    if (explicitAngleUnit === 'deg' || explicitAngleUnit === 'rad') {
      return explicitAngleUnit;
    }
    return this.data?.settings?.angleUnit === 'deg' ? 'deg' : 'rad';
  }

  /**
   * Définit, valide et compile l'expression d'un modèle personnalisé.
   * @param {string} rawExpression
   * @param {{ symbolValidator?: object|null, ignoreSymbols?: string[], angleUnit?: 'rad'|'deg' }} [options]
   */
  setCustomExpression(rawExpression, { symbolValidator = null, ignoreSymbols = [], angleUnit } = {}) {
    const parsed = parseCustomModelExpression(rawExpression, {
      xTitle: this.x?.title,
      yTitle: this.y?.title,
      symbolValidator,
      ignoreSymbols,
      angleUnit: this._getAngleUnit(angleUnit)
    });

    if (!parsed.isValid) {
      throw new Error(parsed.error || 'Expression de modèle invalide.');
    }

    this.customExpression = parsed.expression;
    this._compiledCustomBody = parsed.compiledBody;
    this._compiledCustomFn = parsed.fn;
    this._customParamNames = [...parsed.paramNames];
    this._customIsLinear = parsed.isLinear;
    this.lastPartialParams = null;

    return parsed;
  }

  /**
   * Recompile l'expression d'un modèle personnalisé (ex. après restauration .pw ou renommage).
   * @returns {boolean}
   */
  compileCustomExpression() {
    if (this.type !== CUSTOM_MODEL_TYPE || !this.customExpression) {
      return false;
    }

    const parsed = parseCustomModelExpression(this.customExpression, {
      xTitle: this.x?.title,
      yTitle: this.y?.title,
      angleUnit: this._getAngleUnit()
    });

    if (!parsed.isValid) {
      this._compiledCustomBody = null;
      this._compiledCustomFn = null;
      this._customParamNames = [];
      this._customIsLinear = false;
      return false;
    }

    this.customExpression = parsed.expression;
    this._compiledCustomBody = parsed.compiledBody;
    this._compiledCustomFn = parsed.fn;
    this._customParamNames = [...parsed.paramNames];
    this._customIsLinear = parsed.isLinear;

    // Réaligne l'ordre de this.parameters si nécessaire après chargement .pw
    if (Array.isArray(this.parameters) && this.parameters.length === parsed.paramNames.length) {
      const byName = new Map(this.parameters.map(p => [p.name, p]));
      if (parsed.paramNames.every(name => byName.has(name))) {
        this.parameters = parsed.paramNames.map(name => byName.get(name));
      }
    }

    return true;
  }

  getEquationString() {
    return getModelEquationString(this.type, this.x.title, this.y.title, this.parameters, this.customExpression);
  }

  getModelName() {
    return getModelName(this.type);
  }

  _getFunction() {
    if (this.type === CUSTOM_MODEL_TYPE) {
      if (!this._compiledCustomFn && this.customExpression) {
        this.compileCustomExpression();
      }
      return this._compiledCustomFn || (() => NaN);
    }
    return getModelFunction(this.type);
  }

  _buildData() {
    let data = [];
    for (let i = 0; i < this.x.length; i++) {
      const numX = parseCellValue(this.x[i]);
      const numY = parseCellValue(this.y[i]);

      if (numX === null || numY === null) {
        continue;
      }

      if (this.minX !== null && numX < this.minX) {
        continue;
      }
      if (this.maxX !== null && numX > this.maxX) {
        continue;
      }

      data.push([numX, numY]);
    }
    return data;
  }

  calculate(x) {
    const f = this._getFunction();
    const params = this.parameters.map(p => p.value);
    return f(params, x);
  }

  _estimateInitialGuess(data) {
    return estimateInitialGuess(this.type, data);
  }

  // Application des paramètres ajustés au modèle
  _applyParams(params, data) {
    if (
      this.type === CUSTOM_MODEL_TYPE &&
      Array.isArray(this._customParamNames) &&
      this._customParamNames.length === params.length
    ) {
      const previousUnits = new Map();
      this.parameters.forEach(p => {
        const u = p.unit || (this.data && this.data.parameters && this.data.parameters[p.name]?.unit) || '';
        if (u) previousUnits.set(p.name, u);
      });

      const nextNamesSet = new Set(this._customParamNames);
      if (this.data && this.data.parameters) {
        this.parameters.forEach(p => {
          if (!nextNamesSet.has(p.name)) {
            delete this.data.parameters[p.name];
          }
        });
      }

      this.parameters = this._customParamNames.map((paramName, i) => {
        const paramValue = params[i];
        const unit = previousUnits.get(paramName) || (this.data && this.data.parameters && this.data.parameters[paramName]?.unit) || '';
        if (this.data && this.data.parameters) {
          this.data.parameters[paramName] = { value: paramValue, unit, type: 'model' };
        }
        return unit ? { name: paramName, value: paramValue, unit } : { name: paramName, value: paramValue };
      });

      this.calculateRMSE(data);
      this.calculateRSquared(data);
      return;
    }

    const canPreserveNames = Array.isArray(this.parameters) &&
      this.parameters.length === params.length &&
      this.parameters.every(p => p && typeof p.name === 'string' && p.name.trim() !== '');

    if (canPreserveNames) {
      params.forEach((paramValue, i) => {
        const paramName = this.parameters[i].name;
        this.parameters[i].value = paramValue;
        const currentUnit = this.parameters[i].unit || (this.data && this.data.parameters && this.data.parameters[paramName]?.unit) || '';
        if (currentUnit) {
          this.parameters[i].unit = currentUnit;
        }
        if (this.data && this.data.parameters) {
          if (this.data.parameters[paramName]) {
            this.data.parameters[paramName].value = paramValue;
          } else {
            this.data.parameters[paramName] = { value: paramValue, unit: currentUnit, type: 'model' };
          }
        }
      });
    } else {
      if (this.data && this.data.parameters) {
        this.parameters.forEach(param => {
          delete this.data.parameters[param.name];
        });
      }
      this.parameters.length = 0;

      const baseNames = ['a', 'b', 'c', 'd', 'k', 'f'];
      params.forEach((paramValue, i) => {
        let baseName = baseNames[i] || `p${i}`;
        let finalName = baseName;
        let counter = 1;
        while (
          SymbolValidator.isReserved(finalName) ||
          (this.data && this.data.parameters && this.data.parameters.hasOwnProperty(finalName)) ||
          (this.data && this.data.curves && this.data.curves.some(c => c.title === finalName))
        ) {
          finalName = `${baseName}${counter}`;
          counter++;
        }
        this.parameters.push({ name: finalName, value: paramValue });
        if (this.data && this.data.parameters) {
          this.data.parameters[finalName] = { value: paramValue, unit: '', type: 'model' };
        }
      });
    }

    this.calculateRMSE(data);
    this.calculateRSquared(data);
  }

  // Ajustement du modèle par régression non linéaire via un Web Worker
  fit() {
    return new Promise((resolve, reject) => {
      const data = this._buildData();
      if (this.type === CUSTOM_MODEL_TYPE) {
        if (!this._compiledCustomBody && this.customExpression) {
          this.compileCustomExpression();
        }
        if (!this._compiledCustomBody || !this._customParamNames.length) {
          return reject(new Error("Expression du modèle personnalisé invalide."));
        }
        if (data.length < Math.max(2, this._customParamNames.length)) {
          return reject(new Error("Pas assez de données valides pour le nombre de paramètres du modèle."));
        }
      } else if (data.length < 2) {
        return reject(new Error("Pas assez de données valides."));
      }

      if (this.activeWorker) {
        this.cancelFit();
      }

      this.lastPartialParams = null;

      const worker = new Worker(new URL('../fitter.worker.js', import.meta.url));
      this.activeWorker = worker;
      this.resolveFit = resolve;

      const finishWorker = () => {
        try { worker.terminate(); } catch (_) {}
        if (this.activeWorker === worker) {
          this.activeWorker = null;
          this.resolveFit = null;
        }
        this.lastPartialParams = null;
        document.dispatchEvent(new CustomEvent('model-fit-end', { detail: { model: this } }));
      };

      document.dispatchEvent(new CustomEvent('model-fit-start', { detail: { model: this } }));

      worker.onmessage = (e) => {
        if (this.activeWorker !== worker) return;
        const message = e.data;
        if (!message || typeof message !== 'object') return;

        if (message.type === 'partial_update') {
          if (Array.isArray(message.params)) {
            this.lastPartialParams = message.params;
          }
        } else if (message.type === 'final_result') {
          if (message.success) {
            let applyError = null;
            try {
              this._applyParams(message.params, data);
            } catch (err) {
              applyError = err;
            } finally {
              finishWorker();
            }
            if (applyError) {
              reject(applyError);
            } else {
              resolve(this);
            }
          } else {
            finishWorker();
            reject(new Error(message.error));
          }
        } else if (message.type === 'error') {
          finishWorker();
          reject(new Error(message.error));
        }
      };

      worker.onerror = (error) => {
        if (this.activeWorker !== worker) return;
        finishWorker();
        reject(error);
      };

      if (this.type === CUSTOM_MODEL_TYPE) {
        const guessSize = this._customParamNames.length;
        const initialGuess = Array(guessSize).fill(1);

        worker.postMessage({
          data: data,
          modelType: this.type,
          initialGuess: initialGuess,
          compiledBody: this._compiledCustomBody,
          isLinear: this._customIsLinear,
          paramCount: guessSize
        });
      } else {
        const guessSize = getModelParamCount(this.type);
        let initialGuess = this._estimateInitialGuess(data);
        if (!initialGuess || initialGuess.length !== guessSize || initialGuess.some(v => !isFinite(v))) {
          initialGuess = Array(guessSize).fill(1);
        }

        worker.postMessage({
          data: data,
          modelType: this.type,
          initialGuess: initialGuess
        });
      }
    });
  }

  // Annulation propre sans appliquer de paramètres partiels (ex. suppression du modèle, redémarrage d'un fit)
  cancelFit() {
    if (this.activeWorker) {
      const worker = this.activeWorker;
      this.activeWorker = null;
      this.lastPartialParams = null;
      try { worker.terminate(); } catch (_) {}

      document.dispatchEvent(new CustomEvent('model-fit-end', { detail: { model: this } }));
      if (this.resolveFit) {
        const resolve = this.resolveFit;
        this.resolveFit = null;
        resolve(this);
      }
    } else {
      this.lastPartialParams = null;
    }
  }

  // Interruption volontaire du calcul d'ajustement en cours (conserve le dernier résultat intermédiaire s'il existe)
  stopFit() {
    if (this.activeWorker) {
      const worker = this.activeWorker;
      const partialParams = this.lastPartialParams;
      this.activeWorker = null;
      this.lastPartialParams = null;
      try { worker.terminate(); } catch (_) {}

      if (Array.isArray(partialParams)) {
        const data = this._buildData();
        this._applyParams(partialParams, data);
      }

      document.dispatchEvent(new CustomEvent('model-fit-end', { detail: { model: this } }));
      if (this.resolveFit) {
        const resolve = this.resolveFit;
        this.resolveFit = null;
        resolve(this);
      }
    }
  }

  getHighResData(minX, maxX, points = DEFAULT_MODEL_RESOLUTION) {
    if (!Array.isArray(this.parameters) || this.parameters.length === 0) {
      return [];
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      return [];
    }
    if (!isSupportedModelType(this.type)) {
      console.error("Modèle non pris en charge pour la génération de données haute résolution.");
      return [];
    }

    const data = [];
    points = Math.max(2, points);
    const step = (maxX - minX) / (points - 1);
    const f = this._getFunction();
    const params = this.parameters.map(p => p.value);

    try {
      const finiteAbsYs = [];
      for (let i = 0; i < points; i++) {
        const x = minX + i * step;
        const y = f(params, x);
        const isValid = Number.isFinite(y);
        if (isValid) finiteAbsYs.push(Math.abs(y));
        // Highcharts attend null pour les points hors domaine (NaN / ±Infinity)
        data.push([x, isValid ? y : null]);
      }

      // Coupe les asymptotes verticales (ex. 1/x, tan) entre deux échantillons finis de signes opposés
      if (finiteAbsYs.length >= 6) {
        const sortedAbs = finiteAbsYs.slice().sort((a, b) => a - b);
        const medianAbsY = sortedAbs[Math.floor(sortedAbs.length / 2)];
        const absDiffs = [];
        for (let i = 1; i < data.length; i++) {
          const yPrev = data[i - 1][1];
          const yCurr = data[i][1];
          if (yPrev !== null && yCurr !== null) {
            absDiffs.push(Math.abs(yCurr - yPrev));
          }
        }
        if (absDiffs.length >= 5) {
          absDiffs.sort((a, b) => a - b);
          const medianDy = absDiffs[Math.floor(absDiffs.length / 2)];
          const jumpThreshold = Math.max(50 * medianDy, 1e-6);
          const poleFloor = Math.max(5 * medianAbsY, 1e-6);
          for (let i = 1; i < data.length; i++) {
            const yPrev = data[i - 1][1];
            const yCurr = data[i][1];
            if (
              yPrev !== null &&
              yCurr !== null &&
              yPrev * yCurr < 0 &&
              Math.abs(yPrev) > poleFloor &&
              Math.abs(yCurr) > poleFloor &&
              Math.abs(yCurr - yPrev) > jumpThreshold
            ) {
              data.splice(i, 0, [(data[i - 1][0] + data[i][0]) / 2, null]);
              i++;
            }
          }
        }
      }

      return data;
    } catch {
      return [];
    }
  }

  calculateRMSE(data) {
    if (this.parameters.length === 0) {
      this.rmse = 0;
      return;
    }

    const points = data || this._buildData();

    const f = this._getFunction();
    const paramValues = this.parameters.map(p => p.value);
    let sumOfSquaredErrors = 0;
    let validPointsCount = 0;

    for (let i = 0; i < points.length; i++) {
      const xVal = points[i][0];
      const yVal = points[i][1];

      if (xVal !== null && yVal !== null && isFinite(xVal) && isFinite(yVal)) {
        const predictedY = f(paramValues, xVal);
        if (!isFinite(predictedY)) {
          continue;
        }
        const error = yVal - predictedY;
        sumOfSquaredErrors += Math.pow(error, 2);
        validPointsCount++;
      }
    }

    const rmseValue = validPointsCount > 0 ? Math.sqrt(sumOfSquaredErrors / validPointsCount) : 0;
    this.rmse = isFinite(rmseValue) ? rmseValue : null;
  }

  calculateRSquared(data) {
    const points = data || this._buildData();
    if (this.parameters.length === 0 || points.length < 2) {
      this.rSquared = 0;
      return;
    }

    const f = this._getFunction();
    const paramValues = this.parameters.map(p => p.value);
    const evaluatedPoints = [];

    for (let i = 0; i < points.length; i++) {
      const xVal = points[i][0];
      const yVal = points[i][1];
      if (xVal !== null && yVal !== null && isFinite(xVal) && isFinite(yVal)) {
        const predictedY = f(paramValues, xVal);
        if (isFinite(predictedY)) {
          evaluatedPoints.push([yVal, predictedY]);
        }
      }
    }

    if (evaluatedPoints.length < 2) {
      this.rSquared = 0;
      return;
    }

    const meanY = evaluatedPoints.reduce((sum, pt) => sum + pt[0], 0) / evaluatedPoints.length;

    let totalSumOfSquares = 0;
    let residualSumOfSquares = 0;

    for (let i = 0; i < evaluatedPoints.length; i++) {
      const [yVal, predictedY] = evaluatedPoints[i];
      totalSumOfSquares += Math.pow(yVal - meanY, 2);
      residualSumOfSquares += Math.pow(yVal - predictedY, 2);
    }

    let rSquaredValue;
    if (totalSumOfSquares === 0) {
      rSquaredValue = residualSumOfSquares === 0 ? 1 : 0;
    } else {
      rSquaredValue = 1 - (residualSumOfSquares / totalSumOfSquares);
    }

    this.rSquared = isFinite(rSquaredValue) ? rSquaredValue : null;
  }
}

export default Model;
