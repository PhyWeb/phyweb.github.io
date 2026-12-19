import { formatNumber } from '../../common/formatter.js';
import { showToast } from '../../common/common.js';
import { parseCellValue } from './data.js';

const FR_NUMBER_FORMAT = new Intl.NumberFormat('fr-FR');

/*----------------------------------------------------------------------------------------------
--------------------------------------------Spreadsheet-----------------------------------------
----------------------------------------------------------------------------------------------*/
class Spreadsheet {
  constructor(data, cb) {
    this.data = data;
    this.cb = cb;
    this.hot;

    // Paramètres de pagination
    this.currentPage = 0;
    this.pageSize = 10000;


    this.formatCache = new Map();
    this.maxFormatCacheSize = 20000;
    this.lastSignificantDigits = null;
  }

  // Retourne le décalage absolu de ligne pour la page courante
  getPageOffset() {
    return (this.currentPage || 0) * (this.pageSize || 0);
  }

  // Convertit un indice relatif (visuel) de ligne en indice absolu de données
  getActualRowIndex(visualRow) {
    return this.getPageOffset() + visualRow;
  }

  // Retourne la hauteur d'en-tête de colonne adaptée (plus haute si au moins une colonne calculée affiche un sous-titre)
  getColumnHeaderHeight() {
    const hasCalculatedCurve = Array.isArray(this.data?.curves)
      && this.data.curves.some((curve) => curve.type === 'calculation');
    return hasCalculatedCurve ? 46 : undefined;
  }

  // Met à jour l'aspect de l'en-tête de colonne (infobulle, curseur et sous-titre "calculée")
  decorateColHeader(col, TH) {
    if (col < 0 || !TH) return;
    const curve = this.data.getCurveByIndex(col);
    if (!curve) return;

    const existingSubtitle = typeof TH.querySelector === 'function'
      ? TH.querySelector('.ht-col-header-subtitle')
      : null;

    if (curve.type === 'calculation') {
      if (TH.style) TH.style.cursor = 'pointer';
      if (typeof TH.setAttribute === 'function') {
        TH.setAttribute('title', 'Grandeur calculée (double-cliquer pour éditer)');
      }
      TH.classList?.add('ht-calculated-col-header');

      if (!existingSubtitle && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const subtitle = document.createElement('span');
        subtitle.className = 'ht-col-header-subtitle';
        subtitle.textContent = 'calculée';
        const headerContainer = (typeof TH.querySelector === 'function' && TH.querySelector('.relative')) || TH;
        headerContainer.appendChild(subtitle);
      }
    } else {
      if (TH.style) TH.style.cursor = 'pointer';
      if (typeof TH.setAttribute === 'function') {
        TH.setAttribute('title', 'Double-cliquer pour éditer');
      }
      TH.classList?.remove('ht-calculated-col-header');
      if (existingSubtitle && typeof existingSubtitle.remove === 'function') {
        existingSubtitle.remove();
      }
    }
  }

  // Calcule la largeur d'une colonne avec précision en utilisant l'API Canvas
  calculateColWidth(index) {
    const headers = this.data.getHeaders();
    if (headers && headers[index]) {
      const text = headers[index];
      
      // On initialise le contexte Canvas une seule fois pour garder des performances optimales
      if (!this.textMeasureContext) {
        const canvas = document.createElement("canvas");
        this.textMeasureContext = canvas.getContext("2d");
        
        // On reproduit la police et la taille (en gras) des en-têtes Handsontable (thème Bulma/Horizon)
        this.textMeasureContext.font = "bold 13px BlinkMacSystemFont, -apple-system, 'Segoe UI', Roboto, sans-serif";
      }
      
      // Mesure la largeur exacte du texte au pixel près
      const textWidth = this.textMeasureContext.measureText(text).width;
      
      // On ajoute un espace fixe pour le padding de la cellule et l'icône de tri (~40px)
      const calculatedWidth = Math.ceil(textWidth) + 40;
      
      // On garde 100px comme largeur minimum absolue
      return Math.max(100, calculatedWidth);
    }
    return 100;
  }

  // Fonction de rendu personnalisé pour formater les nombres avec le nombre de chiffres significatifs actuel
  customCellRenderer(instance, td, row, col, prop, value, cellProperties) {
    const currentSignificantDigits = this.data?.settings?.significantDigits ?? 4;

    // Purge du cache si le nombre de chiffres significatifs a changé
    if (this.lastSignificantDigits !== currentSignificantDigits) {
      this.formatCache.clear();
      this.lastSignificantDigits = currentSignificantDigits;
    }
    const cacheKey = `${value}_${currentSignificantDigits}`;

    let formattedValue;

    if (this.formatCache.has(cacheKey)) {
      formattedValue = this.formatCache.get(cacheKey);
    } else {
      let parsedValue = value;
      if (typeof value === 'string' && value.trim() !== '') {
        parsedValue = parseFloat(value.replace(',', '.'));
      }

      formattedValue = value;
      if (parsedValue !== null && parsedValue !== undefined && !isNaN(parsedValue) && value !== '') {
        formattedValue = formatNumber(parsedValue, currentSignificantDigits);
      }
      // Limite la taille du cache pour éviter une consommation mémoire excessive sur de gros volumes
      if (this.formatCache.size >= this.maxFormatCacheSize) {
        this.formatCache.clear();
      }
      this.formatCache.set(cacheKey, formattedValue);
    }

    const renderer = (typeof Handsontable !== 'undefined' && Handsontable?.renderers?.getRenderer)
      ? Handsontable.renderers.getRenderer('text')
      : null;
    if (renderer) {
      renderer(instance, td, row, col, prop, formattedValue, cellProperties);
    } else if (td) {
      td.textContent = formattedValue;
    }
  }

  addCurve(title, unit, size, fill, line, markers, type){

    let curve = this.data.addCurve(title, unit, size, fill, line, markers, type);

    this.update();

    return curve;
  }

  update(){
    const headers = this.data.getHeaders();
    const currentHeaders = this.hot ? this.hot.getColHeader() : null; 
    
    const headersChanged = !currentHeaders || headers.length !== currentHeaders.length || headers.some((h, i) => h !== currentHeaders[i]);

    let columnsChanged = false;
    if (typeof this.hot?.getSettings === 'function') {
      const currentColumns = this.hot.getSettings()?.columns;
      if (Array.isArray(currentColumns)) {
        columnsChanged = currentColumns.length !== this.data.curves.length || 
          this.data.curves.some((curve, i) => (curve.type === 'calculation') !== Boolean(currentColumns[i]?.readOnly));
      }
    }

    const needsSettingsUpdate = headersChanged || columnsChanged;

    const fullTableData = this.data.getTable();
    const totalRows = fullTableData.length;

    // Recalcul et ajustement de currentPage si le nombre total de pages a diminué (ex: suppression de lignes)
    const totalPages = Math.ceil(totalRows / (this.pageSize || 10000));
    if (this.currentPage >= totalPages && totalPages > 0) {
      this.currentPage = totalPages - 1;
    } else if (totalPages === 0) {
      this.currentPage = 0;
    }

    // Découpage des données (Pagination)
    const startIdx = this.currentPage * this.pageSize;
    const endIdx = Math.min(startIdx + this.pageSize, totalRows);
    const displayData = fullTableData.slice(startIdx, endIdx);
    const isLastPage = totalRows === 0 || endIdx >= totalRows;
    const nextMinSpareRows = isLastPage ? 1 : 0;
    const minSpareRowsChanged = this._currentMinSpareRows !== nextMinSpareRows;
    this._currentMinSpareRows = nextMinSpareRows;

    // Mise à jour de l'UI de pagination et du compteur de lignes
    this.updatePaginationUI(totalRows, startIdx, endIdx);
    this.updateRowCountUI();

    if (this.hot) {
      if (!needsSettingsUpdate && !minSpareRowsChanged) {
        this.hot.loadData(displayData);
      } else if (!needsSettingsUpdate && minSpareRowsChanged) {
        if (typeof this.hot.updateSettings === 'function') {
          this.hot.updateSettings({
            data: displayData,
            minSpareRows: nextMinSpareRows
          });
        } else {
          this.hot.loadData(displayData);
        }
      } else {
        const columnsConfig = this.data.curves.map((curve) => ({ 
          type: 'numeric',
          readOnly: curve.type === 'calculation',
          editor: curve.type === 'calculation' ? false : 'numeric',
          renderer: (instance, td, row, col, prop, value, cellProperties) => 
            this.customCellRenderer(instance, td, row, col, prop, value, cellProperties)
        }));

        this.hot?.updateSettings({
          data: displayData,
          minSpareRows: nextMinSpareRows,
          colHeaders: headers,
          columnHeaderHeight: this.getColumnHeaderHeight(),
          columns: columnsConfig,
          cells: (row, col) => {
            const cellProperties = {};
            const curve = this.data.getCurveByIndex(col);
            if (curve && curve.type === 'calculation') {
              cellProperties.readOnly = true;
              cellProperties.editor = false;
            }
            return cellProperties;
          },
          colWidths: (index) => this.calculateColWidth(index),
          // Fonction dynamique pour calculer le bon numéro de ligne (à cause de la pagination)
          rowHeaders: (index) => {
             return (this.currentPage * this.pageSize) + index + 1;
          },
          autoColumnSize: false,
          autoRowSize: false
        });
      }
    }
  }

  // Compte le nombre de lignes contenant au moins une mesure non vide
  getMeasurementCount() {
    const curves = this.data?.curves;
    if (!Array.isArray(curves) || curves.length === 0) return 0;

    let maxLen = 0;
    for (let i = 0; i < curves.length; i++) {
      if (curves[i].length > maxLen) {
        maxLen = curves[i].length;
      }
    }

    let count = 0;
    for (let row = 0; row < maxLen; row++) {
      for (let col = 0; col < curves.length; col++) {
        const val = curves[col][row];
        if (val !== null && val !== undefined && val !== '') {
          count++;
          break;
        }
      }
    }
    return count;
  }

  // Met à jour le compteur discret de lignes dans la barre d'outils du tableur
  updateRowCountUI(explicitCount = null) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const counterEl = document.getElementById('spreadsheet-row-count');
    if (!counterEl) return;

    const count = explicitCount !== null ? explicitCount : this.getMeasurementCount();
    const formatted = FR_NUMBER_FORMAT.format(count);
    counterEl.textContent = `${formatted} ${count > 1 ? 'lignes' : 'ligne'}`;
  }

  // Met à jour les boutons et le texte
  updatePaginationUI(totalRows) {
    const controls = document.getElementById('pagination-controls');
    const firstBtn = document.getElementById('page-first-button');
    const prevBtn = document.getElementById('page-prev-button');
    const nextBtn = document.getElementById('page-next-button');
    const lastBtn = document.getElementById('page-last-button');
    const pageInput = document.getElementById('page-input');
    const totalLabel = document.getElementById('page-total-label');

    if (!controls) return;

    const totalPages = Math.ceil(totalRows / this.pageSize);

    if (totalRows <= this.pageSize) {
      controls.classList.add('is-hidden');
    } else {
      controls.classList.remove('is-hidden');
      
      pageInput.value = this.currentPage + 1;
      pageInput.max = totalPages;
      totalLabel.textContent = `sur ${totalPages}`;

      // Désactiver au début
      const isFirst = this.currentPage === 0;
      firstBtn.disabled = isFirst;
      prevBtn.disabled = isFirst;

      // Désactiver à la fin
      const isLast = this.currentPage >= totalPages - 1;
      nextBtn.disabled = isLast;
      lastBtn.disabled = isLast;
    }
  }

  handleBeforeChange(changes, source) {
    if (source === "loadData" || source === "updateData") {
      return;
    }

    if (!changes || changes.length === 0) return;

    let hasValidChange = false;
    let invalidClearedCount = 0;
    let lastInvalidValue = '';

    for (let i = 0; i < changes.length; i++) {
      const entry = changes[i];
      if (!entry) continue;

      const [, col, oldVal, newVal] = entry;
      const curve = this.data.getCurveByIndex(col);
      if (!curve || curve.type === 'calculation') {
        changes[i] = null;
        continue;
      }

      const parsed = parseCellValue(newVal);
      const isOldEmpty = oldVal === null || oldVal === undefined || oldVal === '';
      const isNewEmpty = newVal === null || newVal === undefined || (typeof newVal === 'string' && newVal.trim() === '');

      // Annule la modification avant écriture si la cellule vide reçoit une saisie vide/invalide (ex: "abc")
      // afin d'empêcher Handsontable (minSpareRows) d'ajouter une ligne vide supplémentaire.
      if ((parsed === null && isOldEmpty) || oldVal === parsed) {
        changes[i] = null;
        continue;
      }

      if (parsed === null && !isNewEmpty && !isOldEmpty) {
        invalidClearedCount++;
        lastInvalidValue = String(newVal).trim();
      }

      entry[3] = parsed;
      hasValidChange = true;
    }

    if (invalidClearedCount > 0) {
      const msg = invalidClearedCount === 1
        ? `Valeur non numérique ignorée (« ${lastInvalidValue} ») : la cellule a été vidée.`
        : `${invalidClearedCount} valeurs non numériques ont été remplacées par des cellules vides.`;
      showToast(msg, 'is-warning', 3500);
    }

    if (!hasValidChange) {
      return false;
    }
  }

  handleAfterChange(change, source) {
    if (source === "loadData" || source === "updateData") {
      return; // Modification ignorée
    }

    if (!change || change.length === 0) return;

    const pageOffset = this.getPageOffset();
    let hasActualChange = false;

    change.forEach(element => {
      const [visualRow, col, oldVal, newVal] = element;
      const isOldEmpty = oldVal === null || oldVal === undefined || oldVal === '';
      const isNewEmpty = newVal === null || newVal === undefined || newVal === '';
      if (oldVal === newVal || (isOldEmpty && isNewEmpty)) {
        return; // Aucune modification effective (ex: Suppr sur une cellule déjà vide)
      }

      const curve = this.data.getCurveByIndex(col);
      if (!curve || curve.type === 'calculation') {
        return; // Les grandeurs calculées ne sont pas modifiables dans le tableur
      }

      if (visualRow < 0 || visualRow >= this.pageSize) {
        return; // Empêche une ligne vierge ou d'en-tête de modifier une autre page
      }

      const actualRow = pageOffset + visualRow;
      const prevLength = curve.length;
      const prevVal = actualRow < prevLength ? (curve[actualRow] ?? null) : null;

      const parsed = this.data.setValue(col, actualRow, newVal);
      // Si la valeur saisie (ex: "12,5" ou "abc") a été transformée ou nettoyée en null,
      // on met à jour la cellule Handsontable silencieusement ("updateData" est ignoré par handleAfterChange)
      if (newVal !== parsed && !(newVal === '' && parsed === null)) {
        this.hot?.setDataAtCell(visualRow, col, parsed, 'updateData');
      }

      if (curve.length !== prevLength || prevVal !== parsed) {
        hasActualChange = true;
      }
    });

    if (hasActualChange) {
      this.updateRowCountUI();
      if (typeof this.cb === 'function') {
        this.cb(change);
      }
    }
  }

  build(uiManager){
    const onSpreadsheetHeaderDblClick = (colIndex) => {
      const curve = this.data.getCurveByIndex(colIndex);
      if (curve) {
        uiManager.openEditHeaderModal(curve);
      }
    }

    const container = document.querySelector('#table');
    const significantDigits = this.data?.settings?.significantDigits ?? 4;

    const beforeChange = (changes, source) => {
      return this.handleBeforeChange(changes, source);
    };

    const afterChange = (change, source) => {
      this.handleAfterChange(change, source);
    };

    const afterOnCellMouseDown = (event, coords, TD) => {
      if (event.detail === 2 && coords.row === -1) {
        event.stopImmediatePropagation();
        onSpreadsheetHeaderDblClick(coords.col);
      }
    };

    const afterGetColHeader = (col, TH) => {
      this.decorateColHeader(col, TH);
    };
    
    // Initialisation de la pagination
    if (typeof this.currentPage === 'undefined') this.currentPage = 0;
    if (typeof this.pageSize === 'undefined') this.pageSize = 10000;

    // Découpage des données (pagination)
    const fullTableData = this.data.getTable();
    const startIdx = this.currentPage * this.pageSize;
    const endIdx = Math.min(startIdx + this.pageSize, fullTableData.length);
    const displayData = fullTableData.slice(startIdx, endIdx);
    const isLastPage = fullTableData.length === 0 || endIdx >= fullTableData.length;
    this._currentMinSpareRows = isLastPage ? 1 : 0;

    // Création du tableau Handsontable
    const columnsConfig = this.data.curves.map((curve) => ({ 
      type: 'numeric',
      readOnly: curve.type === 'calculation',
      editor: curve.type === 'calculation' ? false : 'numeric',
      renderer: (instance, td, row, col, prop, value, cellProperties) => 
        this.customCellRenderer(instance, td, row, col, prop, value, cellProperties)
    }));

    this.hot = new Handsontable(container, {
      data: displayData, // On ne charge que la première page
      type: 'numeric',
      minSpareRows: this._currentMinSpareRows,
      // On calcule le bon numéro de ligne
      rowHeaders: (index) => {
        return (this.currentPage * this.pageSize) + index + 1;
      },
      colHeaders: this.data.getHeaders(),
      columnHeaderHeight: this.getColumnHeaderHeight(),
      columns: columnsConfig,
      cells: (row, col) => {
        const cellProperties = {};
        const curve = this.data.getCurveByIndex(col);
        if (curve && curve.type === 'calculation') {
          cellProperties.readOnly = true;
          cellProperties.editor = false;
        }
        return cellProperties;
      },
      afterOnCellMouseDown: afterOnCellMouseDown,
      afterGetColHeader: afterGetColHeader,
      autoColumnSize: false,
      autoRowSize: false,
      rowHeaderWidth: 80,
      colWidths: (index) => this.calculateColWidth(index),
      manualColumnResize: true,
      height: 500,
      autoWrapRow: true,
      autoWrapCol: true,
      beforeChange: beforeChange,
      afterChange: afterChange,
      outsideClickDeselects: false,
      licenseKey: 'non-commercial-and-evaluation', 
    });

    this.updateRowCountUI();
  }

  clear() {
    this.currentPage = 0;
    this._currentMinSpareRows = 1;
    // Vide les données et réinitialise les en-têtes/colonnes
    this.hot?.updateSettings({
      data: [],
      minSpareRows: 1,
      colHeaders: true,
      columnHeaderHeight: undefined,
      columns: null
    });

    this.formatCache.clear();
    if (typeof this.updatePaginationUI === 'function') {
      this.updatePaginationUI(0, 0, 0);
    }
    this.updateRowCountUI(0);
  }

  focusFirstCell(editMode = false) {
    if (!this.hot) return;

    // On s'abonne au prochain rendu naturel du tableau
    this.hot.addHookOnce('afterRender', () => {
      
      // Diffère l'activation du focus pour garantir la fin du cycle de rendu
      setTimeout(() => {
        // On vérifie que le tableau n'a pas été détruit entre temps
        if (this.hot && this.hot.countRows() > 0 && this.hot.countCols() > 0) {
          
          this.hot.selectCell(0, 0);

          if (editMode) {
            const activeEditor = this.hot.getActiveEditor();
            if (activeEditor) {
              if (typeof activeEditor.enableFullEditMode === 'function') {
                activeEditor.enableFullEditMode();
              }
              activeEditor.beginEditing();
            }
          }
        }
      }, 0);
      
    });
  }
}

export {Spreadsheet};
