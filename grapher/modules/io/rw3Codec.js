import { buildRW3Text, decodeRW3Buffer } from '../../../common/modules/rw3.js';
import {
  sanitizeSymbol,
  sanitizeUnit,
  splitCodeAndComment,
  updateFormulasReferences
} from './formulaUtils.js';

const FORMULA_UNIT_CHARS = "a-zA-ZÀ-ÖØ-öø-ÿ0-9µμ°Ω%\\/\\-\\.·\\^⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻";

/**
 * Formate une unité pour le membre de gauche d'une formule PhyWeb (variable_unité = ...).
 * Remplace les underscores par '-' et les espaces internes par '.' afin d'éviter
 * qu'ils ne soient collés par le parseur de formules (ex: "mol L⁻¹" -> "mol.L⁻¹").
 * @param {string} unit
 * @returns {string}
 */
function formatFormulaUnit(unit) {
  const cleaned = sanitizeUnit(unit);
  if (!cleaned) return '';
  return cleaned.replace(/\s+/g, '.');
}

/**
 * Déplace un suffixe d'unité Regressi (ex: "_m/s" en fin d'expression ou "_J" commun aux termes)
 * du membre de droite vers la gauche.
 * Préserve les variables indicées connues (ex: v_x, E_c, U_R) pour éviter toute mutation erronée.
 * @param {string} line
 * @param {Set<string>} [knownSymbols] - Ensemble optionnel de noms bruts de variables/constantes du fichier.
 * @returns {string}
 */
export function moveUnitSuffixToLHS(line, knownSymbols = null) {
  const t = String(line);
  const s = t.trim();
  if (!s || s.startsWith('#') || s.startsWith('//') || s.startsWith("'") || s.startsWith(';')) return t;

  const eq = s.indexOf('=');
  if (eq === -1) return t;

  const lhs = s.slice(0, eq).trim();
  const rhs = s.slice(eq + 1).trim();
  if (!lhs || !rhs) return t;

  const unitRegexStr = `[${FORMULA_UNIT_CHARS}]+`;
  const varRegexStr = "[a-zA-ZÀ-ÖØ-öø-ÿα-ωΑ-Ω][a-zA-Z0-9À-ÖØ-öø-ÿα-ωΑ-Ω]*";
  const boundLeft = "(?<![a-zA-Z0-9À-ÖØ-öø-ÿα-ωΑ-Ω_])";
  const boundRight = `(?![${FORMULA_UNIT_CHARS}_])`;

  // Si le membre de gauche porte déjà une unité explicite (et n'est pas juste une variable indicée connue comme v_x)
  const lhsIsKnownSymbol = Boolean(knownSymbols && knownSymbols.has(lhs));
  if (!lhsIsKnownSymbol && new RegExp(`_(${unitRegexStr})$`).test(lhs)) {
    return t;
  }

  // 1. Cas multi-termes avec suffixe d'unité commun (ex: "Em = Ec_J + Ep_J")
  const extractRegex = new RegExp(`${boundLeft}(${varRegexStr})_(${unitRegexStr})${boundRight}`, 'g');
  const allMatches = [...rhs.matchAll(extractRegex)];
  const nonKnownMatches = knownSymbols && knownSymbols.size > 0
    ? allMatches.filter(m => {
        const fullToken = m[0];
        const baseToken = fullToken.split(/[\^\/]/)[0];
        return !knownSymbols.has(fullToken) && !knownSymbols.has(baseToken);
      })
    : allMatches;

  if (nonKnownMatches.length >= 2) {
    const suffixes = new Set(nonKnownMatches.map(m => m[2]));
    if (suffixes.size !== 1) return t;
    const unit = formatFormulaUnit([...suffixes][0]);
    const escapedUnit = [...suffixes][0].replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const replaceRegex = new RegExp(`${boundLeft}(${varRegexStr})_${escapedUnit}${boundRight}`, 'g');
    const rhsNew = rhs.replace(replaceRegex, '$1');
    return `${lhs}_${unit} = ${rhsNew}`;
  }

  // 2. Syntaxe officielle Regressi (compile.pas:3159) : suffixe "_unité" en fin de membre de droite
  //    Ex: "v = diff(x, t)_m/s", "Ec = 0.5*m*v^2_J", "g = 9.81_m.s⁻²", "T = t/Nbo_s"
  const trailingMatch = rhs.match(new RegExp(`^(.+?)_(${unitRegexStr})\\s*$`));
  if (trailingMatch) {
    const exprBefore = trailingMatch[1];
    const rawUnit = trailingMatch[2];

    // Vérifier que le token final avant la fin de ligne n'est pas une variable indicée connue (ex: "... * v_x")
    const trailingIdentMatch = rhs.match(new RegExp(`(${varRegexStr}_${unitRegexStr})\\s*$`));
    if (trailingIdentMatch && knownSymbols && knownSymbols.size > 0) {
      const fullToken = trailingIdentMatch[1];
      const baseToken = fullToken.split(/[\^\/]/)[0];
      if (knownSymbols.has(fullToken) || knownSymbols.has(baseToken)) {
        return t;
      }
    }

    // Ne pas déplacer si le '_' est collé à un autre '_' ou en tout début d'expression
    if (exprBefore.trim().length > 0 && !exprBefore.endsWith('_')) {
      const unit = formatFormulaUnit(rawUnit);
      return `${lhs}_${unit} = ${exprBefore.trimEnd()}`;
    }
  }

  // 3. Cas d'une seule occurrence var_unit au milieu de l'expression (hors variables connues)
  if (nonKnownMatches.length === 1) {
    const rawUnit = nonKnownMatches[0][2];
    const unit = formatFormulaUnit(rawUnit);
    const escapedUnit = rawUnit.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const replaceRegex = new RegExp(`${boundLeft}(${varRegexStr})_${escapedUnit}${boundRight}`, 'g');
    const rhsNew = rhs.replace(replaceRegex, '$1');
    return `${lhs}_${unit} = ${rhsNew}`;
  }

  return t;
}

/**
 * Génère le contenu pour un fichier au format Regressi (.rw3) à partir de l'état de Grapher.
 * Exporte toutes les données numériques du tableur (GENRE VAR = 0) et le graphique affiché.
 * @param {object} app
 * @returns {string}
 */
export function generateRW3(app) {
  const curves = Array.isArray(app?.data?.curves) ? app.data.curves : [];
  const graphX = app?.grapher?.currentXCurve || null;

  let graphY = null;
  const chartSeries = app?.grapher?.chart?.series;
  if (Array.isArray(chartSeries) && chartSeries.length > 0) {
    const visible = chartSeries
      .filter(s => s && s.visible !== false && !s.options?.id?.startsWith('model-') && s.name !== graphX)
      .map(s => s.name);
    if (visible.length > 0) {
      graphY = visible;
    }
  }

  const angleUnit = app?.calculation?.angleUnit === 'deg' ? 'deg' : 'rad';

  return buildRW3Text({
    series: curves,
    rowMustBeComplete: false,
    title: 'Export PhyWeb Grapher',
    graphX,
    graphY,
    angleUnit
  });
}

/**
 * Parse une valeur numérique issue d'un bloc VALEUR VAR ou VALEUR CONST de Regressi.
 * Gère les virgules françaises, notations scientifiques, cellules vides, "NaN" et
 * la sentinelle historique 1e-26 utilisée par d'anciennes versions de Regressi.
 * @param {string} raw
 * @returns {number|null}
 */
function parseRW3Number(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || /^(nan|inf|-inf|\+inf|\?|-+|--+)$/i.test(s)) return null;
  const normalized = s.replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  // Sentinelle historique de Regressi pour NaN (regutil.pas : readLnNombreWin)
  if (num === 1e-26) return null;
  return num;
}

/**
 * Découpe une ligne du bloc VALEUR VAR sans décaler les colonnes en présence de cellules vides.
 * @param {string} rawLine
 * @returns {(number|null)[]}
 */
function parseRW3DataRow(rawLine) {
  const line = String(rawLine ?? '').replace(/\r$/, '');
  if (line.includes('\t')) {
    // Séparateur tabulation : préserve les cellules vides en début, milieu et fin de ligne
    const parts = line.split('\t');
    // Retire un éventuel champ vide final causé par une tabulation de fin de ligne uniquement si vide
    return parts.map(parseRW3Number);
  }
  const trimmed = line.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/).map(parseRW3Number);
}

/**
 * Normalise une ligne du bloc MEMO GRANDEURS de Regressi vers la syntaxe PhyWeb.
 * @param {string} rawLine
 * @param {Set<string>} knownOrigSymbols
 * @returns {string}
 */
function normalizeRW3MemoLine(rawLine, knownOrigSymbols) {
  const line = String(rawLine ?? '').replace(/\r$/, '');
  const trimmed = line.trim();
  if (!trimmed) return '';

  // Commentaire plein (Regressi accepte ' et ; en début de ligne)
  if (trimmed.startsWith("'") || trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return line;
  }
  if (trimmed.startsWith(';')) {
    return "'" + trimmed.slice(1);
  }

  // Isoler commentaire inline : gère aussi ' collé sans espace dans Regressi (hors chaînes "...")
  let codePart = line;
  let commentPart = '';
  let inQuotes = false;
  for (let idx = 0; idx < line.length; idx++) {
    const ch = line[idx];
    if (inQuotes) {
      if (ch === '"' && line[idx - 1] !== '\\') inQuotes = false;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === '#' || (ch === '/' && line[idx + 1] === '/') || ch === "'") {
      codePart = line.slice(0, idx);
      commentPart = line.slice(idx);
      break;
    }
  }

  // Normalisation de l'affectation Pascal ':=' -> '='
  let normalizedCode = codePart.replace(/:=/g, '=');

  // Normalisation des opérateurs et dérivées Regressi dans le membre de droite
  const eqIdx = normalizedCode.indexOf('=');
  if (eqIdx !== -1) {
    const lhs = normalizedCode.slice(0, eqIdx);
    let rhs = normalizedCode.slice(eqIdx + 1);

    // Puissance ** -> ^
    rhs = rhs.replace(/\*\*/g, '^');

    // Notation différentielle d(y)/d(x) -> diff(y, x) et d²(y)/d(x)² / d2(y)/d(x)2 -> diff(diff(y, x), x)
    rhs = rhs.replace(
      /(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])d(?:2|²)\s*\(\s*([^()]+?)\s*\)\s*\/\s*d\s*\(\s*([^()]+?)\s*\)\s*(?:2|²)/g,
      'diff(diff($1, $2), $2)'
    );
    rhs = rhs.replace(
      /(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])d\s*\(\s*([^()]+?)\s*\)\s*\/\s*d\s*\(\s*([^()]+?)\s*\)/g,
      'diff($1, $2)'
    );

    // Dérivée seconde diff(y, x, 2) / deriv(y, x, 2) / deriv2(y, x) -> diff(diff(y, x), x)
    rhs = rhs.replace(
      /(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])(?:diff|deriv|derivee|dérivée)\s*\(\s*([^(),;]+?)\s*[,;]\s*([^(),;]+?)\s*[,;]\s*2\s*\)/gi,
      'diff(diff($1, $2), $2)'
    );
    rhs = rhs.replace(
      /(?<![a-zA-Z0-9À-ÖØ-öø-ÿ_])deriv2\s*\(\s*([^(),;]+?)\s*[,;]\s*([^(),;]+?)\s*\)/gi,
      'diff(diff($1, $2), $2)'
    );

    normalizedCode = `${lhs}=${rhs}`;
    normalizedCode = moveUnitSuffixToLHS(normalizedCode, knownOrigSymbols);
  }

  const trimmedCode = normalizedCode.trimEnd();
  if (trimmedCode && commentPart && commentPart.startsWith("'")) {
    return `${trimmedCode} ${commentPart}`;
  }
  return `${trimmedCode}${commentPart}`;
}

/**
 * Réinjecte l'unité issue de UNITE VAR / UNITE CONST sur une ligne de formule "var = expr"
 * si aucune unité explicite (_unité) n'est présente sur le membre de gauche.
 * @param {string} line
 * @param {Map<string, string>} unitByCleanName
 * @returns {{ line: string, definedVar: string|null }}
 */
function injectMissingUnitAndExtractLHS(line, unitByCleanName) {
  const { code, comment } = splitCodeAndComment(line);
  if (!code || !code.trim()) {
    return { line, definedVar: null };
  }

  const eqIdx = code.indexOf('=');
  if (eqIdx === -1) {
    return { line, definedVar: null };
  }

  const rawLhs = code.slice(0, eqIdx);
  const rawRhs = code.slice(eqIdx + 1);
  const trimmedLhs = rawLhs.trim();
  const underscoreIdx = trimmedLhs.indexOf('_');

  if (underscoreIdx !== -1) {
    const varName = trimmedLhs.slice(0, underscoreIdx).trim();
    return { line, definedVar: varName || null };
  }

  const varName = trimmedLhs;
  const knownUnit = unitByCleanName.get(varName);
  if (knownUnit) {
    const formulaUnit = formatFormulaUnit(knownUnit);
    const leadingMatch = rawLhs.match(/^(\s*)/);
    const trailingMatch = rawLhs.match(/(\s*)$/);
    const leading = leadingMatch ? leadingMatch[1] : '';
    const trailing = trailingMatch ? trailingMatch[1] : '';
    const updated = `${leading}${varName}_${formulaUnit}${trailing}=${rawRhs}${comment}`;
    return { line: updated, definedVar: varName };
  }

  return { line, definedVar: varName || null };
}

/**
 * Décode et analyse le contenu binaire d'un fichier .rw3 avec une machine à états
 * garantissant l'absence de boucle infinie, la gestion multi-pages, l'isolation de GRAPHE VAR,
 * la table de caractères propriétaire Regressi et la conservation des unités.
 *
 * @param {ArrayBuffer | Uint8Array | string} buf
 * @returns {{
 *   columns: Array<{ title: string, unit: string, values: (number|null)[] }>,
 *   finalText: string,
 *   graphX: string[],
 *   graphY: string[],
 *   rawGraphX: string[],
 *   rawGraphY: string[],
 *   nameMap: Record<string, string>,
 *   angleUnit: 'rad' | 'deg',
 *   pages: Array<{
 *     index: number,
 *     comment: string,
 *     rowCount: number,
 *     constSummary: string[],
 *     columns: Array<{ title: string, unit: string, values: (number|null)[] }>,
 *     finalText: string
 *   }>,
 *   warnings: {
 *     hasModels: boolean,
 *     hasPython: boolean,
 *     hasUncertainties: boolean,
 *     truncatedColumns: boolean,
 *     pageCount: number
 *   },
 *   tsvOutput: string
 * }}
 */
export function parseRW3Buffer(buf) {
  const data = decodeRW3Buffer(buf);
  const lines = data.split(/\r?\n/);

  const names = [];
  const units = [];
  const genres = []; // TgenreCalcul : 0 = expérimentale, 1 = fonction, 2 = dérivée, etc.

  const constNames = [];
  const constUnits = [];
  const constGenres = [];

  const memoLines = [];

  const rawGraphX = [];
  const rawGraphY = [];
  let capturedGraphX = false;
  let capturedGraphY = false;

  let angleUnit = 'rad';
  let uniteSI = false;
  const warnings = {
    hasModels: false,
    hasPython: false,
    hasUncertainties: false,
    hasUnitSIConversion: false,
    truncatedColumns: false,
    pageCount: 0
  };

  /** @type {Array<{ comment: string, rawRows: (number|null)[][], constRawValues: string[] }>} */
  const rawPages = [];
  let currentPage = null;

  const ensureCurrentPage = () => {
    if (!currentPage) {
      currentPage = { comment: '', rawRows: [], constRawValues: [] };
      rawPages.push(currentPage);
    }
    return currentPage;
  };

  // Machine à états de section pour éviter que GRAPHE CONST / STATISTIQUE / FOURIER ne polluent GRAPHE VAR
  let section = 'HEADER'; // 'HEADER' | 'GRAPHE_VAR' | 'GRAPHE_OTHER' | 'PAGE'
  let seenGrapheVar = false;

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    // 1. Bloc document de niveau '£' : £<count> <KEYWORD>
    const docMatch = line.match(/^£\s*(\d+)\s+(.+)$/);
    if (docMatch) {
      const count = parseInt(docMatch[1], 10) || 0;
      const key = docMatch[2].trim().toUpperCase();
      const bodyStart = i + 1;
      const bodyEnd = Math.min(bodyStart + count, lines.length);
      const blockLines = lines.slice(bodyStart, bodyEnd);
      i = bodyEnd; // Progression garantie

      if (/^NOM\s+VAR\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) names.push(l.trim());
      } else if (/^GENRE\s+VAR\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) genres.push(parseInt(l.trim(), 10) || 0);
      } else if (/^UNITE\s+VAR\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) units.push(l.trim());
      } else if (/^NOM\s+CONST\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) constNames.push(l.trim());
      } else if (/^GENRE\s+CONST\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) constGenres.push(parseInt(l.trim(), 10) || 0);
      } else if (/^UNITE\s+CONST\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) constUnits.push(l.trim());
      } else if (/^MEMO\s+GRANDEURS\b/.test(key)) {
        section = 'HEADER';
        for (const l of blockLines) memoLines.push(l.replace(/\r$/, ''));
      } else if (/^MEMO\s+PYTHON\b/.test(key)) {
        section = 'HEADER';
        if (blockLines.some(l => l.trim().length > 0)) warnings.hasPython = true;
      } else if (/^(?:MODELISATION|MODELEGLB)\b/.test(key)) {
        section = 'HEADER';
        if (blockLines.some(l => l.trim().length > 0)) warnings.hasModels = true;
      } else if (/^INCERTITUDE\b/.test(key)) {
        section = 'HEADER';
        if (blockLines.some(l => l.trim().length > 0)) warnings.hasUncertainties = true;
      } else if (/^TRIGO\b/.test(key)) {
        section = 'HEADER';
        const val = (blockLines[0] ?? '').trim();
        angleUnit = val && val !== '0' ? 'deg' : 'rad';
      } else if (/^UNITESI\b/.test(key)) {
        section = 'HEADER';
        const val = (blockLines[0] ?? '').trim();
        uniteSI = Boolean(val && val !== '0');
      } else if (/^GRAPHE\s+VAR\b/.test(key)) {
        if (!seenGrapheVar) {
          seenGrapheVar = true;
          section = 'GRAPHE_VAR';
        } else {
          section = 'GRAPHE_OTHER';
        }
      } else if (/^(?:GRAPHE\s+CONST|FOURIER|STATISTIQUE|EULER|FENETRETXT)\b/.test(key)) {
        section = 'GRAPHE_OTHER';
      } else if (/^PAGE\b/.test(key)) {
        section = 'PAGE';
        currentPage = {
          comment: blockLines.map(l => l.trim()).filter(Boolean).join(' '),
          rawRows: [],
          constRawValues: []
        };
        rawPages.push(currentPage);
      }
      continue;
    }

    // 2. Sous-bloc de niveau '&' : &<count> <KEYWORD>
    const subMatch = line.match(/^&\s*(\d+)\s+(.+)$/);
    if (subMatch) {
      const count = parseInt(subMatch[1], 10) || 0;
      const key = subMatch[2].trim().toUpperCase();
      const bodyStart = i + 1;
      const bodyEnd = Math.min(bodyStart + count, lines.length);
      const blockLines = lines.slice(bodyStart, bodyEnd);
      i = bodyEnd; // Progression garantie

      if (/^X\b/.test(key)) {
        // Capture uniquement le premier bloc X de GRAPHE VAR (ou d'un fichier minimal sans GRAPHE VAR)
        if (!capturedGraphX && section !== 'GRAPHE_OTHER') {
          for (const l of blockLines) {
            const trimmed = l.trim();
            if (trimmed) rawGraphX.push(trimmed);
          }
          capturedGraphX = true;
        }
      } else if (/^Y\b/.test(key)) {
        if (!capturedGraphY && section !== 'GRAPHE_OTHER') {
          for (const l of blockLines) {
            const trimmed = l.trim();
            if (trimmed) rawGraphY.push(trimmed);
          }
          capturedGraphY = true;
        }
      } else if (/^VALEUR\s+VAR\b/.test(key)) {
        const page = ensureCurrentPage();
        for (const l of blockLines) {
          page.rawRows.push(parseRW3DataRow(l));
        }
      } else if (/^VALEUR\s+CONST\b/.test(key)) {
        const page = ensureCurrentPage();
        for (const l of blockLines) {
          page.constRawValues.push(l.trim());
        }
      } else if (/^VALEUR\s+PYTHON\b/.test(key)) {
        if (blockLines.length > 0) warnings.hasPython = true;
      } else if (/^MODELEPAGE\b/.test(key)) {
        if (blockLines.some(l => l.trim().length > 0)) warnings.hasModels = true;
      } else if (/^INCERT\s+VAR\b/.test(key)) {
        if (blockLines.length > 0) warnings.hasUncertainties = true;
      }
      continue;
    }

    // Autre ligne (ex: en-tête "EVARISTE REGRESSI WINDOWS 1.0", ligne vide) : avancer strictement
    i++;
  }

  if (names.length === 0) {
    throw new Error('Aucun bloc NOM VAR trouvé dans le fichier. Fichier invalide.');
  }

  // Déterminer les indices des variables mesurées (GENRE VAR === 0)
  let measuredIdx = genres.length === names.length
    ? genres.map((g, idx) => (g === 0 ? idx : -1)).filter(idx => idx !== -1)
    : names.map((_, idx) => idx);

  // Cas EXAO tiers : si VALEUR VAR contient exactement names.length colonnes sur la page 1
  // et qu'il n'y a aucune formule dans MEMO GRANDEURS, conserver toutes les colonnes
  const hasNonCommentMemo = memoLines.some(l => {
    const t = l.trim();
    return t && !t.startsWith("'") && !t.startsWith(';') && !t.startsWith('#') && !t.startsWith('//') && t.includes('=');
  });
  const firstPageNonEmptyRow = rawPages[0]?.rawRows?.find(r => r.length > 0);
  if (
    !hasNonCommentMemo &&
    measuredIdx.length < names.length &&
    firstPageNonEmptyRow &&
    firstPageNonEmptyRow.length === names.length
  ) {
    measuredIdx = names.map((_, idx) => idx);
  }

  if (measuredIdx.length === 0) {
    throw new Error('Aucune variable mesurée trouvée dans le fichier. Fichier invalide.');
  }

  // Sanitisation unique des symboles (espaces de noms séparés pour courbes et constantes)
  const existingSymbols = new Set();
  const curveNameMap = {};
  const constNameMap = {};
  const knownOrigSymbols = new Set([...names, ...constNames].filter(Boolean));
  const origCurveNamesSet = new Set(names.filter(Boolean));

  const cleanNames = names.map(origName => {
    const clean = sanitizeSymbol(origName, existingSymbols);
    if (origName !== clean) curveNameMap[origName] = clean;
    return clean;
  });

  // Filtrer les constantes expérimentales (GENRE CONST === 0 si présent)
  const expConstIdx = constGenres.length === constNames.length
    ? constGenres.map((g, idx) => (g === 0 ? idx : -1)).filter(idx => idx !== -1)
    : constNames.map((_, idx) => idx);

  const cleanConstNames = expConstIdx.map(idx => {
    const origName = constNames[idx];
    const clean = sanitizeSymbol(origName, existingSymbols);
    if (origName !== clean) constNameMap[origName] = clean;
    return clean;
  });
  const expConstUnits = expConstIdx.map(idx => sanitizeUnit(constUnits[idx]));

  const formulaNameMap = { ...curveNameMap };
  for (const [origConst, cleanConst] of Object.entries(constNameMap)) {
    if (!origCurveNamesSet.has(origConst)) {
      formulaNameMap[origConst] = cleanConst;
    }
  }

  // Table des unités pour TOUTES les variables (y compris calculées GENRE !== 0) et constantes
  const unitByCleanName = new Map();
  for (let idx = 0; idx < cleanNames.length; idx++) {
    const u = sanitizeUnit(units[idx]);
    if (u) unitByCleanName.set(cleanNames[idx], u);
  }
  for (let k = 0; k < cleanConstNames.length; k++) {
    const u = expConstUnits[k];
    if (u && !unitByCleanName.has(cleanConstNames[k])) {
      unitByCleanName.set(cleanConstNames[k], u);
    }
  }

  // Pré-traiter les lignes MEMO GRANDEURS une seule fois (partagées entre toutes les pages)
  const normalizedMemoRaw = memoLines
    .map(l => normalizeRW3MemoLine(l, knownOrigSymbols))
    .join('\n');
  const remappedMemo = updateFormulasReferences(normalizedMemoRaw, formulaNameMap);

  const memoDefinedVars = new Set();
  const finalMemoLines = remappedMemo
    ? remappedMemo.split('\n').map(line => {
        const { line: withUnit, definedVar } = injectMissingUnitAndExtractLHS(line, unitByCleanName);
        if (definedVar) memoDefinedVars.add(definedVar);
        return withUnit;
      })
    : [];
  const memoText = finalMemoLines.join('\n').trim();

  // S'assurer qu'il y a au moins une page (cas d'un fichier modèle vide sans bloc VALEUR VAR)
  if (rawPages.length === 0) {
    rawPages.push({ comment: '', rawRows: [], constRawValues: [] });
  }

  const mCount = measuredIdx.length;
  const headerNames = measuredIdx.map(idx => cleanNames[idx]);
  const headerUnits = measuredIdx.map(idx => sanitizeUnit(units[idx]));

  // Construire les données structurées de chaque page
  const pages = rawPages.map((rawPage, pageIndex) => {
    const colValues = headerNames.map(() => []);

    for (const rawRow of rawPage.rawRows) {
      if (rawRow.length > mCount) {
        // Ne signale une troncature que si une valeur non nulle est réellement ignorée (ignore une tabulation finale)
        for (let extra = mCount; extra < rawRow.length; extra++) {
          if (rawRow[extra] !== null) {
            warnings.truncatedColumns = true;
            break;
          }
        }
      }
      for (let c = 0; c < mCount; c++) {
        colValues[c].push(c < rawRow.length ? rawRow[c] : null);
      }
    }

    const columns = headerNames.map((title, c) => ({
      title,
      unit: headerUnits[c] || '',
      values: colValues[c]
    }));

    // Constantes de cette page, dédupliquées vis-à-vis de MEMO GRANDEURS
    const paramLines = [];
    const constSummary = [];
    const constCount = Math.min(cleanConstNames.length, rawPage.constRawValues.length);
    for (let k = 0; k < constCount; k++) {
      const name = cleanConstNames[k];
      const unit = expConstUnits[k] || '';
      const rawVal = String(rawPage.constRawValues[k] ?? '').trim();
      if (!name || !rawVal) continue;

      const parsedConst = parseRW3Number(rawVal);
      if (parsedConst === null) continue;

      const displayVal = String(parsedConst);
      constSummary.push(unit ? `${name} = ${displayVal} ${unit}` : `${name} = ${displayVal}`);

      // Ne pas dupliquer si déjà définie dans MEMO GRANDEURS (évite l'erreur de double définition)
      if (memoDefinedVars.has(name)) continue;

      const formulaUnit = formatFormulaUnit(unit);
      const lhs = formulaUnit ? `${name}_${formulaUnit}` : name;
      paramLines.push(`${lhs} = ${displayVal}`);
    }

    const paramsText = paramLines.join('\n');
    const finalText = memoText && paramsText
      ? `${paramsText}\n\n${memoText}`
      : (memoText || paramsText);

    return {
      index: pageIndex,
      comment: rawPage.comment,
      rowCount: rawPage.rawRows.length,
      constSummary,
      columns,
      finalText
    };
  });

  warnings.pageCount = pages.length;

  // Détecte si uniteSI=1 était actif avec des formules et au moins une unité à préfixe non-SI
  if (uniteSI && hasNonCommentMemo) {
    const nonSIPrefixRegex = /^(?:[cdmµμnpfkMGT](?:m|s|A|V|W|J|Hz|F|H|Ω|S|L|mol|g|Pa|N|bar)|g|min|h|cm|mm|km|mL|cL|dL)(?:[\/.\s·^⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻-]|$)/;
    const allUnits = [...headerUnits, ...expConstUnits].filter(Boolean);
    if (allUnits.some(u => nonSIPrefixRegex.test(u.trim()))) {
      warnings.hasUnitSIConversion = true;
    }
  }

  const firstPage = pages[0];
  const graphX = rawGraphX.map(t => curveNameMap[t] || t);
  const graphY = rawGraphY.map(t => curveNameMap[t] || t);

  // Conserve tsvOutput pour compatibilité avec les appels existants
  let tsv = `${headerNames.join('\t')}\n${headerUnits.join('\t')}\n`;
  for (let r = 0; r < firstPage.rowCount; r++) {
    tsv += firstPage.columns.map(col => (col.values[r] === null ? '' : col.values[r])).join('\t') + '\n';
  }

  return {
    columns: firstPage.columns,
    finalText: firstPage.finalText,
    graphX,
    graphY,
    rawGraphX,
    rawGraphY,
    nameMap: formulaNameMap,
    angleUnit,
    pages,
    warnings,
    tsvOutput: tsv.trimEnd()
  };
}
