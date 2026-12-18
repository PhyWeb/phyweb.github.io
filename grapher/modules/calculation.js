import { stripInlineComment } from './io/formulaUtils.js';
import {
  numericalDerivative,
  numericalIntegration,
  movingAverageSmooth
} from './calculation/numericalAnalysis.js';
import {
  normalizeFunctionAliases,
  normalizeMathConstants,
  normalizeFunctionCases,
  preprocessSpecialCharacters,
  preprocessDecimalCommas
} from './calculation/expressionPreprocessor.js';
import { translateMathError } from './calculation/mathErrorTranslator.js';
import { parseCellValue } from './models/parseCellValue.js';

/*----------------------------------------------------------------------------------------------
--------------------------------------------Calculation-----------------------------------------
----------------------------------------------------------------------------------------------*/
export default class Calculation {
  /**
   * @param {object} initialSettings
   */
  constructor(initialSettings) {
    this.scalarFunctions = [
      'sqrt', 'cbrt', 'abs', 'sign', 'exp', 'log', 'ln',
      'round', 'floor', 'ceil',
      'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
      'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'
    ];

    this.derivatePoints = initialSettings.derivatePoints; // Nombre de points pour la dérivation
    this.derivateEdges = initialSettings.derivateEdges; // Calculer les bords ou non
    this.angleUnit = initialSettings?.angleUnit === 'deg' ? 'deg' : 'rad'; // Unité des angles ('rad' ou 'deg')

    // Créer une instance de math.js pré-configurée pour gérer les opérations sur les tableaux.
    this.mathInstance = this.createConfiguredMathInstance();
  }

  /**
   * Crée et configure une instance de math.js en utilisant math.typed pour la robustesse.
   * Cette méthode garantit que les fonctions scalaires et la puissance s'appliquent
   * élément par élément lorsqu'elles reçoivent un tableau/une matrice.
   * @returns {object} Une instance de math.js configurée.
   */
  createConfiguredMathInstance() {
    const mathInstance = math.create(math.all);

    // Créer 'ln' comme un alias pour la fonction 'log' (logarithme népérien par défaut)
    mathInstance.import({ ln: mathInstance.log });

    // Redéfinir 'log' pour qu'il soit le logarithme en base 10
    mathInstance.import({ log: mathInstance.log10 }, { override: true });

    // Garantir la reconnaissance de pi insensible à la casse dans le scope
    mathInstance.import({ Pi: mathInstance.pi }, { override: false });

    // Fonction sqr(x) = x² (syntaxe Pascal/Regressi), null-aware et vectorisée
    const safeSqr = (val) => {
      if (val === null || val === undefined || typeof val !== 'number' || !Number.isFinite(val)) return null;
      const res = val * val;
      return Number.isFinite(res) ? res : null;
    };
    const typedSqr = mathInstance.typed('sqr', {
      'Array | Matrix': (x) => mathInstance.map(x, safeSqr),
      'any': safeSqr
    });
    mathInstance.import({ sqr: typedSqr }, { override: true });

    // Redéfinir les fonctions scalaires pour qu'elles fonctionnent sur les tableaux
    const directTrigFunctions = new Set(['sin', 'cos', 'tan']);
    const inverseTrigFunctions = new Set(['asin', 'acos', 'atan']);

    this.scalarFunctions.forEach(name => {
      const originalFn = mathInstance[name];
      if (typeof originalFn !== 'function') return;

      const isDirectTrig = directTrigFunctions.has(name);
      const isInverseTrig = inverseTrigFunctions.has(name);

      const sanitize = (val) => {
        if (val === null || val === undefined) return null;
        try {
          if (isDirectTrig && this.angleUnit === 'deg') {
            if (typeof val !== 'number' || !Number.isFinite(val)) return null;
            const mod360 = ((val % 360) + 360) % 360;
            if (name === 'sin' && (mod360 === 0 || mod360 === 180)) return 0;
            if (name === 'cos' && (mod360 === 90 || mod360 === 270)) return 0;
            if (name === 'tan') {
              if (mod360 === 90 || mod360 === 270) return null;
              if (mod360 === 0 || mod360 === 180) return 0;
            }
            const res = originalFn(val * Math.PI / 180);
            return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
          }

          let res = originalFn(val);
          if (isInverseTrig && this.angleUnit === 'deg' && typeof res === 'number' && Number.isFinite(res)) {
            res = res * 180 / Math.PI;
          }
          return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
        } catch {
          return null;
        }
      };

      const typedFn = mathInstance.typed(name, {
        'Array | Matrix': (x) => mathInstance.map(x, sanitize),
        'any': sanitize
      });
      mathInstance.import({ [name]: typedFn }, { override: true });
    });

    // Rendre les opérateurs arithmétiques "null-aware" et finis dans R
    const configureOperator = (name, operation) => {
      const originalFunc = mathInstance[name];
      const safeOp = (a, b) => {
        if (a === null || b === null || a === undefined || b === undefined) return null;
        try {
          const res = operation(a, b);
          return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
        } catch {
          return null;
        }
      };

      const typedFunc = mathInstance.typed(name, {
        'Array | Matrix, Array | Matrix': (a, b) => mathInstance.map(a, b, (valA, valB) => safeOp(valA, valB)),
        'Array | Matrix, any': (a, b) => mathInstance.map(a, valA => safeOp(valA, b)),
        'any, Array | Matrix': (a, b) => mathInstance.map(b, valB => safeOp(a, valB)),
        'any, any': (a, b) => {
          if (a === null || b === null || a === undefined || b === undefined) return null;
          try {
            const res = originalFunc(a, b);
            return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
          } catch {
            return null;
          }
        }
      });
      mathInstance.import({ [name]: typedFunc }, { override: true });
    };

    configureOperator('add', (a, b) => a + b);
    configureOperator('subtract', (a, b) => a - b);
    configureOperator('multiply', (a, b) => a * b);
    configureOperator('divide', (a, b) => a / b);

    // atan2 élément par élément, null-safe et sensible à angleUnit ('rad' / 'deg')
    const safeAtan2 = (y, x) => {
      if (y === null || x === null || y === undefined || x === undefined) return null;
      if (typeof y !== 'number' || typeof x !== 'number') return null;
      const res = Math.atan2(y, x);
      if (!Number.isFinite(res)) return null;
      return this.angleUnit === 'deg' ? res * 180 / Math.PI : res;
    };
    const typedAtan2 = mathInstance.typed('atan2', {
      'Array | Matrix, Array | Matrix': (y, x) => mathInstance.map(y, x, (valY, valX) => safeAtan2(valY, valX)),
      'Array | Matrix, any': (y, x) => mathInstance.map(y, valY => safeAtan2(valY, x)),
      'any, Array | Matrix': (y, x) => mathInstance.map(x, valX => safeAtan2(y, valX)),
      'any, any': safeAtan2
    });
    mathInstance.import({ atan2: typedAtan2 }, { override: true });

    // Fonctions statistiques / agrégation "null-aware" (ignorent les cellules vides/null)
    const extractFiniteValues = (input) => {
      const arr = input && typeof input.toArray === 'function' ? input.toArray() : input;
      if (!Array.isArray(arr)) return [];
      return arr.filter(v => typeof v === 'number' && Number.isFinite(v));
    };

    ['mean', 'median', 'std', 'min', 'max', 'sum'].forEach(name => {
      const originalFn = mathInstance[name];
      if (typeof originalFn !== 'function') return;

      const safeStatFn = (...args) => {
        if (args.length === 1) {
          const arg = args[0];
          if (arg === null || arg === undefined) return null;
          if (Array.isArray(arg) || (arg && typeof arg.toArray === 'function')) {
            const valid = extractFiniteValues(arg);
            if (valid.length === 0) return null;
            try {
              const res = originalFn(valid);
              return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
            } catch {
              return null;
            }
          }
          if (typeof arg === 'number' && Number.isFinite(arg)) {
            return name === 'std' ? 0 : arg;
          }
          return null;
        }

        const flat = [];
        for (const a of args) {
          if (a === null || a === undefined) continue;
          if (Array.isArray(a) || (a && typeof a.toArray === 'function')) {
            flat.push(...extractFiniteValues(a));
          } else if (typeof a === 'number' && Number.isFinite(a)) {
            flat.push(a);
          }
        }
        if (flat.length === 0) return null;
        try {
          const res = originalFn(flat);
          return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
        } catch {
          return null;
        }
      };

      mathInstance.import({ [name]: safeStatFn }, { override: true });
    });

    // Rendre les opérateurs unaires "null-aware" et finis dans R
    const configureUnaryOperator = (name) => {
      const originalFunc = mathInstance[name];
      const safeUnary = (x) => {
        if (x === null || x === undefined) return null;
        try {
          const res = originalFunc(x);
          return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
        } catch {
          return null;
        }
      };
      const typedFunc = mathInstance.typed(name, {
        'Array | Matrix': (x) => mathInstance.map(x, safeUnary),
        'null': () => null,
        'any': safeUnary
      });
      mathInstance.import({ [name]: typedFunc }, { override: true });
    };

    configureUnaryOperator('unaryMinus');
    configureUnaryOperator('unaryPlus');

    // Redéfinir la fonction de puissance (pour l'opérateur ^)
    const originalPow = mathInstance.pow;
    const safePow = (base, exponent) => {
      if (base === null || exponent === null || base === undefined || exponent === undefined) return null;
      try {
        const res = originalPow(base, exponent);
        return (typeof res === 'number' && Number.isFinite(res)) ? res : null;
      } catch {
        return null;
      }
    };
    const typedPow = mathInstance.typed('pow', {
      'Array | Matrix, Array | Matrix': (base, exponent) => mathInstance.map(base, exponent, (b, e) => safePow(b, e)),
      'Array | Matrix, any': function (base, exponent) {
        return mathInstance.map(base, (b) => {
          if (b === null || exponent === null) return null;
          if (b < 0 && exponent % 1 !== 0) return null;
          return safePow(b, exponent);
        });
      },
      'any, Array | Matrix': function (base, exponent) {
        return mathInstance.map(exponent, (e) => {
          if (e === null || base === null) return null;
          if (base < 0 && e % 1 !== 0) return null;
          return safePow(base, e);
        });
      },
      'any, any': function (base, exponent) {
        if (base === null || exponent === null) return null;
        return safePow(base, exponent);
      }
    });
    mathInstance.import({ pow: typedPow }, { override: true });

    // --- Dérivation numérique ---
    const typedDiff = mathInstance.typed('diff', {
      'number, Array | Matrix': (y, x) => mathInstance.zeros((x && x.length !== undefined) ? x.length : (x.size && x.size()[0]) || 0).toArray(),
      'Array | Matrix, Array | Matrix': (y, x) => numericalDerivative(y, x, this.derivatePoints, this.derivateEdges),
      'Array | Matrix, number': () => {
        throw new Error('Impossible de dériver par rapport à une constante.');
      },
      'number, number': () => {
        throw new Error('Impossible de dériver par rapport à une constante.');
      },
    });
    mathInstance.import({ diff: typedDiff }, { override: true });

    // --- Intégration numérique (primitive par trapèzes cumulés) ---
    const typedIntegrate = mathInstance.typed('integrate', {
      'Array | Matrix, Array | Matrix': (y, x) => numericalIntegration(y, x, 0),
      'Array | Matrix, Array | Matrix, number': (y, x, y0) => numericalIntegration(y, x, y0),
      'number, Array | Matrix': (y, x) => {
        const xArr = x && x.toArray ? x.toArray() : x;
        return numericalIntegration(new Array(xArr.length).fill(y), xArr, 0);
      },
      'number, Array | Matrix, number': (y, x, y0) => {
        const xArr = x && x.toArray ? x.toArray() : x;
        return numericalIntegration(new Array(xArr.length).fill(y), xArr, y0);
      },
      'Array | Matrix, number': () => {
        throw new Error("Impossible d'intégrer par rapport à une constante.");
      },
      'number, number': () => {
        throw new Error("Impossible d'intégrer par rapport à une constante.");
      },
      'Array | Matrix, number, number': () => {
        throw new Error("Impossible d'intégrer par rapport à une constante.");
      },
      'number, number, number': () => {
        throw new Error("Impossible d'intégrer par rapport à une constante.");
      }
    });
    mathInstance.import({ integrate: typedIntegrate }, { override: true });

    // --- Lissage par moyenne mobile centrée ---
    const typedSmooth = mathInstance.typed('smooth', {
      'Array | Matrix': (y) => movingAverageSmooth(y, 5),
      'Array | Matrix, number': (y, n) => movingAverageSmooth(y, n),
      'number': (y) => y,
      'number, number': (y) => y
    });
    mathInstance.import({ smooth: typedSmooth }, { override: true });

    return mathInstance;
  }

  _normalizeFunctionCases(expression) {
    return normalizeFunctionCases(expression, this.getAvailableFunctions());
  }

  preprocessSpecialCharacters(expression) {
    return preprocessSpecialCharacters(expression);
  }

  preprocessDecimalCommas(expression) {
    return preprocessDecimalCommas(expression);
  }

  stripInlineComment(str) {
    return stripInlineComment(str);
  }

  preprocessExpression(expression) {
    if (!expression || typeof expression !== 'string') return expression;
    let clean = stripInlineComment(expression);
    clean = normalizeFunctionAliases(clean);
    clean = this.preprocessDecimalCommas(clean);
    clean = this.preprocessSpecialCharacters(clean);
    clean = normalizeMathConstants(clean);
    clean = this._normalizeFunctionCases(clean);
    return clean;
  }

  /**
   * Évalue une seule expression mathématique.
   * @param {string} expression - La chaîne de caractères de la formule à évaluer.
   * @param {object} scope - Le scope contenant les variables disponibles pour le calcul.
   * @returns Le résultat du calcul.
   */
  evaluate(expression, scope) {
    const cleanExpression = this.preprocessExpression(expression);
    return this.mathInstance.evaluate(cleanExpression, scope);
  }

  /**
   * Évalue un bloc de formules en gérant les dépendances et en validant les variables.
   * @param {Array<object>} formulas - Un tableau d'objets {variableName, expression, unit}.
   * @param {object} initialScope - Le scope de base avec les courbes et paramètres initiaux.
   * @returns {{results: Array<object>, errors: Array<object>}} Un objet contenant les résultats et les erreurs.
   */
  evaluateBlock(formulas, initialScope) {
    const toArr = (v) => (v && v.toArray ? v.toArray() : v);

    let maxCurveLength = 0;
    for (const key in initialScope) {
      const value = initialScope[key];
      const isParam = typeof value === 'object' && value !== null && !Array.isArray(value) && value.hasOwnProperty('value');
      if (!isParam) {
        const arr = toArr(value);
        if (arr && typeof arr.length === 'number' && arr.length > maxCurveLength) {
          maxCurveLength = arr.length;
        }
      }
    }

    const scope = {};
    for (const key in initialScope) {
      const value = initialScope[key];
      if (typeof value === 'object' && value !== null && !Array.isArray(value) && value.hasOwnProperty('value')) {
        scope[key] = value.value;
      } else {
        const rawArray = toArr(value);
        const cleanedArray = [];
        const len = rawArray ? rawArray.length : 0;
        if (len > 0) {
          const targetLen = Math.max(len, maxCurveLength);
          for (let i = 0; i < targetLen; i++) {
            if (i >= len) {
              cleanedArray.push(null);
              continue;
            }
            const val = rawArray[i];
            if (val === null || val === undefined || String(val).trim() === '') {
              cleanedArray.push(null);
              continue;
            }
            cleanedArray.push(parseCellValue(val));
          }
        }
        scope[key] = cleanedArray;
      }
    }

    const definedInBlock = new Set(formulas.map(f => f.variableName));
    let pendingCalculations = [...formulas];
    const successfulResults = [];

    let progressMade = true;
    const maxIterations = pendingCalculations.length;
    let iteration = 0;

    while (pendingCalculations.length > 0 && progressMade && iteration <= maxIterations) {
      progressMade = false;
      iteration++;

      const remainingForNextLoop = [];

      for (const calc of pendingCalculations) {
        try {
          const cleanExpression = this.preprocessExpression(calc.expression);

          const expressionNode = this.mathInstance.parse(cleanExpression);
          expressionNode.traverse((node, path, parent) => {
            if (node.isSymbolNode) {
              const symbol = node.name;
              const hasOwnInScope = Object.prototype.hasOwnProperty.call(scope, symbol);
              const isPendingInBlock = definedInBlock.has(symbol) && !hasOwnInScope;
              if (isPendingInBlock) {
                throw new Error(`La variable "${symbol}" n'est pas définie.`);
              }
              const isMathBuiltin = Object.prototype.hasOwnProperty.call(this.mathInstance, symbol);
              if (!hasOwnInScope && !isMathBuiltin) {
                if (parent && parent.isFunctionNode && parent.fn === node) {
                  throw new Error(`La fonction "${symbol}" n'est pas reconnue.`);
                }
                throw new Error(`La variable "${symbol}" n'est pas définie.`);
              }
              if (hasOwnInScope && Array.isArray(scope[symbol]) && scope[symbol].length === 0) {
                throw new Error(`La grandeur "${symbol}" ne contient aucune donnée.`);
              }
              if (hasOwnInScope && scope[symbol] === null) {
                throw new Error(`Le paramètre "${symbol}" n'a pas de valeur valide.`);
              }
            }
          });

          const resultData = expressionNode.evaluate(scope);

          if (resultData === null) {
            throw new Error(`Le résultat n'est pas défini dans les réels (hors du domaine de validité).`);
          }

          if (typeof resultData === 'number' && !Number.isFinite(resultData)) {
            throw new Error(`Le calcul a produit une valeur non finie (${resultData}).`);
          }

          const isParameter = typeof resultData === 'number';
          const isCurve = Array.isArray(resultData) || (resultData !== null && typeof resultData.toArray === 'function');

          if (!isParameter && !isCurve) {
            throw new Error(`Le résultat n'est pas d'un type mathématique valide (texte ou objet non pris en charge).`);
          }

          if (isParameter) {
            scope[calc.variableName] = resultData;
            successfulResults.push({
              variableName: calc.variableName,
              data: { value: resultData, unit: calc.unit || '' },
              type: 'parameter'
            });
          } else {
            const rawArray = toArr(resultData);
            const resultAsArray = (rawArray || []).map(val => (typeof val === 'number' && Number.isFinite(val)) ? val : null);
            if (maxCurveLength > 0 && resultAsArray.length < maxCurveLength) {
              while (resultAsArray.length < maxCurveLength) {
                resultAsArray.push(null);
              }
            }
            if (resultAsArray.length > maxCurveLength) {
              maxCurveLength = resultAsArray.length;
              for (const existingKey of Object.keys(scope)) {
                const existingVal = scope[existingKey];
                if (Array.isArray(existingVal) && existingVal.length > 0 && existingVal.length < maxCurveLength) {
                  while (existingVal.length < maxCurveLength) {
                    existingVal.push(null);
                  }
                }
              }
            }
            scope[calc.variableName] = resultAsArray;
            successfulResults.push({
              variableName: calc.variableName,
              data: resultAsArray,
              type: 'curve',
              unit: calc.unit || ''
            });
          }
          progressMade = true;
        } catch (error) {
          remainingForNextLoop.push({ ...calc, error: translateMathError(error) });
        }
      }
      pendingCalculations = remainingForNextLoop;
    }

    return {
      results: successfulResults,
      errors: pendingCalculations
    };
  }

  clear() {
    this.mathInstance = this.createConfiguredMathInstance();
  }

  getAvailableFunctions() {
    return [
      ...this.scalarFunctions,
      'sqr', 'atan2',
      'diff', 'integrate', 'smooth',
      'mean', 'median', 'std', 'min', 'max', 'sum'
    ];
  }
}

export { Calculation, stripInlineComment };
