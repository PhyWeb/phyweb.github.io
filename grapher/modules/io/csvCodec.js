import Papa from '../../../common/papaparse/papaparse.esm.js';
import { buildCSVText, decodeTabularBuffer } from '../../../common/modules/csv.js';

const MISSING_NUMERIC_TOKENS = new Set([
  'nan', 'na', 'n/a', 'null', 'none',
  'inf', '+inf', '-inf', 'infinity', '+infinity', '-infinity',
  '-', '--', '---',
  '#n/a', '#div/0!', '#valeur!', '#value!', '#ref!', '#nom?', '#name?', '#nombre!', '#num!'
]);

export function splitFlexible(line, delimiter) {
  if (typeof line !== 'string') return [];
  const cleanLine = line.replace(/\r$/, '');
  const sep = delimiter || (cleanLine.includes('\t') ? '\t' : null);
  if (sep) {
    return cleanLine.split(sep).map(cell => cell.trim());
  }
  return cleanLine.trim().split(/\s{2,}/).map(cell => cell.trim());
}

/**
 * Vérifie si une valeur représente un nombre valide.
 * Gère les décimales FR (virgule), les séparateurs de milliers par espace (1 200,5 / 1\u00A0200,5),
 * le signe moins typographique (−) et les notations scientifiques.
 * Évite les faux positifs de parseFloat (ex: "1ère mesure", "24h", "1/s", "10^-3").
 */
export function isNumeric(val) {
  if (val === null || val === undefined) return false;
  const trimmed = String(val).replace(/\u2212/g, '-').trim();
  if (trimmed === '') return false;

  // Format avec séparateurs de milliers par espace/NBSP (ex: 1 200,5 ou 1\u00A0234\u00A0567.89)
  if (/^[+-]?\d{1,3}(?:[\s\u00A0\u202F]\d{3})+(?:[.,]\d*)?(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return true;
  }

  // Format standard (entier, flottant . ou ,, notation scientifique)
  const normalized = trimmed.replace(',', '.');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized);
}

/**
 * Vérifie si une cellule correspond à un marqueur explicite de donnée manquante (ex: NaN, N/A, -, #DIV/0!).
 */
export function isMissingNumericToken(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (s === '') return true;
  return MISSING_NUMERIC_TOKENS.has(s.toLowerCase());
}

/**
 * Vérifie si une ligne de cellules correspond à des données numériques.
 * Exige au moins une cellule numérique valide ; les autres cellules peuvent être vides
 * ou des marqueurs de valeur manquante (NaN, N/A, -, #DIV/0!, etc.).
 */
export function isLineNumeric(cells) {
  if (!cells || cells.length === 0) return false;
  let hasNumeric = false;
  for (let i = 0; i < cells.length; i++) {
    const s = String(cells[i] ?? '').trim();
    if (s.length === 0) continue;
    if (isNumeric(s)) {
      hasNumeric = true;
    } else if (!isMissingNumericToken(s)) {
      return false;
    }
  }
  return hasNumeric;
}

/**
 * Nettoie une cellule de texte importée (aplatit les retours à la ligne internes et supprime le BOM).
 */
function normalizeImportedCell(cell) {
  if (cell === null || cell === undefined) return '';
  return String(cell).replace(/^\uFEFF/, '').replace(/\r?\n/g, ' ').trim();
}

/**
 * Supprime les colonnes entièrement vides situées en fin de tableau (ex: ';' terminal Excel/Calc).
 * Préserve les colonnes vides au début ou au milieu (ex: index sans en-tête ou série occultée).
 */
function trimTrailingEmptyColumns(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  let maxCol = rows.reduce((max, r) => Math.max(max, r.length), 0);

  while (maxCol > 1) {
    const colIdx = maxCol - 1;
    const allEmpty = rows.every(r => (r[colIdx] ?? '') === '');
    if (!allEmpty) break;
    maxCol--;
  }

  return rows.map(r => {
    const out = r.slice(0, maxCol);
    while (out.length < maxCol) out.push('');
    return out;
  });
}

/**
 * Extrait une éventuelle directive Excel `sep=;` en première ligne et les lignes de commentaires `#`.
 * @param {string} rawText
 * @returns {{ bodyText: string, explicitDelimiter: string|null, leadingCommentLines: string[] }}
 */
function preprocessTabularText(rawText) {
  const cleanText = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = cleanText.split('\n');

  let startIdx = 0;
  // Sauter les lignes totalement vides en début de fichier
  while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
    startIdx++;
  }

  let explicitDelimiter = null;
  if (startIdx < rawLines.length) {
    const sepMatch = rawLines[startIdx].trim().match(/^sep=(.)$/i);
    if (sepMatch) {
      explicitDelimiter = sepMatch[1];
      startIdx++;
    }
  }

  // Collecter les éventuelles lignes de commentaires `#` en tête de fichier
  const leadingCommentLines = [];
  while (startIdx < rawLines.length) {
    const trimmed = rawLines[startIdx].trim();
    if (trimmed === '') {
      startIdx++;
      continue;
    }
    if (trimmed.startsWith('#')) {
      leadingCommentLines.push(trimmed);
      startIdx++;
      continue;
    }
    break;
  }

  const bodyText = rawLines.slice(startIdx).join('\n');
  return { bodyText, explicitDelimiter, leadingCommentLines };
}

/**
 * Détecte de façon fiable le délimiteur d'un texte CSV/tabulaire, y compris pour les CSV français
 * sans en-tête combinant `;` et virgules décimales (ex: `0,1;1,2`).
 * @param {string} text
 * @returns {{ delimiter: string, mode: 'papa'|'spaces-multi'|'spaces-single' }}
 */
export function detectDelimiter(text) {
  const nonEmptyLines = String(text || '')
    .split('\n')
    .filter(l => l.trim().length > 0)
    .slice(0, 20);

  if (nonEmptyLines.length === 0) {
    return { delimiter: ';', mode: 'papa' };
  }

  const sampleText = nonEmptyLines.join('\n');
  const candidates = ['\t', ';', ',', '|'];
  const priorityOrder = { '\t': 4, ';': 3, ',': 2, '|': 1 };

  let best = null;

  for (const delim of candidates) {
    const parsed = Papa.parse(sampleText, {
      delimiter: delim,
      skipEmptyLines: true
    });

    const rawRows = (parsed.data || [])
      .map(r => (Array.isArray(r) ? r : [r]).map(normalizeImportedCell))
      .filter(r => r.some(c => c !== ''));

    if (rawRows.length === 0) continue;

    const trimmedRows = trimTrailingEmptyColumns(rawRows);
    const colCounts = trimmedRows.map(r => r.length);
    const avgCols = colCounts.reduce((a, b) => a + b, 0) / colCounts.length;
    if (avgCols < 1.99) continue;

    // Mode du nombre de colonnes et écart de cohérence
    const freq = new Map();
    for (const c of colCounts) freq.set(c, (freq.get(c) || 0) + 1);
    let modeCols = colCounts[0];
    let modeFreq = 0;
    for (const [c, f] of freq.entries()) {
      if (f > modeFreq || (f === modeFreq && c > modeCols)) {
        modeCols = c;
        modeFreq = f;
      }
    }
    const consistency = modeFreq / colCounts.length;

    // Calcul du ratio de cellules numériques valides sur les lignes de données potentielles
    const dataCandidates = trimmedRows.length > 1 ? trimmedRows.slice(1) : trimmedRows;
    let totalNonEmpty = 0;
    let numericCount = 0;
    let containsOtherSep = 0;
    for (const row of dataCandidates) {
      for (const cell of row) {
        if (cell === '') continue;
        totalNonEmpty++;
        if (isNumeric(cell) || isMissingNumericToken(cell)) {
          numericCount++;
        }
        if (delim === ',' && cell.includes(';')) {
          containsOtherSep++;
        }
      }
    }
    const numericRatio = totalNonEmpty > 0 ? numericCount / totalNonEmpty : 0;

    // Score composite : priorité aux nombres valides (crucial pour 0,1;1,2), puis cohérence de colonnes
    const score =
      numericRatio * 100 +
      consistency * 40 -
      (containsOtherSep > 0 ? 60 : 0) +
      priorityOrder[delim] * 0.5;

    if (!best || score > best.score || (score === best.score && modeCols > best.modeCols)) {
      best = { delimiter: delim, mode: 'papa', score, modeCols };
    }
  }

  if (best) {
    return { delimiter: best.delimiter, mode: 'papa' };
  }

  // Repli 1 : espaces multiples (\s{2,})
  const multiSpaceCounts = nonEmptyLines.map(l => l.trim().split(/\s{2,}/).length);
  const firstMulti = multiSpaceCounts[0];
  if (firstMulti >= 2 && multiSpaceCounts.filter(c => c === firstMulti).length >= nonEmptyLines.length - 1) {
    return { delimiter: '  ', mode: 'spaces-multi' };
  }

  // Repli 2 : espaces simples (ex: np.savetxt par défaut, Arduino Serial, fichiers .txt)
  const singleSpaceRows = nonEmptyLines.map(l => l.trim().split(/\s+/));
  const singleCounts = singleSpaceRows.map(r => r.length);
  const firstSingle = singleCounts[0];
  const singleConsistent = singleCounts.filter(c => c === firstSingle).length >= nonEmptyLines.length - 1;
  const hasNumericRow = singleSpaceRows.some(r => isLineNumeric(r));
  if (firstSingle >= 2 && singleConsistent && hasNumericRow) {
    return { delimiter: ' ', mode: 'spaces-single' };
  }

  return { delimiter: ';', mode: 'papa' };
}

/**
 * Parse un texte tabulaire (CSV, TSV, TXT ou presse-papiers) en matrice 2D normalisée.
 * @param {string} rawText
 * @returns {{ rows: string[][], delimiter: string, mode: string, skippedComments: number }}
 */
export function parseTabularText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { rows: [], delimiter: ';', mode: 'papa', skippedComments: 0 };
  }

  const { bodyText, explicitDelimiter, leadingCommentLines } = preprocessTabularText(rawText);
  if (!bodyText.trim()) {
    return { rows: [], delimiter: explicitDelimiter || ';', mode: 'papa', skippedComments: leadingCommentLines.length };
  }

  const detected = explicitDelimiter
    ? { delimiter: explicitDelimiter, mode: 'papa' }
    : detectDelimiter(bodyText);

  const parseBody = (textToParse) => {
    if (detected.mode === 'spaces-multi') {
      return textToParse
        .split('\n')
        .filter(l => l.trim().length > 0)
        .map(l => l.trim().split(/\s{2,}/).map(normalizeImportedCell));
    }
    if (detected.mode === 'spaces-single') {
      return textToParse
        .split('\n')
        .filter(l => l.trim().length > 0)
        .map(l => l.trim().split(/\s+/).map(normalizeImportedCell));
    }
    const parsed = Papa.parse(textToParse, {
      delimiter: detected.delimiter,
      skipEmptyLines: true
    });
    return (parsed.data || [])
      .map(r => (Array.isArray(r) ? r : [r]).map(normalizeImportedCell))
      .filter(r => r.some(c => c !== ''));
  };

  let rows = parseBody(bodyText);
  let skippedComments = leadingCommentLines.length;

  // Compatibilité numpy.savetxt(..., header='t, U') : si la dernière ligne de commentaire `# ...`
  // correspond au nombre de colonnes des données numériques juste en dessous, on la récupère comme en-tête.
  if (leadingCommentLines.length > 0 && rows.length > 0 && isLineNumeric(rows[0])) {
    const lastCommentContent = leadingCommentLines[leadingCommentLines.length - 1].replace(/^#+\s*/, '').trim();
    if (lastCommentContent) {
      const candidateHeaderRows = parseBody(lastCommentContent);
      const candidateHeader = candidateHeaderRows[0];
      const trimmedBody = trimTrailingEmptyColumns(rows);
      const dataColCount = trimmedBody[0]?.length || 0;
      if (
        candidateHeader &&
        candidateHeader.length === dataColCount &&
        dataColCount >= 1 &&
        !isLineNumeric(candidateHeader)
      ) {
        rows = [candidateHeader, ...rows];
        skippedComments = leadingCommentLines.length - 1;
      }
    }
  }

  rows = trimTrailingEmptyColumns(rows);
  return {
    rows,
    delimiter: detected.delimiter,
    mode: detected.mode,
    skippedComments
  };
}

/**
 * Décode et parse un buffer binaire CSV/TXT en matrice 2D normalisée.
 * @param {ArrayBuffer|ArrayBufferView|string} buffer
 * @returns {{ rows: string[][], delimiter: string, mode: string, encoding: string, skippedComments: number }}
 */
export function parseCSVBuffer(buffer) {
  const { text, encoding } = decodeTabularBuffer(buffer);
  const parsed = parseTabularText(text);
  return {
    ...parsed,
    encoding
  };
}

/**
 * Lit un objet File (ou mock de test) sous forme d'ArrayBuffer ou de texte.
 * @param {File|object} file
 * @returns {Promise<ArrayBuffer|string>}
 */
async function readTabularFileInput(file) {
  if (!file) {
    throw new Error('Erreur lors de la lecture du fichier CSV.');
  }
  if (typeof file.arrayBuffer === 'function') {
    try {
      return await file.arrayBuffer();
    } catch (_) {
      throw new Error('Erreur lors de la lecture du fichier CSV.');
    }
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e?.target?.result ?? reader.result ?? '');
      reader.onerror = () => reject(new Error('Erreur lors de la lecture du fichier CSV.'));
      if (typeof reader.readAsArrayBuffer === 'function') {
        reader.readAsArrayBuffer(file);
      } else if (typeof reader.readAsText === 'function') {
        reader.readAsText(file);
      } else {
        reject(new Error('Erreur lors de la lecture du fichier CSV.'));
      }
    });
  }
  throw new Error('Erreur lors de la lecture du fichier CSV.');
}

/**
 * Lit, décode (UTF-8 / Windows-1252 / UTF-16) et parse un fichier CSV/TXT.
 * @param {File} file
 * @returns {Promise<{ rows: string[][], delimiter: string, mode: string, encoding: string, skippedComments: number }>}
 */
export async function parseCSVFile(file) {
  const rawInput = await readTabularFileInput(file);
  const parsed = parseCSVBuffer(rawInput);

  if (!parsed.rows || parsed.rows.length === 0) {
    throw new Error('Le fichier CSV ne contient aucune donnée exploitable.');
  }

  return parsed;
}

/**
 * Vérifie si un texte collé depuis le presse-papiers correspond à un tableau de données.
 * Accepte TSV (Excel/Calc/Tracker/Regressi), CSV (`;` ou `,`), espaces multiples et tableaux numériques séparés par espaces.
 */
export function isTabularData(text) {
  if (!text || typeof text !== 'string') return false;
  const parsed = parseTabularText(text);
  const { rows, delimiter, mode } = parsed;
  if (rows.length < 2) return false;

  const colCounts = rows.map(r => r.length);
  const firstCount = colCounts[0];
  const sameCount = colCounts.filter(c => c === firstCount).length;
  if (firstCount < 2 || sameCount < rows.length - 1) return false;

  // Garde-fou contre le texte courant (phrases avec virgules ou espaces simples sans aucun nombre)
  if (delimiter === ',' || mode === 'spaces-single') {
    const hasAnyNumericRow = rows.some(r => isLineNumeric(r));
    if (!hasAnyNumericRow) return false;
  }

  return true;
}

/**
 * Génère le contenu texte d'un fichier CSV depuis l'instance Data de Grapher.
 * Délègue au générateur unifié `buildCSVText` (sans BOM par défaut ; le BOM est géré par triggerDownload).
 *
 * @param {object} data - Instance Data
 * @param {string} [separator] - Séparateur de colonnes explicite (optionnel si profile fourni)
 * @param {'row'|'parentheses'|'none'} [unitFormat='row']
 * @param {{ profile?: 'excel-fr'|'standard', decimalSeparator?: ','|'.', includeBOM?: boolean }} [options]
 * @returns {string}
 */
export function generateCSV(data, separator, unitFormat = 'row', options = {}) {
  const profile = options?.profile || 'excel-fr';
  return buildCSVText(data?.curves || [], {
    rowMustBeComplete: false,
    unitFormat,
    profile,
    delimiter: separator || undefined,
    decimalSeparator: options?.decimalSeparator,
    includeBOM: options?.includeBOM ?? false
  });
}

/**
 * Compatibilité : parse un fichier CSV et le convertit en chaîne TSV.
 * @param {File} file
 * @returns {Promise<string>}
 */
export async function parseCSVFileToTSV(file) {
  const parsed = await parseCSVFile(file);
  const toTSV = parsed.rows
    .map(r => r.map(cell => String(cell).replace(/\t/g, ' ')).join('\t'))
    .join('\n');

  if (!toTSV.trim()) {
    throw new Error('Le fichier CSV ne contient aucune donnée exploitable.');
  }

  return toTSV;
}
