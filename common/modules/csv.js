import Papa from '../papaparse/papaparse.esm.js';

export const CSV_PROFILES = {
  'excel-fr': {
    delimiter: ';',
    decimalSeparator: ',',
    includeBOM: true
  },
  standard: {
    delimiter: ',',
    decimalSeparator: '.',
    includeBOM: false
  }
};

/**
 * Décode un buffer binaire issu d'un fichier CSV/TXT en texte Unicode.
 * Gère les BOM UTF-8, UTF-16LE et UTF-16BE, tente d'abord UTF-8 strict,
 * puis bascule automatiquement sur Windows-1252 (standard Excel FR / EXAO).
 * @param {ArrayBuffer|ArrayBufferView|string} input
 * @returns {{ text: string, encoding: string }}
 */
export function decodeTabularBuffer(input) {
  if (typeof input === 'string') {
    return {
      text: input.replace(/^\uFEFF/, ''),
      encoding: 'utf-8'
    };
  }

  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    throw new Error('Contenu binaire CSV invalide.');
  }

  if (bytes.length === 0) {
    return { text: '', encoding: 'utf-8' };
  }

  // 1. BOM UTF-8 (EF BB BF)
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-8-bom' };
  }

  // 2. BOM UTF-16LE (FF FE) — fréquent pour « Texte Unicode » d'Excel
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    const text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-16le' };
  }

  // 3. BOM UTF-16BE (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    const text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-16be' };
  }

  // 4. UTF-8 strict
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  } catch (_) {
    // 5. Repli Windows-1252 (Excel FR, LibreOffice, LatisPro, Regressi CSV...)
    const text = new TextDecoder('windows-1252').decode(bytes);
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'windows-1252' };
  }
}

/**
 * Formate une cellule pour l'export CSV.
 * Remplace null/undefined/NaN/Infinity par une chaîne vide et adapte le séparateur décimal.
 * @param {*} val
 * @param {','|'.'} decimalSeparator
 * @returns {string}
 */
function formatCSVCell(val, decimalSeparator) {
  if (val === null || val === undefined || val === '') {
    return '';
  }

  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    const str = String(val);
    return decimalSeparator === ',' ? str.replace('.', ',') : str;
  }

  const str = String(val);
  const trimmed = str.trim();
  if (/^(?:[+-]?infinity|nan)$/i.test(trimmed)) {
    return '';
  }

  if (decimalSeparator === ',') {
    return str.replace('.', ',');
  }

  // En mode décimal '.', convertir une éventuelle chaîne numérique française ('0,5' -> '0.5')
  if (/^[+-]?(?:\d+,\d*|,\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return trimmed.replace(',', '.');
  }
  return str;
}

/**
 * Génère le contenu texte d'un fichier CSV à partir d'une liste de séries (Serie / Curve).
 * Partagé entre Grapher, Tracker et Audio.
 *
 * @param {Array} series - Tableau de séries ({ title, unit, length, [i] })
 * @param {boolean|object} [options=false]
 * @param {boolean} [options.rowMustBeComplete=false]
 * @param {'none'|'row'|'parentheses'} [options.unitFormat='none']
 * @param {'excel-fr'|'standard'} [options.profile='excel-fr']
 * @param {string} [options.delimiter] - Surcharge explicite du délimiteur
 * @param {','|'.'} [options.decimalSeparator] - Surcharge explicite du séparateur décimal
 * @param {boolean} [options.includeBOM] - Surcharge explicite du BOM UTF-8
 * @param {boolean} [options.bom] - Alias de includeBOM
 * @returns {string}
 */
export function buildCSVText(series, options = false) {
  const list = Array.isArray(series) ? series : [];

  let rowMustBeComplete = false;
  let unitFormat = 'none';
  let profileName = 'excel-fr';
  let explicitDelimiter;
  let explicitDecimalSeparator;
  let explicitIncludeBOM;

  if (typeof options === 'boolean') {
    rowMustBeComplete = options;
  } else if (typeof options === 'object' && options !== null) {
    rowMustBeComplete = Boolean(options.rowMustBeComplete);
    unitFormat = options.unitFormat || 'none';
    if (options.profile && CSV_PROFILES[options.profile]) {
      profileName = options.profile;
    }
    if (options.delimiter) {
      explicitDelimiter = options.delimiter;
    }
    if (options.decimalSeparator === '.' || options.decimalSeparator === ',') {
      explicitDecimalSeparator = options.decimalSeparator;
    }
    if (options.includeBOM !== undefined) {
      explicitIncludeBOM = Boolean(options.includeBOM);
    } else if (options.bom !== undefined) {
      explicitIncludeBOM = Boolean(options.bom);
    }
  }

  const preset = CSV_PROFILES[profileName] || CSV_PROFILES['excel-fr'];
  const delimiter = explicitDelimiter ?? preset.delimiter;
  const decimalSeparator = explicitDecimalSeparator ?? preset.decimalSeparator;
  const includeBOM = explicitIncludeBOM ?? preset.includeBOM;

  const headers = [];
  const units = [];
  let hasNameFlag = false;
  let largestSerieLength = 0;

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const title = (s && s.title) || '';
    const unit = (s && s.unit) || '';

    if (title || unit) hasNameFlag = true;

    if (unitFormat === 'parentheses') {
      if (title && unit) {
        headers.push(`${title} (${unit})`);
      } else {
        headers.push(title || unit);
      }
    } else {
      headers.push(title);
      units.push(unit);
    }

    if (s && s.length > largestSerieLength) {
      largestSerieLength = s.length;
    }
  }

  const dataRows = [];
  for (let i = 0; i < largestSerieLength; i++) {
    const row = [];
    let rowIsComplete = true;
    for (let j = 0; j < list.length; j++) {
      const val = list[j] ? list[j][i] : undefined;
      if (val === '' || val === undefined || val === null || (typeof val === 'number' && !Number.isFinite(val))) {
        rowIsComplete = false;
      }
      row.push(formatCSVCell(val, decimalSeparator));
    }
    if (!rowMustBeComplete || rowIsComplete) {
      dataRows.push(row);
    }
  }

  let csvContent;
  if (unitFormat === 'row') {
    const allRows = [];
    if (hasNameFlag) {
      allRows.push(headers);
      allRows.push(units);
    }
    allRows.push(...dataRows);
    csvContent = Papa.unparse(allRows, {
      delimiter
    });
  } else {
    csvContent = Papa.unparse(
      {
        fields: hasNameFlag ? headers : undefined,
        data: dataRows
      },
      {
        delimiter
      }
    );
  }

  return (includeBOM ? '\uFEFF' : '') + csvContent;
}
