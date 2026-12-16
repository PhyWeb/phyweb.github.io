/**
 * Module partagé d'encodage, décodage et génération de fichiers Regressi (.rw3).
 *
 * Basé sur les spécifications officielles de Regressi Windows (filerw3U.pas / regutil.pas) :
 * - En-tête : "EVARISTE REGRESSI WINDOWS 1.0"
 * - Marqueurs de blocs : '£' (0xA3 en ANSI 1 octet) pour le document, '&' (0x26) pour les sous-blocs/pages
 * - Encodage propriétaire 1 octet (ANSI/Windows-1252 + table RW3versUnicode pour grecs et exposants)
 * - Fins de ligne Windows CRLF (\r\n) à l'écriture binaire
 * - Cellules manquantes représentées par "NaN" dans VALEUR VAR
 */

/**
 * Table officielle Regressi (regutil.pas : RW3versUnicode) mappant les octets 128..187
 * vers les caractères Unicode correspondants (alphabet grec + exposants d'unités).
 */
export const RW3_BYTE_TO_UNICODE = {
  // 0x80..0x9F : alphabet grec & symboles
  0x80: 'α', 0x81: 'β', 0x82: 'χ', 0x83: 'δ', 0x84: 'ε', 0x85: 'φ', 0x86: 'γ', 0x87: 'η',
  0x88: 'λ', 0x89: '‰', 0x8A: 'ν', 0x8B: 'π', 0x8C: 'θ', 0x8D: 'ρ', 0x8E: 'σ', 0x8F: 'τ',
  0x90: 'ω', 0x91: '‘', 0x92: '’', 0x93: 'ξ', 0x94: 'ψ', 0x95: 'ζ', 0x96: 'Δ', 0x97: 'Φ',
  0x98: 'Γ', 0x99: 'Λ', 0x9A: 'Π', 0x9B: 'Θ', 0x9C: 'Σ', 0x9D: 'Ω', 0x9E: 'Ξ', 0x9F: 'Ψ',
  // 0xA0..0xBB : Latin-1 + exposants Regressi
  0xA0: '\u00A0', 0xA1: '¡', 0xA2: '¢', 0xA3: '£', 0xA4: '³', 0xA5: '¥', 0xA6: '¦', 0xA7: '§',
  0xA8: '¨', 0xA9: '⁴', 0xAA: '⁻', 0xAB: '«', 0xAC: '⁶', 0xAD: '⁷', 0xAE: '⁸', 0xAF: '¯',
  0xB0: '°', 0xB1: '±', 0xB2: '²', 0xB3: '³', 0xB4: '´', 0xB5: 'µ', 0xB6: '¶', 0xB7: '·',
  0xB8: '⁺', 0xB9: '¹', 0xBA: '⁰', 0xBB: '»'
};

/**
 * Table inverse Unicode -> octet Regressi (1 octet) pour l'export.
 */
const UNICODE_TO_RW3_BYTE = new Map();

// Priorité aux codes canoniques (0xB3 pour ³ plutôt que 0xA4)
for (let b = 0x80; b <= 0xBB; b++) {
  const ch = RW3_BYTE_TO_UNICODE[b];
  if (ch !== undefined && b !== 0xA4) {
    UNICODE_TO_RW3_BYTE.set(ch, b);
  }
}
// Alias Greek small letter mu (U+03BC) -> 0xB5 (micro sign µ)
UNICODE_TO_RW3_BYTE.set('μ', 0xB5);
// Alias Greek capital letter Omega (U+03A9) & Ohm sign (U+2126) -> 0x9D
UNICODE_TO_RW3_BYTE.set('Ω', 0x9D);
UNICODE_TO_RW3_BYTE.set('\u2126', 0x9D);

// Latin-1 étendu 0xBC..0xFF (accents français é, è, ê, à, ç, ô, ù, etc.)
for (let b = 0xBC; b <= 0xFF; b++) {
  UNICODE_TO_RW3_BYTE.set(String.fromCharCode(b), b);
}

const MULTI_CHAR_FALLBACKS = {
  '⁵': '5',
  '⁹': '9',
  '×': '*',
  '÷': '/',
  '⋅': '.',
  '∙': '.',
  '−': '-',
  '–': '-',
  '—': '-',
  '≤': '<=',
  '≥': '>=',
  '…': '...',
  '“': '"',
  '”': '"',
  '€': 'EUR',
  'œ': 'oe',
  'Œ': 'OE',
  'æ': 'ae',
  'Æ': 'AE',
  '©': '(c)',
  'ª': 'a',
  'º': '°'
};

/**
 * Retire les diacritiques latins (accents) tout en préservant les symboles grecs/unités (µ, °, Ω, θ, σ, ²...).
 * @param {string} str
 * @returns {string}
 */
function stripLatinAccents(str) {
  if (!str) return '';
  return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Décode un tableau d'octets selon la table propriétaire Regressi (RW3versUnicode).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeRW3Bytes(bytes) {
  const len = bytes.length;
  const chunks = [];
  let current = '';

  for (let i = 0; i < len; i++) {
    const b = bytes[i];
    if (b < 0x80) {
      current += String.fromCharCode(b);
    } else if (b <= 0xBB) {
      current += RW3_BYTE_TO_UNICODE[b] ?? String.fromCharCode(b);
    } else {
      current += String.fromCharCode(b);
    }
    if (current.length >= 4096) {
      chunks.push(current);
      current = '';
    }
  }
  if (current) chunks.push(current);
  return chunks.join('');
}

/**
 * Décode un buffer (ArrayBuffer, Uint8Array ou string) d'un fichier .rw3 en chaîne Unicode propre.
 * Gère :
 * - Les vrais fichiers Regressi Windows (encodage 1 octet ANSI + table grecque/exposants RW3versUnicode)
 * - Les fichiers UTF-8 (avec ou sans BOM)
 * - Les fichiers doublement encodés contenant "Â£"
 * @param {ArrayBuffer | Uint8Array | string} input
 * @returns {string}
 */
export function decodeRW3Buffer(input) {
  if (typeof input === 'string') {
    return input.replace(/^\uFEFF/, '').replace(/Â£/g, '£');
  }

  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  // Retrait du BOM UTF-8 éventuel (EF BB BF)
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    bytes = bytes.subarray(3);
  }

  // Test strict UTF-8 : un vrai fichier Regressi Windows contenant 0xA3 (£) suivi d'un chiffre
  // (ex: 0xA3 0x32 pour "£2") ou des octets 0x80..0x9F/0xE9 isolés échoue en UTF-8 strict.
  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Cas d'un fichier UTF-8 doublement encodé (contient littéralement "Â£")
    if (/Â£/.test(utf8Text)) {
      const latinBytes = new Uint8Array(utf8Text.length);
      let allLatin1 = true;
      for (let i = 0; i < utf8Text.length; i++) {
        const code = utf8Text.charCodeAt(i);
        if (code > 0xFF) {
          allLatin1 = false;
          break;
        }
        latinBytes[i] = code;
      }
      if (allLatin1) {
        return decodeRW3Bytes(latinBytes).replace(/Â£/g, '£');
      }
      return utf8Text.replace(/Â£/g, '£');
    }
    return utf8Text;
  } catch {
    // Encodage Regressi natif 1 octet (ANSI + table RW3versUnicode)
    return decodeRW3Bytes(bytes);
  }
}

/**
 * Encode une chaîne de texte RW3 en octets natifs Regressi Windows :
 * - Fins de ligne CRLF (\r\n)
 * - '£' encodé sur l'octet unique 0xA3 (jamais 0xC2 0xA3)
 * - Lettres grecques et exposants encodés selon UnicodeVersRW3
 * - Caractères latins-1 conservés sur 1 octet
 * @param {string} text
 * @returns {Uint8Array}
 */
export function encodeRW3Bytes(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
  const out = [];

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const code = ch.charCodeAt(0);

    if (code < 0x80) {
      out.push(code);
      continue;
    }

    const mapped = UNICODE_TO_RW3_BYTE.get(ch);
    if (mapped !== undefined) {
      out.push(mapped);
      continue;
    }

    const fallback = MULTI_CHAR_FALLBACKS[ch];
    if (fallback !== undefined) {
      for (let k = 0; k < fallback.length; k++) {
        const fbCode = UNICODE_TO_RW3_BYTE.get(fallback[k]) ?? fallback.charCodeAt(k);
        out.push(fbCode < 0x100 ? fbCode : 0x3F);
      }
      continue;
    }

    // Repli : retirer les diacritiques éventuels puis encoder en ASCII
    const stripped = stripLatinAccents(ch);
    if (stripped && stripped !== ch) {
      for (let k = 0; k < stripped.length; k++) {
        const sc = stripped.charCodeAt(k);
        out.push(sc < 0x80 ? sc : 0x3F);
      }
    } else {
      out.push(0x3F); // '?'
    }
  }

  return new Uint8Array(out);
}

/**
 * Nettoie un titre de grandeur pour l'export Regressi :
 * supprime les accents latins et les espaces (qui cassent les expressions/colonnes Regressi).
 * @param {string} title
 * @returns {string}
 */
function cleanExportVarName(title) {
  const stripped = stripLatinAccents(title || '').trim();
  return stripped.replace(/\s+/g, '');
}

/**
 * Formate une cellule numérique pour le bloc VALEUR VAR de Regressi.
 * Utilise la virgule décimale française et "NaN" pour les cellules vides/manquantes
 * (évite le plantage de TStringList.DelimitedText dans Regressi Windows).
 * @param {*} value
 * @returns {{ text: string, isMissing: boolean }}
 */
function formatRW3Cell(value) {
  if (value === undefined || value === null || value === '') {
    return { text: 'NaN', isMissing: true };
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) {
    return { text: 'NaN', isMissing: true };
  }
  return { text: String(num).replace('.', ','), isMissing: false };
}

/**
 * Génère le texte canonique d'un fichier Regressi (.rw3) contenant uniquement
 * les données du tableur (GENRE VAR = 0) et la configuration du graphique affiché.
 *
 * @param {object} options
 * @param {Array<object>} [options.series=[]] - Liste des séries ({ title, unit, type, length, [i] })
 * @param {boolean} [options.rowMustBeComplete=false] - Si true, ignore les lignes incomplètes
 * @param {string} [options.title=''] - Commentaire/titre placé dans MEMO GRANDEURS
 * @param {string|null} [options.graphX=null] - Titre explicite de la grandeur en abscisse X
 * @param {string[]|null} [options.graphY=null] - Titres explicites des grandeurs en ordonnée Y
 * @param {'rad'|'deg'} [options.angleUnit='rad'] - Unité angulaire pour le drapeau TRIGO
 * @param {function(): void} [options.onIncompleteRows=null] - Callback appelé si des cellules manquantes sont exportées
 * @returns {string}
 */
export function buildRW3Text({
  series = [],
  rowMustBeComplete = false,
  title = '',
  graphX = null,
  graphY = null,
  angleUnit = 'rad',
  onIncompleteRows = null
} = {}) {
  const safeSeries = Array.isArray(series) ? series : [];

  const dataRows = [];
  let largestSerieLength = 0;
  let hasIncompleteRows = false;

  for (let i = 0; i < safeSeries.length; i++) {
    if (safeSeries[i] && safeSeries[i].length > largestSerieLength) {
      largestSerieLength = safeSeries[i].length;
    }
  }

  for (let i = 0; i < largestSerieLength; i++) {
    const row = [];
    let rowIsComplete = true;
    for (let j = 0; j < safeSeries.length; j++) {
      const value = safeSeries[j] ? safeSeries[j][i] : undefined;
      const formatted = formatRW3Cell(value);
      if (formatted.isMissing) {
        rowIsComplete = false;
      }
      row.push(formatted.text);
    }

    if (!rowMustBeComplete || rowIsComplete) {
      dataRows.push(row.join('\t'));
    }
    if (!rowIsComplete && !rowMustBeComplete) {
      hasIncompleteRows = true;
    }
  }

  if (hasIncompleteRows && typeof onIncompleteRows === 'function') {
    onIncompleteRows();
  }

  const usedVarNames = new Set();
  const titleToExportName = new Map();
  const varTitles = safeSeries.map((s, idx) => {
    const rawTitle = s?.title || '';
    const base = cleanExportVarName(rawTitle) || `var${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (usedVarNames.has(candidate)) {
      candidate = `${base}${suffix}`;
      suffix++;
    }
    usedVarNames.add(candidate);
    if (rawTitle && !titleToExportName.has(rawTitle)) {
      titleToExportName.set(rawTitle, candidate);
    }
    return candidate;
  });
  const varUnits = safeSeries.map((s) => stripLatinAccents(s?.unit || ''));

  const rw3 = [];
  rw3.push('EVARISTE REGRESSI WINDOWS 1.0');

  // Noms des grandeurs
  rw3.push(`£${safeSeries.length} NOM VAR`);
  for (const name of varTitles) {
    rw3.push(name);
  }

  // Genre : 0 = grandeur expérimentale (données prêtes à l'emploi dans Regressi)
  rw3.push(`£${safeSeries.length} GENRE VAR`);
  for (let i = 0; i < safeSeries.length; i++) {
    rw3.push('0');
  }

  // Unités
  rw3.push(`£${safeSeries.length} UNITE VAR`);
  for (const unit of varUnits) {
    rw3.push(unit);
  }

  // Paramètres généraux
  rw3.push('£1 TRIGO');
  rw3.push(angleUnit === 'deg' ? '1' : '0');
  rw3.push('£1 LOG');
  rw3.push('0');

  // Mémo (commentaire de titre uniquement)
  rw3.push('£1 MEMO GRANDEURS');
  if (title) {
    const cleanTitle = stripLatinAccents(title).replace(/\r?\n/g, ' ').trim();
    rw3.push(cleanTitle ? (cleanTitle.startsWith("'") ? cleanTitle : `'${cleanTitle}`) : '');
  } else {
    rw3.push('');
  }

  // Acquisition
  rw3.push('£2 ACQUISITION');
  rw3.push('CLAVIER');
  rw3.push('');

  // Configuration du graphe affiché (GRAPHE VAR)
  rw3.push('£0 GRAPHE VAR');

  const resolveExportName = (raw) => titleToExportName.get(raw) ?? cleanExportVarName(raw);

  const resolvedX = graphX
    ? resolveExportName(graphX)
    : (() => {
        const xIdx = safeSeries.findIndex((s) => s && s.type === 'x');
        return xIdx !== -1 ? varTitles[xIdx] : (varTitles[0] || '');
      })();

  let resolvedY = [];
  if (Array.isArray(graphY) && graphY.length > 0) {
    resolvedY = graphY.map((t) => resolveExportName(t)).filter(Boolean);
  } else {
    const typedY = [];
    for (let i = 0; i < safeSeries.length; i++) {
      if (safeSeries[i] && safeSeries[i].type === 'y') {
        typedY.push(varTitles[i]);
      }
    }
    if (typedY.length > 0) {
      resolvedY = typedY;
    } else if (safeSeries.length >= 2) {
      const firstNonX = varTitles.find((t) => t !== resolvedX) ?? varTitles[1];
      resolvedY = [firstNonX];
    } else if (safeSeries.length === 1) {
      resolvedY = [varTitles[0]];
    }
  }

  if (safeSeries.length === 0 || resolvedY.length === 0) {
    rw3.push('&0 X');
    rw3.push('&0 Y');
  } else {
    rw3.push(`&${resolvedY.length} X`);
    for (let i = 0; i < resolvedY.length; i++) {
      rw3.push(resolvedX);
    }
    rw3.push(`&${resolvedY.length} Y`);
    for (const yTitle of resolvedY) {
      rw3.push(yTitle);
    }
  }

  rw3.push('&5 MONDE');
  rw3.push('1', '1', '1', '1', '1');
  rw3.push('&3 GRADUATION');
  rw3.push('0', '0', '0');
  rw3.push('&3 ZERO');
  rw3.push('1', '1', '1');
  rw3.push('&7 OPTIONS');
  rw3.push('12', '2', '1', '3', '3', '0', '0');

  // Page de mesures
  rw3.push('£1 PAGE COMMENT');
  rw3.push('');
  rw3.push(`&${dataRows.length} VALEUR VAR`);
  for (const row of dataRows) {
    rw3.push(row);
  }
  rw3.push('&2 OPTIONS');
  rw3.push('1', '1');

  return rw3.join('\n');
}
