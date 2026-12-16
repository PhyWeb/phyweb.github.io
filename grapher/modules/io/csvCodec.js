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
 * Détecte si une ligne brute (hors guillemets) correspond à un commentaire `#` à ignorer.
 * Préserve les codes d'erreur Excel (#DIV/0!, #N/A...) et les colonnes nommées `#`.
 */
function isHashCommentLine(line, delimiter = null) {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('#')) return false;
  if (/^#(?:n\/a|div\/0!|valeur!|value!|ref!|nom\?|name\?|nombre!|num!)(?:$|[\s;,|\t])/i.test(trimmed)) {
    return false;
  }
  if (delimiter && trimmed.startsWith('#' + delimiter)) {
    return false;
  }
  if (/^#\s*[\t;,|]/.test(trimmed)) {
    return false;
  }
  return true;
}

/**
 * Supprime les lignes de commentaires `#` présentes au milieu du corps CSV,
 * tout en respectant les champs multilignes entre guillemets.
 * @param {string} text
 * @param {string|null} delimiter
 * @returns {{ text: string, removedCount: number }}
 */
function stripMidFileHashComments(text, delimiter = null) {
  const lines = String(text || '').split('\n');
  const kept = [];
  let removedCount = 0;
  let inQuotes = false;

  for (const line of lines) {
    if (!inQuotes && isHashCommentLine(line, delimiter)) {
      removedCount++;
      continue;
    }
    kept.push(line);
    // Suivre l'état des guillemets (en ignorant les paires "")
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      }
    }
  }

  return { text: kept.join('\n'), removedCount };
}

/**
 * Extrait une éventuelle directive Excel `sep=;` (avec ou sans guillemets) en première ligne
 * ainsi que les lignes de commentaires `#` en tête de fichier.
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
    const sepMatch = rawLines[startIdx].trim().match(/^"?sep=(.)"?$/i);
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
    if (isHashCommentLine(trimmed, explicitDelimiter)) {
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
 * Vérifie si un intitulé de colonne contient déjà une unité en fin d'en-tête :
 * `t (s)`, `t [s]` ou `t / s`.
 */
export function hasInlineHeaderUnit(header) {
  const s = String(header || '').trim();
  if (!s) return false;
  return /^.+?\s*\([^()]+\)$/.test(s) || /^.+?\s*\[[^\[\]]+\]$/.test(s) || /^.+?\s+\/\s+[^\s/][^/]*$/.test(s);
}

/**
 * Supprime un éventuel préambule de métadonnées non préfixé par `#` (ex: oscilloscopes Rigol/Tektronix,
 * exports EXAO/LatisPro ou titre de TP au-dessus du tableau de mesures).
 * @param {string[][]} rows
 * @returns {{ rows: string[][], skippedPreamble: number }}
 */
function stripMetadataPreamble(rows) {
  if (!Array.isArray(rows) || rows.length < 3) {
    return { rows: rows || [], skippedPreamble: 0 };
  }

  const firstDataIdx = rows.findIndex(r => isLineNumeric(r));
  if (firstDataIdx < 2) {
    return { rows, skippedPreamble: 0 };
  }

  const nonEmptyCount = (row) => row.filter(c => c !== '').length;
  const dataWidth = nonEmptyCount(rows[firstDataIdx]);

  // Cas 1 : exactement 2 lignes non numériques avant les données
  // Si la ligne 0 est un titre sur 1 seule cellule alors que la ligne 1 et les données ont >= 2 colonnes,
  // la ligne 0 est un titre (et non un en-tête de colonnes).
  if (firstDataIdx === 2) {
    if (dataWidth >= 2 && nonEmptyCount(rows[0]) === 1 && nonEmptyCount(rows[1]) >= 2) {
      return { rows: rows.slice(1), skippedPreamble: 1 };
    }
    return { rows, skippedPreamble: 0 };
  }

  // Cas 2 : 3 lignes ou plus avant la première ligne numérique (préambule de métadonnées)
  const prevRow = rows[firstDataIdx - 2];
  const lastHeaderRow = rows[firstDataIdx - 1];

  const prevNonEmpty = nonEmptyCount(prevRow);
  const lastHasInlineUnits = lastHeaderRow.some(hasInlineHeaderUnit);
  const prevLooksLikeKeyValue =
    prevRow.length >= 2 &&
    prevRow[0] !== '' &&
    !isNumeric(prevRow[0]) &&
    isNumeric(prevRow[1]) &&
    prevRow.slice(2).every(c => c === '');

  let headerStart;
  if (
    (dataWidth >= 2 && prevNonEmpty < 2) ||
    prevLooksLikeKeyValue ||
    lastHasInlineUnits
  ) {
    headerStart = firstDataIdx - 1;
  } else {
    headerStart = firstDataIdx - 2;
  }

  if (headerStart <= 0) {
    return { rows, skippedPreamble: 0 };
  }

  return {
    rows: rows.slice(headerStart),
    skippedPreamble: headerStart
  };
}

/**
 * Détecte de façon fiable le délimiteur d'un texte CSV/tabulaire, y compris pour les CSV français
 * sans en-tête combinant `;` et virgules décimales (ex: `0,1;1,2`) et les fichiers à préambule.
 * @param {string} text
 * @returns {{ delimiter: string, mode: 'papa'|'spaces-multi'|'spaces-single' }}
 */
export function detectDelimiter(text) {
  const nonEmptyLines = String(text || '')
    .split('\n')
    .filter(l => l.trim().length > 0 && !isHashCommentLine(l))
    .slice(0, 30);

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

    // Compter le nombre de cellules par ligne (sans tenir compte d'un séparateur terminal vide)
    const rowWidths = rawRows.map(r => {
      let end = r.length;
      while (end > 1 && r[end - 1] === '') end--;
      return end;
    });

    const multiColIndices = [];
    for (let i = 0; i < rowWidths.length; i++) {
      if (rowWidths[i] >= 2) multiColIndices.push(i);
    }

    const minMultiRows = rawRows.length === 1 ? 1 : 2;
    if (multiColIndices.length < minMultiRows) continue;

    // Mode du nombre de colonnes et cohérence sur les lignes multi-colonnes
    const freq = new Map();
    for (const idx of multiColIndices) {
      const c = rowWidths[idx];
      freq.set(c, (freq.get(c) || 0) + 1);
    }
    let modeCols = rowWidths[multiColIndices[0]];
    let modeFreq = 0;
    for (const [c, f] of freq.entries()) {
      if (f > modeFreq || (f === modeFreq && c > modeCols)) {
        modeCols = c;
        modeFreq = f;
      }
    }
    const consistency = modeFreq / multiColIndices.length;
    const coverage = multiColIndices.length / rawRows.length;

    // Calcul du ratio de cellules numériques valides sur les lignes multi-colonnes
    const multiRows = multiColIndices.map(idx => rawRows[idx].slice(0, rowWidths[idx]));
    const dataCandidates = multiRows.length > 1 ? multiRows.slice(1) : multiRows;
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

    // Score composite : priorité aux nombres valides (crucial pour 0,1;1,2), cohérence puis couverture
    const score =
      numericRatio * 100 +
      consistency * 40 +
      coverage * 15 -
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
 * @returns {{ rows: string[][], delimiter: string, mode: string, skippedComments: number, skippedPreamble: number }}
 */
export function parseTabularText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { rows: [], delimiter: ';', mode: 'papa', skippedComments: 0, skippedPreamble: 0 };
  }

  const { bodyText, explicitDelimiter, leadingCommentLines } = preprocessTabularText(rawText);
  if (!bodyText.trim()) {
    return {
      rows: [],
      delimiter: explicitDelimiter || ';',
      mode: 'papa',
      skippedComments: leadingCommentLines.length,
      skippedPreamble: 0
    };
  }

  const detected = explicitDelimiter
    ? { delimiter: explicitDelimiter, mode: 'papa' }
    : detectDelimiter(bodyText);

  const { text: cleanedBody, removedCount: midFileComments } = stripMidFileHashComments(
    bodyText,
    detected.mode === 'papa' ? detected.delimiter : null
  );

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

  let rows = parseBody(cleanedBody);
  let skippedComments = leadingCommentLines.length + midFileComments;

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
        skippedComments = Math.max(0, skippedComments - 1);
      }
    }
  }

  rows = trimTrailingEmptyColumns(rows);
  const preambleResult = stripMetadataPreamble(rows);
  rows = trimTrailingEmptyColumns(preambleResult.rows);

  return {
    rows,
    delimiter: detected.delimiter,
    mode: detected.mode,
    skippedComments,
    skippedPreamble: preambleResult.skippedPreamble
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
