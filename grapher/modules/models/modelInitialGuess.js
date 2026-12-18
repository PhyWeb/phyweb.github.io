function fitLinearOLS(data, mapPoint) {
  let sumU = 0, sumV = 0, sumUV = 0, sumUU = 0, count = 0;
  for (let i = 0; i < data.length; i++) {
    const pt = mapPoint(data[i][0], data[i][1]);
    if (!pt) continue;
    const [u, v] = pt;
    sumU += u;
    sumV += v;
    sumUV += u * v;
    sumUU += u * u;
    count++;
  }
  if (count < 2) return null;
  const denom = count * sumUU - sumU * sumU;
  if (!Number.isFinite(denom) || denom <= 0 || denom <= 1e-24 * count * sumUU) return null;
  const slope = (count * sumUV - sumU * sumV) / denom;
  const intercept = (sumV - slope * sumU) / count;
  return { slope, intercept };
}

/**
 * Estime des paramètres initiaux basés sur les données pour aider l'algorithme d'ajustement.
 * @param {string} type - Le type de modèle (ex: 'linear', 'affine', 'sin', ...).
 * @param {Array<Array<number>>} data - Les données [x, y].
 * @returns {Array<number>|null} Les paramètres estimés ou null.
 */
export function estimateInitialGuess(type, data) {
  const n = data.length;
  if (n < 2) return null;

  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  let minX = data[0][0], maxX = data[0][0];
  let minY = data[0][1], maxY = data[0][1];

  for (let i = 0; i < n; i++) {
    const x = data[i][0];
    const y = data[i][1];
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  // Régression linéaire (y = mx + p)
  const denominator = (n * sumXX - sumX * sumX);
  let slope = 1, intercept = 0;
  if (Number.isFinite(denominator) && denominator > 0 && denominator > 1e-24 * n * sumXX) {
    slope = (n * sumXY - sumX * sumY) / denominator;
    intercept = (sumY - slope * sumX) / n;
  }

  switch (type) {
    case 'linear': // y = ax
      return [sumXX !== 0 ? sumXY / sumXX : 1];

    case 'affine': // y = ax + b
      return [slope, intercept];

    case 'quadratic': // y = ax^2 + bx + c
      {
        const x1 = data[0][0], y1 = data[0][1];
        const x3 = data[n - 1][0], y3 = data[n - 1][1];
        const mid = Math.floor(n / 2);
        const x2 = data[mid][0], y2 = data[mid][1];

        const denom = (x1 - x2) * (x1 - x3) * (x2 - x3);
        const spanX = maxX - minX;
        const minDenom = spanX > 0 ? 1e-18 * spanX * spanX * spanX : 0;
        if (!Number.isFinite(denom) || Math.abs(denom) <= minDenom) return [0, slope, intercept];

        const a = (x3 * (y2 - y1) + x2 * (y1 - y3) + x1 * (y3 - y2)) / denom;
        const b = (x3 * x3 * (y1 - y2) + x2 * x2 * (y3 - y1) + x1 * x1 * (y2 - y3)) / denom;
        const c = (x2 * x3 * (x2 - x3) * y1 + x3 * x1 * (x3 - x1) * y2 + x1 * x2 * (x1 - x2) * y3) / denom;
        return [a, b, c];
      }

    case 'power': // y = a*x^b
      {
        const fit = fitLinearOLS(data, (x, y) => (x > 0 && y > 0 ? [Math.log(x), Math.log(y)] : null));
        return fit ? [Math.exp(fit.intercept), fit.slope] : [1, 1];
      }

    case 'exp1': // y = a*e^(-x/b)
      {
        const defaultTau = (maxX > minX) ? (maxX - minX) / 3 : 1;
        const isNegative = (minY < 0 && Math.abs(minY) > Math.abs(maxY));
        const sign = isNegative ? -1 : 1;
        const defaultA = isNegative ? (minY !== 0 ? minY : -1) : (maxY !== 0 ? maxY : 1);

        const fit = fitLinearOLS(data, (x, y) => {
          const val = sign * y;
          return val > 0 ? [x, Math.log(val)] : null;
        });
        if (!fit) return [defaultA, defaultTau];

        let b = Math.abs(fit.slope) > 1e-9 ? -1.0 / fit.slope : defaultTau;
        // Évite un dépassement exponentiel si x0 >> tau
        let a;
        if (fit.intercept > 700) {
          a = defaultA;
        } else if (fit.intercept < -700) {
          a = 0;
        } else {
          a = sign * Math.exp(fit.intercept);
        }

        if (!Number.isFinite(a)) a = defaultA;
        if (!Number.isFinite(b) || b === 0) b = defaultTau;
        return [a, b];
      }

    case 'exp2': // y = a*(1 - e^(-x/b))
      {
        const defaultTau = (maxX > minX) ? (maxX - minX) / 3 : 1;
        const isNegative = (minY < 0 && Math.abs(minY) > Math.abs(maxY));
        const a = isNegative
          ? (minY !== 0 ? minY * 1.05 : -1)
          : (maxY > 0 ? maxY * 1.05 : 1);

        const fit = fitLinearOLS(data, (x, y) => {
          const diff = isNegative ? (y - a) : (a - y);
          return diff > 0 ? [x, Math.log(diff)] : null;
        });
        if (!fit) return [a, defaultTau];
        // Pour une relaxation physique, ln(diff) décroît avec x => m < 0 et b = -1/m > 0
        const b = (fit.slope < -1e-9) ? -1.0 / fit.slope : defaultTau;
        return [a, b];
      }

    case 'ln': // y = a*ln(x) + b
      {
        const fit = fitLinearOLS(data, (x, y) => (x > 0 ? [Math.log(x), y] : null));
        return fit ? [fit.slope, fit.intercept] : [1, 1];
      }

    case 'log': // y = a*log10(x) + b
      {
        const fit = fitLinearOLS(data, (x, y) => (x > 0 ? [Math.log10(x), y] : null));
        return fit ? [fit.slope, fit.intercept] : [1, 1];
      }

    case 'sin': // y = a*sin(bx+c) + d
    case 'cos': // y = a*cos(bx+c) + d
    case 'dampedsin': // y = a*sin(bx+c)*exp(-x/d) + e
    case 'dampedcos': // y = a*cos(bx+c)*exp(-x/d) + e
      {
        const a = (maxY - minY) / 2 || 1;
        const d = (maxY + minY) / 2;

        // On s'assure que les points sont ordonnés selon x pour analyser la séquence temporelle
        const pts = [...data].sort((p1, p2) => p1[0] - p2[0]);

        let crossings = 0;
        for (let i = 1; i < n; i++) {
          if ((pts[i][1] - d) * (pts[i - 1][1] - d) < 0) {
            crossings++;
          }
        }

        let b = 1;
        if (crossings > 0 && maxX !== minX) {
          b = Math.PI * crossings / (maxX - minX);
        } else if (maxX !== minX) {
          b = Math.PI / (maxX - minX);
        }

        // Estimation robuste de la phase initiale au premier point x0
        const x0 = pts[0][0];
        const y0 = pts[0][1];
        const normalizedY0 = Math.max(-1, Math.min(1, (y0 - d) / a));

        // Détection de la tendance (croissante ou décroissante) sur les premiers points
        const sampleCount = Math.min(n - 1, 3);
        let slopeSum = 0;
        for (let j = 1; j <= sampleCount; j++) {
          const dx = pts[j][0] - x0;
          if (dx > 0) {
            slopeSum += (pts[j][1] - y0) / dx;
          }
        }
        const isIncreasing = slopeSum >= 0;

        let phi0 = 0;
        if (type === 'cos' || type === 'dampedcos') {
          const theta = Math.acos(normalizedY0);
          phi0 = isIncreasing ? -theta : theta;
        } else {
          const theta = Math.asin(normalizedY0);
          phi0 = isIncreasing ? theta : (Math.PI - theta);
        }

        let c = phi0 - b * x0;
        // Normalisation de la phase dans l'intervalle [-PI, PI]
        c = ((c + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;

        if (type.includes('damped')) {
          const decay = (maxX - minX) || 1;
          return [a, b, c, decay, d];
        } else {
          return [a, b, c, d];
        }
      }

    default:
      return null;
  }
}
