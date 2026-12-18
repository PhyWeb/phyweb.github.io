import {
  sanitizeSymbol,
  sanitizeUnit,
  updateFormulasReferences,
  updateFormulaUnit
} from './io/formulaUtils.js';
import {
  splitFlexible,
  isTabularData,
  isNumeric,
  isLineNumeric,
  generateCSV,
  parseCSVFile,
  parseCSVFileToTSV,
  parseTabularText
} from './io/csvCodec.js';
import {
  generatePW,
  parsePWInput,
  validatePWState,
  restorePWState
} from './io/pwCodec.js';
import {
  generateRW3,
  parseRW3Buffer
} from './io/rw3Codec.js';
import { parseCellValue } from './models/parseCellValue.js';
import { downloadFile, showToast } from '../../common/common.js';
import { encodeRW3Bytes } from '../../common/modules/rw3.js';

export class RW3LoadCancelledError extends Error {
  constructor() {
    super('Import RW3 annulé par l\'utilisateur.');
    this.name = 'RW3LoadCancelledError';
    this.isCancelled = true;
  }
}

//-----------------------------------------------------------------------------------------------
// --------------------------------------------IOManager-----------------------------------------
// ----------------------------------------------------------------------------------------------
export default class IOManager {
  constructor(app) {
    this.app = app;
    this.isLoading = false;
    this.pendingRW3 = null;
  }

  // --- Méthodes de Sauvegarde / Export ---

  /**
   * Méthode principale de sauvegarde
   * @param {string} fileName - Le nom du fichier à sauvegarder.
   * @param {string} format - Le format du fichier (csv, rw3, pw).
   * @param {object} [options] - Options d'export (ex: { unitFormat: 'row'|'parentheses'|'none' }).
   */
  saveFile(fileName, format, options = {}) {
    let content = '';
    let mimeType = 'text/plain;charset=utf-8';
    const downloadOptions = {};

    if (format === 'csv') {
      const unitFormat = options.unitFormat
        ?? (typeof document !== 'undefined' ? document.querySelector("#csv-unit-format-select")?.value : undefined)
        ?? 'row';
      const profile = options.profile
        ?? (typeof document !== 'undefined' ? document.querySelector("#csv-format-select")?.value : undefined)
        ?? 'excel-fr';
      content = this.generateCSV(options.delimiter, unitFormat, { profile });
      mimeType = 'text/csv;charset=utf-8';
      downloadOptions.includeBOM = profile !== 'standard';
    } else if (format === 'rw3') {
      content = this.generateRW3();
      mimeType = 'text/plain;charset=windows-1252';
    } else if (format === 'pw') {
      content = this.generatePW();
      mimeType = 'application/json;charset=utf-8';
    } else {
      console.error("Format de fichier non supporté:", format);
      return;
    }

    this.triggerDownload(content, fileName, mimeType, downloadOptions);
  }

  /**
   * Génère le contenu JSON pour un fichier de session .pw (version 3.0).
   * @returns {string}
   */
  generatePW() {
    return generatePW(this.app);
  }

  /**
   * Génère le contenu pour un fichier CSV.
   * @param {string} [separator] - Le séparateur de colonnes (optionnel si options.profile est utilisé).
   * @param {'row'|'parentheses'|'none'} [unitFormat='row']
   * @param {{ profile?: 'excel-fr'|'standard', decimalSeparator?: ','|'.', includeBOM?: boolean }} [options]
   * @returns {string}
   */
  generateCSV(separator, unitFormat = 'row', options = {}) {
    return generateCSV(this.app.data, separator, unitFormat, options);
  }

  /**
   * Génère le contenu pour un fichier au format Regressi (.rw3).
   * @returns {string}
   */
  generateRW3() {
    return generateRW3(this.app);
  }

  /**
   * Crée un lien de téléchargement et le clique pour télécharger le contenu.
   * @param {string} content - Le contenu du fichier.
   * @param {string} fileName - Le nom du fichier.
   * @param {string} [mimeType='text/plain;charset=utf-8'] - Le type MIME du fichier.
   */
  triggerDownload(content, fileName, mimeType = 'text/plain;charset=utf-8', options = {}) {
    // Le BOM UTF-8 (\uFEFF) est ajouté pour les fichiers CSV au profil Excel FR afin qu'Excel Windows reconnaisse l'UTF-8.
    // Il est omis pour le profil Python / Standard (includeBOM: false) et pour les fichiers JSON (.pw, RFC 8259).
    // Pour les fichiers Regressi (.rw3), encodage binaire ANSI 1 octet + CRLF (table UnicodeVersRW3).
    const lowerName = fileName.toLowerCase();
    const isCsv = lowerName.endsWith('.csv');
    const isRw3 = lowerName.endsWith('.rw3');
    let blob;
    if (isRw3 && typeof content === 'string') {
      blob = new Blob([encodeRW3Bytes(content)], { type: 'text/plain;charset=windows-1252' });
    } else {
      const shouldAddBOM = isCsv && options.includeBOM !== false && typeof content === 'string' && !content.startsWith('\uFEFF');
      blob = new Blob(shouldAddBOM ? ['\uFEFF', content] : [content], { type: mimeType });
    }
    const dotIdx = fileName.lastIndexOf('.');
    const ext = dotIdx > 0 ? fileName.slice(dotIdx + 1) : '';
    downloadFile(blob, ext, fileName, 1000);
  }

  // --- Méthodes de Chargement / Import ---

  /**
   * Méthode principale de chargement
   */
  async loadFile(file) {
    const fileName = (file?.name || "").toLowerCase();
    const fileType = (file?.type || "").toLowerCase();

    if (fileName.endsWith(".pw")) {
      await this.loadPWFile(file);
    } else if (fileName.endsWith(".rw3")) {
      await this.loadRW3File(file);
    } else if (
      fileName.endsWith(".xlsx") ||
      fileName.endsWith(".xls") ||
      fileName.endsWith(".ods")
    ) {
      throw new Error(
        `Les classeurs tableur (.xlsx, .xls, .ods) ne peuvent pas être lus directement. Enregistrez votre feuille au format CSV (.csv) ou copiez-collez les cellules dans PhyWeb.`
      );
    } else if (
      fileName.endsWith(".csv") ||
      fileName.endsWith(".txt") ||
      fileName.endsWith(".tsv") ||
      fileType === "text/csv" ||
      fileType === "application/vnd.ms-excel" ||
      fileType === "text/x-csv" ||
      fileType === "application/csv" ||
      fileType === "text/tab-separated-values" ||
      (fileType === "text/plain" && !fileName.includes("."))
    ) {
      await this.loadCSVFile(file);
    } else {
      throw new Error(`Le type de fichier "${file?.name}" n'est pas supporté.`);
    }
  }

  /**
   * Capture un instantané léger des références de session pour pouvoir restaurer en cas d'échec après resetSession().
   * @private
   */
  _captureSessionSnapshot() {
    const data = this.app?.data;
    if (!data) return null;
    const hasContent = (Array.isArray(data.curves) && data.curves.length > 0)
      || (Array.isArray(data.models) && data.models.length > 0)
      || (Array.isArray(data.annotations) && data.annotations.length > 0)
      || Boolean(this.app?.editor?.getValue?.());
    if (!hasContent) return null;
    return {
      curves: Array.isArray(data.curves) ? [...data.curves] : [],
      parameters: data.parameters ? { ...data.parameters } : {},
      models: Array.isArray(data.models) ? [...data.models] : [],
      annotations: Array.isArray(data.annotations) ? [...data.annotations] : [],
      lastSortVariable: data.lastSortVariable ?? null,
      lastSortDirection: data.lastSortDirection ?? 'asc',
      calculations: this.app?.editor?.getValue?.() ?? '',
      angleUnit: this.app?.calculation?.angleUnit === 'deg' ? 'deg' : 'rad',
      xCurve: this.app?.grapher?.currentXCurve ?? null,
      pendingRW3: this.app?.pendingRW3 ?? null
    };
  }

  /**
   * Restaure l'instantané léger de la session précédente si un import échoue après resetSession().
   * @private
   */
  _restoreSessionSnapshot(snapshot) {
    if (!snapshot || !this.app?.data) return;
    try {
      this.app.resetSession?.();
      const data = this.app.data;
      data.curves = snapshot.curves;
      data.parameters = snapshot.parameters;
      data.models = snapshot.models;
      data.annotations = snapshot.annotations;
      data.lastSortVariable = snapshot.lastSortVariable;
      data.lastSortDirection = snapshot.lastSortDirection;
      if (this.app.calculation) {
        this.app.calculation.angleUnit = snapshot.angleUnit;
      }
      if (data.settings) {
        data.settings.angleUnit = snapshot.angleUnit;
      }
      this.app.editor?.setValue?.(snapshot.calculations);
      this.app.pendingRW3 = snapshot.pendingRW3;
      if (snapshot.xCurve) {
        this.app.grapher?.setXCurve?.(snapshot.xCurve, false);
      }
      this.app.grapher?.updateChart?.();
      data.models.forEach(model => {
        this.app.grapher?.addModelSeries?.(model);
        this.app.uiManager?.createModelPanel?.(model.id);
      });
      this.app.grapher?.updateModelVisibility?.();
      this.app.grapher?.drawAnnotations?.();
      this.app.spreadsheet?.update?.();
      this.app.uiManager?.updateCalculationUI?.();
      this.app.uiManager?.updateSortUI?.();
      this.app.uiManager?.updateXAxisSelector?.();
      this.app.uiManager?.updateRecalculateButtonVisibility?.();
      this.app.uiManager?.updateModelToolVisibility?.();
      this.app.uiManager?.updateClearAnnotationsButtonVisibility?.();
    } catch (rollbackErr) {
      console.error("Impossible de restaurer la session précédente après l'échec d'import :", rollbackErr);
    }
  }

  /**
   * Charge des données tabulaires depuis le presse-papiers.
   * @param {string} data - Les données copiées (texte brut).
   */
  loadClipboard(data) {
    if (!isTabularData(data)) {
      throw new Error("Les données du presse-papiers ne sont pas au format tabulaire.");
    }

    const parsed = parseTabularText(data);
    const snapshot = this._captureSessionSnapshot();
    try {
      this.app.resetSession?.();
      this.loadTabularRows(parsed.rows);
    } catch (e) {
      this._restoreSessionSnapshot(snapshot);
      throw e;
    }
  }

  /**
   * @private
   */
  _parsePWInput(pwInput) {
    return parsePWInput(pwInput);
  }

  /**
   * @private
   */
  _validatePWState(state) {
    return validatePWState(state);
  }

  /**
   * Valide un état .pw, réinitialise la session puis restaure les données.
   * @private
   */
  async _applyValidatedPWState(state) {
    this._validatePWState(state);
    const snapshot = this._captureSessionSnapshot();
    try {
      this.app.resetSession?.();
      await this._processPWState(state);
    } catch (e) {
      this._restoreSessionSnapshot(snapshot);
      throw e;
    }
  }

  /**
   * Restaure l'état complet de l'application depuis un objet .pw validé.
   * @private
   */
  async _processPWState(state) {
    this._validatePWState(state);
    await restorePWState(this.app, state);
  }

  /**
   * Charge un fichier .pw en le lisant et en restaurant son état.
   * @param {File} file
   * @returns {Promise<void>}
   */
  async loadPWFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const state = this._parsePWInput(event?.target?.result);
          await this._applyValidatedPWState(state);
          resolve();
        } catch (e) {
          console.error(`Erreur lors du chargement du fichier .pw :`, e);
          reject(new Error("Le fichier de session est corrompu ou invalide."));
        }
      };
      reader.onerror = () => {
        reject(new Error("Impossible de lire le fichier."));
      };
      reader.readAsText(file);
    });
  }

  /**
   * Charge une session depuis une chaîne .pw (ex. sessionStorage).
   * @param {string} pwDataString
   * @returns {Promise<void>}
   */
  async loadPWFromString(pwDataString) {
    try {
      const state = this._parsePWInput(pwDataString);
      await this._applyValidatedPWState(state);
    } catch (e) {
      console.error("Erreur lors du chargement des données PW depuis la chaîne de caractères :", e);
      throw new Error("Les données de session sont corrompues ou invalides.");
    }
  }

  /**
   * Charge des données tabulaires depuis un fichier CSV, TSV ou TXT tabulaire.
   * @param {File} file
   */
  async loadCSVFile(file) {
    const parsed = await parseCSVFile(file);
    const lowerName = (file?.name || '').toLowerCase();
    const isTxt = lowerName.endsWith('.txt');

    if (isTxt && !parsed.rows.some(r => isLineNumeric(r))) {
      throw new Error("Le fichier texte ne contient pas de données tabulaires numériques exploitables.");
    }

    const snapshot = this._captureSessionSnapshot();
    try {
      this.app.resetSession?.();
      this.loadTabularRows(parsed.rows);

      const skippedTotal = (parsed.skippedComments || 0) + (parsed.skippedPreamble || 0);
      if (skippedTotal > 0) {
        const label = skippedTotal > 1
          ? `${skippedTotal} lignes de commentaire ou de métadonnées ont été ignorées lors de l'import.`
          : `1 ligne de commentaire ou de métadonnées a été ignorée lors de l'import.`;
        showToast(`Note : ${label}`, 'is-info', 4500);
      }
    } catch (e) {
      this._restoreSessionSnapshot(snapshot);
      console.error(e);
      throw new Error("Erreur lors de l'injection des données CSV.");
    }
  }

  /**
   * Charge et restaure une session depuis un fichier Regressi (.rw3).
   * @param {File} file
   * @param {{ pageIndex?: number }} [options]
   */
  async loadRW3File(file, options = {}) {
    let parsed;
    try {
      const buf = await file.arrayBuffer();
      parsed = parseRW3Buffer(buf);
    } catch (error) {
      throw new Error(`Le fichier RW3 ne peut pas être lu : ${error?.message || error}`);
    }

    // Choix de la page si le fichier Regressi est multi-pages
    let selectedPageIndex = 0;
    if (parsed.pages.length > 1) {
      if (typeof options.pageIndex === 'number' && options.pageIndex >= 0 && options.pageIndex < parsed.pages.length) {
        selectedPageIndex = options.pageIndex;
      } else if (typeof this.app.uiManager?.promptRW3PageSelection === 'function') {
        const chosen = await this.app.uiManager.promptRW3PageSelection(parsed.pages, file?.name || '');
        if (chosen === null || chosen === undefined || chosen < 0 || chosen >= parsed.pages.length) {
          throw new RW3LoadCancelledError();
        }
        selectedPageIndex = chosen;
      } else {
        selectedPageIndex = 0;
        showToast(`Ce fichier Regressi contient ${parsed.pages.length} pages. La page 1 a été chargée.`, 'is-info', 5000);
      }
    }

    const selectedPage = parsed.pages[selectedPageIndex] || parsed.pages[0];

    const snapshot = this._captureSessionSnapshot();
    try {
      // Réinitialiser la session uniquement après validation et sélection de page
      this.app.resetSession?.();

      // Synchroniser l'unité angulaire (TRIGO : rad / deg)
      if (this.app.calculation && parsed.angleUnit) {
        const nextAngleUnit = parsed.angleUnit === 'deg' ? 'deg' : 'rad';
        this.app.calculation.angleUnit = nextAngleUnit;
        if (this.app.data?.settings) {
          this.app.data.settings.angleUnit = nextAngleUnit;
        }
        this.app.uiManager?.calculationUI?.updateAngleUnitUI?.();
      }

      // Injecter l'éditeur de calculs (constantes dédupliquées + formules normalisées)
      if (selectedPage.finalText) {
        this.app.editor.setValue(
          selectedPage.finalText.endsWith('\n') ? selectedPage.finalText : selectedPage.finalText + '\n'
        );
      }

      // Injection directe des colonnes mesurées dans Data (sans re-parsing TSV)
      for (const col of selectedPage.columns) {
        const curve = this.app.addCurve(col.title, col.unit);
        if (curve) {
          for (let r = 0; r < col.values.length; r++) {
            curve.push(col.values[r]);
          }
        }
      }

      // Évaluer les formules en mode tolérant (n'interrompt pas le bloc si une ligne Regressi est exotique)
      this.app.applyCalculation(this.app.editor.getValue(), {
        tolerant: true,
        silentEmptyData: selectedPage.rowCount === 0
      });

      this.app.spreadsheet.focusFirstCell?.(false);
      this.app.spreadsheet.update?.();

      // Configurer le graphique (GRAPHE VAR) après le calcul pour inclure les grandeurs calculées
      const existingTitles = this.app.data.curves.map(c => c.title);
      const chosenX = parsed.graphX.find(t => existingTitles.includes(t)) || existingTitles[0];
      if (chosenX) this.app.grapher.setXCurve(chosenX, false);

      const yNow = Array.from(
        new Set(parsed.graphY.filter(t => existingTitles.includes(t) && t !== chosenX))
      );
      this.app.grapher.updateChart(yNow.length ? yNow : undefined);
      if (yNow.length) {
        this.app.grapher.setVisibilityFromList(yNow);
        if (!this.app.grapher.hasUserZoom) {
          this.app.grapher.resetZoom?.(true);
        }
      }
      this.app.grapher.reorderLegendByVisibility();

      this.app.grapher.chart?.xAxis?.[0]?.setExtremes?.(null, null);
      this.app.grapher.chart?.yAxis?.[0]?.setExtremes?.(null, null);

      this.app.uiManager?.updateCalculationUI?.();
      this.app.uiManager?.updateSortUI?.();
      this.app.uiManager?.updateXAxisSelector?.();

      // Conserver pendingRW3 pour les éventuelles courbes calculées non encore présentes
      this.app.pendingRW3 = {
        x: chosenX || null,
        y: Array.from(new Set(parsed.graphY.filter(t => !existingTitles.includes(t))))
      };

      // Notifications informatives non bloquantes
      if (parsed.warnings.truncatedColumns) {
        showToast("Certaines colonnes de données excédentaires ont été ignorées (aucun en-tête correspondant).", "is-warning", 5000);
      }
      if (parsed.warnings.hasModels && parsed.warnings.hasPython) {
        showToast("Note : les modèles et le code Python Regressi de ce fichier ne sont pas importés automatiquement.", "is-info", 6000);
      } else if (parsed.warnings.hasModels) {
        showToast("Note : les modèles Regressi présents dans ce fichier ne sont pas importés automatiquement.", "is-info", 5000);
      } else if (parsed.warnings.hasPython) {
        showToast("Note : le code Python Regressi présent dans ce fichier n'est pas importé automatiquement.", "is-info", 5000);
      }
      if (parsed.warnings.hasUnitSIConversion) {
        showToast("Note : ce fichier utilisait la conversion automatique des préfixes SI dans Regressi. PhyWeb calcule sur les valeurs affichées dans le tableur.", "is-info", 7000);
      }
    } catch (error) {
      this._restoreSessionSnapshot(snapshot);
      if (error?.isCancelled) throw error;
      throw new Error(`Le fichier RW3 ne peut pas être lu : ${error?.message || error}`);
    }
  }

  /**
   * Charge des données tabulaires depuis une chaîne de texte (TSV, CSV ou espaces).
   * @param {string} data - Les données tabulaires.
   */
  loadData(data) {
    if (typeof data !== 'string' || !data.trim()) {
      return;
    }
    const parsed = parseTabularText(data);
    this.loadTabularRows(parsed.rows);
  }

  /**
   * Charge des données tabulaires depuis une matrice 2D de chaînes normalisées.
   * @param {string[][]} rows
   */
  loadTabularRows(rows) {
    if (this.isLoading) {
      console.warn("Tentative de chargement récursif des données, opération annulée.");
      return;
    }
    this.isLoading = true;

    try {
      if (!Array.isArray(rows) || rows.length === 0) {
        return;
      }

      const numColumns = rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
      if (numColumns === 0) {
        return;
      }

      let headers;
      let units;
      let dataRows;

      const firstRowCells = rows[0];
      const isFirstRowNumeric = isLineNumeric(firstRowCells);

      if (isFirstRowNumeric) {
        headers = Array.from({ length: numColumns }, (_, i) => `Colonne${i + 1}`);
        units = Array(numColumns).fill("");
        dataRows = rows;
      } else {
        const extractedTitles = [];
        const extractedUnits = [];

        for (let i = 0; i < numColumns; i++) {
          const trimmedHeader = String(firstRowCells[i] ?? '').trim();
          if (trimmedHeader === "") {
            extractedTitles.push(`Colonne${i + 1}`);
            extractedUnits.push("");
          } else {
            const parenMatch = trimmedHeader.match(/^(.+?)\s*\(([^()]+)\)$/);
            const bracketMatch = !parenMatch ? trimmedHeader.match(/^(.+?)\s*\[([^\[\]]+)\]$/) : null;
            const slashMatch = (!parenMatch && !bracketMatch) ? trimmedHeader.match(/^(.+?)\s+\/\s+([^\s/][^/]*)$/) : null;
            const unitMatch = parenMatch || bracketMatch || slashMatch;
            if (unitMatch) {
              extractedTitles.push(unitMatch[1].trim());
              extractedUnits.push(sanitizeUnit(unitMatch[2]));
            } else {
              extractedTitles.push(trimmedHeader);
              extractedUnits.push("");
            }
          }
        }

        if (rows.length > 1) {
          const secondRowCells = rows[1];
          const hasExtractedUnits = extractedUnits.some(Boolean);
          const isSecondRowNumeric =
            isLineNumeric(secondRowCells) ||
            (hasExtractedUnits && secondRowCells.some(c => isNumeric(c)));

          if (isSecondRowNumeric) {
            units = extractedUnits;
            dataRows = rows.slice(1);
          } else {
            units = Array.from({ length: numColumns }, (_, i) => {
              const candidate = sanitizeUnit(secondRowCells[i]);
              if (extractedUnits[i]) {
                return candidate && !isNumeric(candidate) ? candidate : extractedUnits[i];
              }
              return candidate || "";
            });
            dataRows = rows.slice(2);
          }
        } else {
          units = extractedUnits;
          dataRows = [];
        }

        const existingSymbols = new Set(Object.keys(this.app.data.parameters));
        headers = extractedTitles.map(h => sanitizeSymbol(h, existingSymbols));
      }

      const curvesData = headers.map(() => []);

      for (const row of dataRows) {
        for (let i = 0; i < headers.length; i++) {
          curvesData[i].push(parseCellValue(row[i]));
        }
      }

      for (let i = 0; i < headers.length; i++) {
        const dataToAdd = curvesData[i];
        const curve = this.app.addCurve(headers[i], units ? units[i] : undefined);

        for (let j = 0; j < dataToAdd.length; j++) {
          curve.push(dataToAdd[j]);
        }
      }

      console.log("data loaded", this.app.data);
      this.app.applyCalculation(this.app.editor.getValue());
      this.app.spreadsheet.focusFirstCell(false);
      this.app.spreadsheet.update();
      this.app.grapher.updateChart();
      this.app.grapher.reorderLegendByVisibility();

      this.app.grapher.chart.xAxis[0].setExtremes(null, null);
      this.app.grapher.chart.yAxis[0].setExtremes(null, null);

      this.app.uiManager.updateCalculationUI();
      this.app.uiManager.updateSortUI();
      this.app.uiManager.updateXAxisSelector();
    } finally {
      this.isLoading = false;
    }
  }
}

export { isNumeric, isLineNumeric, sanitizeSymbol, sanitizeUnit, splitFlexible, isTabularData, updateFormulasReferences, updateFormulaUnit };
