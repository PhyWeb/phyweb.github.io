import SymbolValidator from '../symbolValidator.js';

const GREEK_TRANSLITERATION = {
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon',
  'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ι': 'iota', 'κ': 'kappa',
  'λ': 'lambda', 'μ': 'mu', 'µ': 'mu', 'ν': 'nu', 'ξ': 'xi',
  'ο': 'omicron', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau',
  'υ': 'upsilon', 'φ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega',
  'Α': 'Alpha', 'Β': 'Beta', 'Γ': 'Gamma', 'Δ': 'Delta', 'Ε': 'Epsilon',
  'Ζ': 'Zeta', 'Η': 'Eta', 'Θ': 'Theta', 'Ι': 'Iota', 'Κ': 'Kappa',
  'Λ': 'Lambda', 'Μ': 'Mu', 'Ν': 'Nu', 'Ξ': 'Xi', 'Ο': 'Omicron',
  'Π': 'Pi', 'Ρ': 'Rho', 'Σ': 'Sigma', 'Τ': 'Tau', 'Υ': 'Upsilon',
  'Φ': 'Phi', 'Χ': 'Chi', 'Ψ': 'Psi', 'Ω': 'Omega', '\u2126': 'Omega'
};

/**
 * Translittère les lettres grecques en noms latins lisibles (ex: θ -> theta, σ -> sigma, Δt -> Deltat).
 * @param {string} str
 * @returns {string}
 */
export function transliterateGreek(str) {
  if (!str) return '';
  return String(str).replace(/[α-ωΑ-Ωµ\u2126]/g, ch => GREEK_TRANSLITERATION[ch] || ch);
}

/**
 * Nettoie un symbole pour respecter : /^[a-zA-ZÀ-ÖØ-öø-ÿ][a-zA-Z0-9À-ÖØ-öø-ÿ]*$/
 * en translittérant les lettres grecques et en passant en CamelCase si besoin.
 */
export function sanitizeSymbol(str, existingSymbols) {
  if (!str) return "var";

  // 0. Translittère les lettres grecques (θ -> theta, σ -> sigma, Δ -> Delta...)
  let s = transliterateGreek(str.trim());

  // 1. Transforme les espaces, tirets et underscores en CamelCase
  s = s.replace(/[-_\s]+(.)?/g, (match, c) => c ? c.toUpperCase() : '');

  // 2. Ne garde que les lettres (avec accents, hors × et ÷) et les chiffres
  s = s.replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ0-9]/g, '');

  // 3. S'assure que ça commence par une lettre
  if (/^[0-9]/.test(s) || s === "") {
    s = "v" + (s === "" ? "ar" : s);
  }

  // 4. Garantit l'absence de mot réservé et l'unicité
  let finalSymbol = s;
  let counter = SymbolValidator.isReserved(finalSymbol) ? 1 : 2;
  while (
    SymbolValidator.isReserved(finalSymbol) ||
    (existingSymbols && existingSymbols.has(finalSymbol))
  ) {
    finalSymbol = `${s}${counter}`;
    counter++;
  }

  if (existingSymbols) existingSymbols.add(finalSymbol);
  return finalSymbol;
}

/**
 * Nettoie une unité : remplace les underscores par des tirets
 * pour ne pas casser la séparation variable_unité.
 */
export function sanitizeUnit(str) {
  if (!str) return "";
  return String(str).replace(/_/g, '-').trim();
}

/**
 * Isole la partie code et la partie commentaire d'une ligne.
 * Gère les commentaires pleins ou en fin de ligne (#, // et ' de Regressi),
 * tout en préservant le contenu à l'intérieur des chaînes de caractères ("...").
 * @param {string} line
 * @returns {{ code: string, comment: string }}
 */
export function splitCodeAndComment(line) {
  if (!line || typeof line !== 'string') {
    return { code: '', comment: '' };
  }

  const trimmed = line.trimStart();
  if (trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.startsWith("'")) {
    return { code: '', comment: line };
  }

  let inString = false;
  let stringChar = '';

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inString) {
      if (ch === stringChar && line[i - 1] !== '\\') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      stringChar = ch;
      continue;
    }

    if (ch === '#') {
      return { code: line.slice(0, i), comment: line.slice(i) };
    }

    if (ch === '/' && i + 1 < line.length && line[i + 1] === '/') {
      return { code: line.slice(0, i), comment: line.slice(i) };
    }

    if (ch === "'" && (i === 0 || /\s/.test(line[i - 1]))) {
      return { code: line.slice(0, i), comment: line.slice(i) };
    }
  }

  return { code: line, comment: '' };
}

/**
 * Retire les commentaires inline (#, // et ' précédé d'un espace) d'une expression.
 * Préserve le contenu à l'intérieur des chaînes de caractères ("...").
 * @param {string} str - L'expression à nettoyer.
 * @returns {string} - L'expression sans commentaire.
 */
export function stripInlineComment(str) {
  if (!str || typeof str !== 'string') return '';
  return splitCodeAndComment(str).code.trim();
}

/**
 * Remplace les identifiants de variables dans une expression mathématique.
 */
export function replaceVariablesInExpression(expr, nameMap) {
  if (!expr || !nameMap) return expr;
  const keys = Object.keys(nameMap).filter(k => k && k.length > 0).sort((a, b) => b.length - a.length);
  if (keys.length === 0) return expr;

  const escapedAlternation = keys
    .map(k => k.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'))
    .join('|');
  const regex = new RegExp(
    `(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])(?:${escapedAlternation})(?![a-zA-Z0-9À-ÖØ-öø-ÿ_])`,
    'g'
  );
  return expr.replace(regex, (match) => (
    Object.prototype.hasOwnProperty.call(nameMap, match) ? nameMap[match] : match
  ));
}

/**
 * Met à jour un texte de formules en remplaçant les anciens noms par les nouveaux
 * tout en préservant les unités du membre de gauche et les commentaires.
 */
export function updateFormulasReferences(text, nameMap) {
  if (!text || typeof text !== 'string') return text;
  if (!nameMap || Object.keys(nameMap).length === 0) return text;

  const lines = text.split('\n');
  const processedLines = lines.map(rawLine => {
    let line = rawLine;
    let lineEnding = '';
    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
      lineEnding = '\r';
    }

    const { code, comment } = splitCodeAndComment(line);
    if (!code) {
      return line + lineEnding;
    }

    const eqIndex = code.indexOf('=');
    if (eqIndex === -1) {
      const updatedCode = replaceVariablesInExpression(code, nameMap);
      return updatedCode + comment + lineEnding;
    }

    const rawLhs = code.slice(0, eqIndex);
    const rawRhs = code.slice(eqIndex + 1);

    // Membre de gauche (LHS) : variable[_unité]
    // Vérifie d'abord si le nom complet (ex: v_x) ou un préfixe exact avant '_' (ex: v_x_m/s)
    // correspond à une clé renommée dans nameMap, afin de ne pas casser les variables indicées.
    const lhsMatch = rawLhs.match(/^(\s*)(.*?)(\s*)$/);
    const leading = lhsMatch ? lhsMatch[1] : '';
    const trimmedLhs = lhsMatch ? lhsMatch[2] : rawLhs;
    const trailing = lhsMatch ? lhsMatch[3] : '';

    let updatedLhs = null;
    if (Object.prototype.hasOwnProperty.call(nameMap, trimmedLhs)) {
      updatedLhs = leading + nameMap[trimmedLhs] + trailing;
    } else {
      const sortedKeys = Object.keys(nameMap)
        .filter(k => k && k.includes('_'))
        .sort((a, b) => b.length - a.length);
      for (const oldKey of sortedKeys) {
        if (trimmedLhs.startsWith(`${oldKey}_`)) {
          const unitSuffix = trimmedLhs.slice(oldKey.length);
          updatedLhs = leading + nameMap[oldKey] + unitSuffix + trailing;
          break;
        }
      }
    }

    if (updatedLhs === null) {
      const underscoreIndex = rawLhs.indexOf('_');
      if (underscoreIndex !== -1) {
        const varPart = rawLhs.slice(0, underscoreIndex);
        const unitPart = rawLhs.slice(underscoreIndex);
        const match = varPart.match(/^(\s*)(.*?)(\s*)$/);
        const varLeading = match ? match[1] : '';
        const varName = match ? match[2] : varPart;
        const varTrailing = match ? match[3] : '';
        const newVarName = Object.prototype.hasOwnProperty.call(nameMap, varName)
          ? nameMap[varName]
          : replaceVariablesInExpression(varName, nameMap);
        updatedLhs = varLeading + newVarName + varTrailing + unitPart;
      } else {
        const newVarName = replaceVariablesInExpression(trimmedLhs, nameMap);
        updatedLhs = leading + newVarName + trailing;
      }
    }

    // Membre de droite (RHS) : expression mathématique
    const updatedRhs = replaceVariablesInExpression(rawRhs, nameMap);

    return updatedLhs + '=' + updatedRhs + comment + lineEnding;
  });

  return processedLines.join('\n');
}

/**
 * Met à jour l'unité d'une variable définie dans un bloc de formules (membre de gauche variable[_unité] = ...),
 * tout en préservant l'espacement, le membre de droite et les commentaires.
 * @param {string} text
 * @param {string} variableName
 * @param {string} newUnit
 * @returns {string}
 */
export function updateFormulaUnit(text, variableName, newUnit) {
  if (!text || typeof text !== 'string' || !variableName) return text;

  const cleanUnit = String(newUnit ?? '').trim().replace(/\s+/g, '');
  const lines = text.split('\n');

  const processedLines = lines.map(rawLine => {
    let line = rawLine;
    let lineEnding = '';
    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
      lineEnding = '\r';
    }

    const { code, comment } = splitCodeAndComment(line);
    if (!code) {
      return line + lineEnding;
    }

    const eqIndex = code.indexOf('=');
    if (eqIndex === -1) {
      return line + lineEnding;
    }

    const rawLhs = code.slice(0, eqIndex);
    const rawRhs = code.slice(eqIndex + 1);

    const underscoreIndex = rawLhs.indexOf('_');
    const rawVarPart = underscoreIndex !== -1 ? rawLhs.slice(0, underscoreIndex) : rawLhs;
    const normalizedVar = rawVarPart.trim().replace(/\s+/g, '');

    if (normalizedVar !== variableName) {
      return line + lineEnding;
    }

    const leadingMatch = rawLhs.match(/^(\s*)/);
    const trailingMatch = rawLhs.match(/(\s*)$/);
    const leading = leadingMatch ? leadingMatch[1] : '';
    const trailing = trailingMatch ? trailingMatch[1] : '';
    const newLhsCore = cleanUnit ? `${variableName}_${cleanUnit}` : variableName;

    return leading + newLhsCore + trailing + '=' + rawRhs + comment + lineEnding;
  });

  return processedLines.join('\n');
}
