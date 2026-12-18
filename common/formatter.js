/**
 * Convertit un nombre ou une chaîne en exposant Unicode (ex: 3 -> '³', -3 -> '⁻³').
 * @param {number|string} value 
 * @returns {string}
 */
export function toSuperscript(value) {
  if (value === undefined || value === null || value === '') return '';
  const map = {
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹',
    '-': '⁻',
    '+': '⁺'
  };
  return String(value)
    .split('')
    .map(char => map[char] || char)
    .join('');
}

/**
 * Formate une unité pour l'affichage en convertissant :
 * - les exposants écrits avec '^' (ex: "m.s^-1", "m/s^2", "m.s^(-2)") en exposants Unicode ("m.s⁻¹", "m/s²", "m.s⁻²")
 * - les astérisques '*' en point médian '·' (ex: "N*m" -> "N·m", "m*s^-1" -> "m·s⁻¹").
 * @param {string} unit - L'unité brute.
 * @returns {string} L'unité formatée pour l'affichage.
 */
export function formatUnit(unit) {
  if (unit === undefined || unit === null) return '';
  let str = String(unit);
  if (str.includes('^')) {
    str = str.replace(/\^(?:\(([+-]?\d+)\)|([+-]?\d+))/g, (_, parenExp, plainExp) => {
      return toSuperscript(parenExp ?? plainExp);
    });
  }
  if (str.includes('*')) {
    str = str.replace(/\*/g, '·');
  }
  return str;
}

/**
 * Formate un nombre en chaîne de caractères avec un nombre fixe de chiffres significatifs.
 * Utilise la notation scientifique (ex: "1,23·10⁵") pour les grands et petits nombres.
 * @param {*} value La valeur à formater.
 * @param {number} significantDigits Le nombre de chiffres significatifs.
 * @param {object} [options] Options de formatage.
 * @param {boolean} [options.useScientificNotation=true] Indique s'il faut utiliser la notation scientifique.
 * @returns {string} La valeur formatée.
 */
export function formatNumber(value, significantDigits = 4, options = {}) {
  const { useScientificNotation = true, html = false } = options;
  // Pour les cellules vides (null, undefined), retourner une chaîne vide.
  if (value === null || typeof value === 'undefined') {
    return '';
  }
  // Pour les autres non-nombres (chaînes, etc.), les retourner tels quels.
  if (typeof value !== 'number' || isNaN(value)) {
    return String(value);
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? 'Infinity' : '-Infinity';
  }

  // toPrecision() ne supporte pas les valeurs <= 0.
  if (significantDigits <= 0) {
    return value.toString().replace('.', ',');
  }

  const formatScientific = (num) => {
    const exponentialStr = num.toExponential(significantDigits - 1);
    const [mantissa, exponentStr] = exponentialStr.split('e');
    const formattedMantissa = mantissa.replace('.', ',');
    const exponent = parseInt(exponentStr, 10);
    if (html) {
      return `${formattedMantissa}·10<sup>${exponent}</sup>`;
    }
    const superscriptExponent = toSuperscript(exponent);
    return `${formattedMantissa}·10${superscriptExponent}`;
  };

  // Seuils pour décider quand utiliser la notation scientifique.
  const lowerThreshold = 1e-4;
  const upperThreshold = Math.pow(10, significantDigits);

  const absValue = Math.abs(value);

  // Utiliser la notation scientifique pour les nombres très grands ou très petits (sauf zéro).
  if (useScientificNotation && value !== 0 && (absValue < lowerThreshold || absValue >= upperThreshold)) {
    return formatScientific(value);
  }

  // Pour les nombres dans la plage "normale", on utilise la logique pour préserver les zéros de fin.
  let formattedValue = value.toPrecision(significantDigits);

  // Si toPrecision retourne une notation scientifique (ex: arrondi franchissant 10^significantDigits ou petits nombres)
  if (formattedValue.includes('e')) {
    if (useScientificNotation) {
      return formatScientific(value);
    }

    const [mantissa, exponentStr] = formattedValue.split('e');
    const exponent = parseInt(exponentStr, 10);
    const isNegative = mantissa.startsWith('-');
    const absMantissa = isNegative ? mantissa.substring(1) : mantissa;
    const digits = absMantissa.replace('.', '');

    if (exponent < 0) {
      // Déplie les petits nombres pour préserver les zéros (ex: 1.20e-5 -> 0.0000120)
      const zeros = '0'.repeat(Math.abs(exponent) - 1);
      formattedValue = (isNegative ? '-' : '') + '0.' + zeros + digits;
    } else {
      // Déplie les grands nombres lorsque la notation scientifique est désactivée (ex: 1.235e+5 -> 123500)
      const intLen = exponent + 1;
      if (digits.length <= intLen) {
        formattedValue = (isNegative ? '-' : '') + digits.padEnd(intLen, '0');
      } else {
        formattedValue = (isNegative ? '-' : '') + digits.slice(0, intLen) + '.' + digits.slice(intLen);
      }
    }
  }

  // Remplace le point décimal par une virgule pour la localisation française.
  return formattedValue.replace('.', ',');
}