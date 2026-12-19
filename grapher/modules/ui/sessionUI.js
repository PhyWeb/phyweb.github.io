import { alertModal, showToast, NavigationManager, FileDropManager, isTypingElement, escapeHtml } from '../../../common/common.js';
import { DEFAULT_SETTINGS, saveSettings, clearSavedSettings } from '../settingsManager.js';
import { syncModelsForAngleUnit } from './calculationUI.js';

const $ = (selector) => document.querySelector(selector);

// Seuil au-delà duquel le chargement synchrone (.pw, .csv, .rw3) peut bloquer sensiblement un PC modeste
export const LARGE_FILE_SPINNER_THRESHOLD_BYTES = 150 * 1024;

function waitForNextPaint() {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export default class SessionUI {
  constructor(ui) {
    this.ui = ui;
  }

  /**
   * Bascule l'affichage entre les boutons d'action et un spinner
   * dans la modale "Nouveau fichier".
   * @param {boolean} isLoading
   */
  setModalLoading(isLoading) {
    const buttons = document.getElementById('new-file-buttons');
    const spinner = document.getElementById('new-file-spinner');
    const modalTitle = document.querySelector('#new-file-modal .modal-card-title');

    if (isLoading) {
      modalTitle.textContent = "Chargement en cours...";
      buttons.classList.add('is-hidden');
      spinner.classList.remove('is-hidden');
    } else {
      modalTitle.textContent = "Créer ou importer une session";
      buttons.classList.remove('is-hidden');
      spinner.classList.add('is-hidden');
    }
  }

  /**
   * Initialise la navbar avec les boutons et leurs événements.
   */
  initNavbar() {
    const computeCurrentHash = () => {
      const curves = (this.ui.data?.curves || []).map(curve => ({
        title: curve.title,
        unit: curve.unit,
        color: curve.color,
        line: curve.line,
        markers: curve.markers,
        lineWidth: curve.lineWidth,
        lineStyle: curve.lineStyle,
        markerSymbol: curve.markerSymbol,
        markerRadius: curve.markerRadius,
        type: curve.type,
        values: Array.from(curve)
      }));
      const annotations = this.ui.data?.annotations || [];
      const parameters = this.ui.data?.parameters || {};
      const models = (this.ui.data?.models || []).map(m => ({
        id: m.id,
        type: m.type,
        ...(m.type === 'custom' && m.customExpression ? { customExpression: m.customExpression } : {}),
        x: m.x?.title,
        y: m.y?.title,
        visible: m.visible,
        color: m.color,
        lineWidth: m.lineWidth,
        lineStyle: m.lineStyle,
        minX: m.minX,
        maxX: m.maxX,
        parameters: m.parameters,
        rmse: m.rmse,
        rSquared: m.rSquared
      }));
      const script = typeof this.ui.editor?.getValue === 'function' ? this.ui.editor.getValue() : '';
      const xCurve = this.ui.grapher?.currentXCurve ?? null;
      const yCurves = Array.isArray(this.ui.grapher?.chart?.series)
        ? this.ui.grapher.chart.series
            .filter(s => !s.options?.id?.startsWith('model-') && s.visible !== false)
            .map(s => s.name)
            .sort()
        : [];

      let zoom = null;
      if (
        this.ui.grapher?.hasUserZoom &&
        typeof this.ui.grapher?.chart?.xAxis?.[0]?.getExtremes === 'function' &&
        typeof this.ui.grapher?.chart?.yAxis?.[0]?.getExtremes === 'function'
      ) {
        const xEx = this.ui.grapher.chart.xAxis[0].getExtremes();
        const yEx = this.ui.grapher.chart.yAxis[0].getExtremes();
        zoom = {
          xUserMin: xEx.userMin ?? null,
          xUserMax: xEx.userMax ?? null,
          yUserMin: yEx.userMin ?? null,
          yUserMax: yEx.userMax ?? null
        };
      }

      const lastSortVariable = this.ui.data?.lastSortVariable ?? null;
      const lastSortDirection = this.ui.data?.lastSortDirection === 'desc' ? 'desc' : 'asc';
      const orthonormal = Boolean(this.ui.grapher?.orthonormal);
      const angleUnit = this.ui.calculation?.angleUnit === 'deg' ? 'deg' : 'rad';

      return JSON.stringify({
        curves,
        annotations,
        parameters,
        models,
        script,
        angleUnit,
        xCurve,
        yCurves,
        zoom,
        orthonormal,
        lastSortVariable,
        lastSortDirection
      });
    };

    let lastSavedHash = null;
    this.ui.markAsSaved = () => {
      lastSavedHash = computeCurrentHash();
    };

    this.ui.resetSavedState = () => {
      lastSavedHash = null;
    };

    // Définit la condition pour vérifier la présence de données
    const hasUnsavedData = () => {
      const curvesEmpty = !this.ui.data?.curves || this.ui.data.curves.length === 0;
      const annotationsEmpty = !this.ui.data?.annotations || this.ui.data.annotations.length === 0;
      const modelsEmpty = !this.ui.data?.models || this.ui.data.models.length === 0;
      const scriptEmpty = !this.ui.editor?.getValue || this.ui.editor.getValue().trim() === '';

      if (curvesEmpty && annotationsEmpty && modelsEmpty && scriptEmpty) {
        return false;
      }
      return lastSavedHash !== computeCurrentHash();
    };
    this.ui.hasUnsavedData = hasUnsavedData;
    this.ui.navManager = new NavigationManager(hasUnsavedData);

    this.ui.navManager.addLink($('#navbar-brand-home-button'), '../index.html');
    this.ui.navManager.addLink($('#navbar-home-button'), '../index.html');
    this.ui.navManager.addLink($('#navbar-audio-button'), '../audio/index.html');
    this.ui.navManager.addLink($('#navbar-tracker-button'), '../tracker/index.html');

    $("#tableur-tab").addEventListener("click", () => {
      $("#tableur-tab").classList.add("is-active");
      $("#grapheur-tab").classList.remove("is-active");
      $("#calculs-tab").classList.remove("is-active");

      $("#tableur-panel").classList.remove("is-hidden");
      $("#grapheur-panel").classList.add("is-hidden");
      $("#calculs-panel").classList.add("is-hidden");

      // Redimensionne le tableau pour qu'il s'affiche correctement
      let newHeight = $("#table-container").offsetHeight;
      this.ui.spreadsheet.hot.updateSettings({ height: newHeight });

      this.ui.updateSortUI();

      // On coupe les outils et le zoom en quittant le grapheur
      this.ui.clearActiveTool();
      if (this.ui.isZoomEnabled) this.ui.resetZoomUI();
    });

    $("#grapheur-tab").addEventListener("click", () => {
      $("#tableur-tab").classList.remove("is-active");
      $("#grapheur-tab").classList.add("is-active");
      $("#calculs-tab").classList.remove("is-active");

      $("#tableur-panel").classList.add("is-hidden");
      $("#grapheur-panel").classList.remove("is-hidden");
      $("#calculs-panel").classList.add("is-hidden");

      // Désélectionne toute cellule sélectionnée dans le tableur
      if (this.ui.spreadsheet && this.ui.spreadsheet.hot) {
        this.ui.spreadsheet.hot.deselectCell();
      }

      // Met à jour la taille réelle du graphe et ajuste le zoom auto si les bornes ont été calculées panneau masqué
      if (this.ui.grapher?.chart) {
        this.ui.grapher.chart.reflow?.();
        this.ui.grapher.refreshAutoZoomIfNeeded?.();
      }
    });

    $("#calculs-tab").addEventListener("click", () => {
      $("#tableur-tab").classList.remove("is-active");
      $("#grapheur-tab").classList.remove("is-active");
      $("#calculs-tab").classList.add("is-active");

      $("#tableur-panel").classList.add("is-hidden");
      $("#grapheur-panel").classList.add("is-hidden");
      $("#calculs-panel").classList.remove("is-hidden");

      // Désélectionne toute cellule sélectionnée dans le tableur
      if (this.ui.spreadsheet && this.ui.spreadsheet.hot) {
        this.ui.spreadsheet.hot.deselectCell();
      }

      // On coupe les outils et le zoom en quittant le grapheur
      this.ui.clearActiveTool();
      if (this.ui.isZoomEnabled) this.ui.resetZoomUI();
    });
  }

  /**
   * Affiche la navigation par onglets et le panneau par défaut (Tableur).
   * Cette méthode est appelée lors de la création ou du chargement d'une session.
   */
  showTabsAndPanels() {
    const tabsContainer = document.querySelector('#nav-tabs').parentElement;
    const tableurPanel = document.getElementById('tableur-panel');
    const grapheurPanel = document.getElementById('grapheur-panel');
    const calculsPanel = document.getElementById('calculs-panel');
    const emptyStateContainer = document.getElementById('empty-state-container');

    emptyStateContainer.classList.add('is-hidden');
    tabsContainer.classList.remove('is-hidden');

    tableurPanel.classList.remove('is-hidden');
    grapheurPanel.classList.add('is-hidden');
    calculsPanel.classList.add('is-hidden');

    document.getElementById('tableur-tab').classList.add('is-active');
    document.getElementById('grapheur-tab').classList.remove('is-active');
    document.getElementById('calculs-tab').classList.remove('is-active');

    document.getElementById('tableur-tab').click();
  }

  /**
   * Ferme #new-file-modal si elle n'était pas déjà ouverte avant l'opération de chargement.
   * @param {Element|null} newFileModal
   * @param {boolean} wasOpen
   */
  _closeNewFileModalIfOpened(newFileModal, wasOpen) {
    if (!wasOpen && newFileModal) {
      this.ui.common?.modalManager?.closeModal?.(newFileModal);
      newFileModal.classList?.remove?.('is-active');
    }
  }

  /**
   * Charge un fichier après confirmation éventuelle et restaure #new-file-modal en cas d'erreur si elle était fermée.
   * N'affiche le spinner que si le fichier est volumineux (ou de taille inconnue lorsque la modale/le spinner est demandé)
   * afin d'éviter un flash visuel sur les petits fichiers tout en donnant un retour immédiat sur PC modeste.
   * @param {File} file
   * @param {{ showModalSpinner?: boolean, logLabel?: string }} [options]
   */
  loadFileWithFeedback(file, { showModalSpinner = false, logLabel = "Échec du chargement du fichier:" } = {}) {
    if (!file) return;

    return this.ui.navManager.confirmAction(async () => {
      const newFileModal = $("#new-file-modal");
      const wasNewFileModalOpen = Boolean(newFileModal?.classList?.contains?.('is-active'));
      const hasKnownSize = Number.isFinite(file?.size);
      const isLargeFile = hasKnownSize && file.size >= LARGE_FILE_SPINNER_THRESHOLD_BYTES;
      const shouldDisplaySpinner = isLargeFile || (!hasKnownSize && (showModalSpinner || wasNewFileModalOpen));
      const shouldOpenModal = Boolean(newFileModal) && !wasNewFileModalOpen && shouldDisplaySpinner;

      if (shouldDisplaySpinner) {
        this.ui.setModalLoading(true);
        if (shouldOpenModal) {
          newFileModal.classList.add('is-active');
        }
        await waitForNextPaint();
      }

      try {
        await this.ui.app.ioManager.loadFile(file);
        this.ui.showTabsAndPanels();
        this.ui.common.modalManager.closeAllModals();
        await new Promise(resolve => setTimeout(resolve, 50));
        this.ui.markAsSaved();
      } catch (error) {
        if (error?.isCancelled) {
          this.ui._closeNewFileModalIfOpened(newFileModal, wasNewFileModalOpen);
          return;
        }
        console.error(logLabel, error);
        this.ui._closeNewFileModalIfOpened(newFileModal, wasNewFileModalOpen);
        alertModal({
          type: 'warning',
          title: 'Erreur de chargement',
          body: escapeHtml(error?.message || 'Erreur inconnue.'),
          confirm: 'OK'
        });
      } finally {
        if (shouldDisplaySpinner) {
          this.ui.setModalLoading(false);
        }
      }
    });
  }

  /**
   * Importe des données .pw transmises au démarrage (transfert inter-applications ou ouverture de fichier).
   * Si la fenêtre Grapher contient déjà des données non sauvegardées (ex. ouverture .pw via PWA launchQueue),
   * demande confirmation via navManager.confirmAction avant d'écraser la session.
   * @param {string} importedPW
   * @param {{ markAsSaved?: boolean, fileName?: string }} [options]
   * @returns {Promise<void>}
   */
  async loadStartupPW(importedPW, { markAsSaved = false, fileName = '' } = {}) {
    const runLoad = async () => {
      const newFileModal = $('#new-file-modal');
      const emptyStateContainer = $('#empty-state-container');
      const wasNewFileModalOpen = Boolean(newFileModal?.classList?.contains?.('is-active'));
      const wasEmptyStateHidden = Boolean(emptyStateContainer?.classList?.contains?.('is-hidden'));

      emptyStateContainer?.classList?.add('is-hidden');
      newFileModal?.classList?.add('is-active');
      this.ui.setModalLoading(true);

      console.log("Données importées depuis une autre application.");

      await waitForNextPaint();

      try {
        await this.ui.app.ioManager.loadPWFromString(importedPW);

        this.ui.showTabsAndPanels();
        this.ui.common.modalManager.closeAllModals();
        if (markAsSaved) {
          this.ui.markAsSaved();
        } else {
          this.ui.resetSavedState?.();
        }
        showToast("Données importées avec succès !", "is-success");
      } catch (e) {
        console.error("Échec du chargement des données inter-applications:", e);
        this.ui._closeNewFileModalIfOpened(newFileModal, wasNewFileModalOpen);
        if (!wasEmptyStateHidden && emptyStateContainer) {
          emptyStateContainer.classList.remove('is-hidden');
        }
        showToast(`Erreur lors du chargement des données : ${e.message}`, "is-danger");
      } finally {
        this.ui.setModalLoading(false);
      }
    };

    const navManager = this.ui.navManager;
    if (navManager && typeof navManager.confirmAction === 'function' && navManager.hasDataCallback?.()) {
      const safeFileName = String(fileName || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      navManager.confirmAction(() => runLoad(), {
        title: safeFileName ? `Ouvrir « ${safeFileName} »` : "Ouvrir des données",
        body: "L'ouverture de ces données remplacera la session actuelle. Les données non sauvegardées seront perdues.",
        confirmLabel: "Ouvrir"
      });
      return;
    }

    return runLoad();
  }

  /**
   * Initialise les modales liées aux fichiers (nouveau, ouvrir, coller, etc.)
   * et gère les événements associés.
   */
  initFileModals() {
    $("#file-input").addEventListener('change', (event) => {
      const file = event.target.files[0];
      if (!file) return;

      return this.ui.loadFileWithFeedback(file);
    });

    $("#file-input").addEventListener("click", () => {
      $("#file-input").value = null;
    });

    $("#paste-button").addEventListener('click', () => {
      this.ui.navManager.confirmAction(async () => {
        this.ui.setModalLoading(true);
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            throw new Error("Accès direct au presse-papiers indisponible dans ce navigateur. Utilisez Ctrl+V (ou Cmd+V) directement sur cette fenêtre.");
          }
          let text;
          try {
            text = await navigator.clipboard.readText();
          } catch (clipErr) {
            if (clipErr?.name === 'NotAllowedError' || clipErr?.name === 'SecurityError') {
              throw new Error("Accès au presse-papiers refusé par le navigateur. Utilisez Ctrl+V (ou Cmd+V) directement sur cette fenêtre.");
            }
            throw clipErr;
          }
          await this.ui.app.ioManager.loadClipboard(text);
          this.ui.showTabsAndPanels();
          this.ui.common.modalManager.closeAllModals();
          showToast("Données collées depuis le presse-papier !", "is-success");
        } catch (error) {
          showToast(`Erreur de collage : ${error.message}`, "is-warning", 5500);
        } finally {
          this.ui.setModalLoading(false);
        }
      });
    });

    // Permet de coller directement avec Ctrl+V / Cmd+V sur l'écran d'accueil ou la modale d'ouverture
    // (fonctionne partout, y compris Firefox et intranets HTTP sans permission navigator.clipboard.readText)
    document.addEventListener('paste', (event) => {
      if (isTypingElement(event.target) || isTypingElement(document.activeElement)) {
        return;
      }
      const emptyState = document.getElementById('empty-state-container');
      const newFileModal = document.getElementById('new-file-modal');
      const isEmptyVisible = Boolean(emptyState && !emptyState.classList.contains('is-hidden'));
      const isNewFileModalOpen = Boolean(newFileModal && newFileModal.classList.contains('is-active'));
      if (!isEmptyVisible && !isNewFileModalOpen) {
        return;
      }

      const text = event.clipboardData?.getData?.('text/plain');
      if (!text) return;

      event.preventDefault();
      this.ui.navManager.confirmAction(async () => {
        try {
          await this.ui.app.ioManager.loadClipboard(text);
          this.ui.showTabsAndPanels();
          this.ui.common.modalManager.closeAllModals();
          showToast("Données collées depuis le presse-papier !", "is-success");
        } catch (error) {
          showToast(`Erreur de collage : ${error.message}`, "is-warning", 5500);
        }
      });
    });

    $("#new-file-open-modal-button").addEventListener("click", () => {
      $("#new-file-modal").classList.add('is-active');
    });

    this.ui.fileDropManager = new FileDropManager(document.body, (file) => {
      if (!file) return;

      return this.ui.loadFileWithFeedback(file, {
        showModalSpinner: true,
        logLabel: "Échec du chargement du fichier par Drag&Drop:"
      });
    });
  }

  /**
   * Initialise les cartes d'action de l'état vide au démarrage.
   */
  initEmptyState() {
    const newFileCardBtn = document.getElementById('empty-state-new-file-btn');
    const openFileCardBtn = document.getElementById('empty-state-open-file-btn');
    const pasteCardBtn = document.getElementById('empty-state-paste-btn');

    newFileCardBtn?.addEventListener('click', () => {
      document.getElementById('new-file-button')?.click();
    });

    openFileCardBtn?.addEventListener('click', () => {
      document.getElementById('file-input')?.click();
    });

    pasteCardBtn?.addEventListener('click', () => {
      document.getElementById('paste-button')?.click();
    });
  }

  /**
   * Initialise la modale des paramètres et gère les événements associés.
   */
  initSettingsModal() {
    const settingsModal = document.getElementById('settings-modal');
    const saveButton = document.getElementById('settings-save-button');
    const resetButton = document.getElementById('settings-reset-button');
    const savePermanentlySwitch = document.getElementById('save-settings-permanently-switch');

    document.getElementById('settings-button').addEventListener('click', () => {
      this.ui.loadSettingsIntoModalUI(this.ui.readCurrentAppSettings());
      settingsModal.classList.add('is-active');
    });

    saveButton.addEventListener('click', () => {
      const newSettings = this.ui.readSettingsFromModal();
      this.ui.applySettingsToApp(newSettings);

      if (savePermanentlySwitch.checked) {
        saveSettings(newSettings);
        showToast("Réglages mémorisés.", "is-success", 2500);
      } else {
        showToast("Paramètres appliqués.", "is-info", 2500);
      }

      settingsModal.classList.remove('is-active');
    });

    resetButton.addEventListener('click', () => {
      alertModal({
        type: 'warning',
        title: 'Restaurer les paramètres par défaut',
        body: 'Êtes-vous sûr de vouloir continuer ? Vos réglages personnalisés seront supprimés.',
        confirm: {
          label: 'Oui, restaurer',
          type: 'warning',
          cb: () => {
            clearSavedSettings();
            const defaults = { ...DEFAULT_SETTINGS };
            this.ui.loadSettingsIntoModalUI(defaults);
            this.ui.applySettingsToApp(defaults);
            showToast("Paramètres par défaut restaurés.", "is-info", 2500);
          }
        },
        cancel: 'Annuler'
      });
    });

    const highlightZeroAxesSwitch = document.getElementById('highlight-zero-axes-switch');
    highlightZeroAxesSwitch?.addEventListener('change', () => {
      this._syncZeroAxesSubOptionUI();
    });

    const settingsTabs = document.querySelectorAll('#settings-tabs li');
    const settingsTabContents = document.querySelectorAll('.settings-panel-content');

    settingsTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const targetPanelId = tab.dataset.tab;

        settingsTabs.forEach(t => {
          t.classList.remove('is-active');
          t.querySelector?.('a')?.setAttribute?.('aria-selected', 'false');
        });
        settingsTabContents.forEach(p => p.classList.add('is-hidden'));
        tab.classList.add('is-active');
        tab.querySelector?.('a')?.setAttribute?.('aria-selected', 'true');

        const targetPanel = document.getElementById(targetPanelId);
        if (targetPanel) {
          targetPanel.classList.remove('is-hidden');
        }
      });
    });
  }

  /**
   * Synchronise l'état activé/désactivé de la sous-option des flèches sur les axes à zéro.
   */
  _syncZeroAxesSubOptionUI() {
    const highlightSwitch = document.getElementById('highlight-zero-axes-switch');
    const arrowsSwitch = document.getElementById('arrows-on-zero-axes-switch');
    const arrowsRow = document.getElementById('arrows-on-zero-axes-row');
    const enabled = Boolean(highlightSwitch?.checked);
    if (arrowsSwitch) {
      arrowsSwitch.disabled = !enabled;
    }
    if (arrowsRow?.classList) {
      arrowsRow.classList.toggle('is-disabled', !enabled);
    }
    arrowsRow?.setAttribute?.('aria-disabled', String(!enabled));
  }

  /**
   * Lit l'état actuel des paramètres de l'app.
   * @returns {object}
   */
  readCurrentAppSettings() {
    return {
      significantDigits: this.ui.data?.settings?.significantDigits ?? 4,
      grapherGrid: this.ui.grapher.grid,
      minorGrid: this.ui.grapher.minorGrid,
      highlightZeroAxes: this.ui.grapher.highlightZeroAxes,
      arrowsOnZeroAxes: this.ui.grapher.arrowsOnZeroAxes ?? true,
      disableScientificNotation: this.ui.grapher.disableScientificNotation,
      includeOriginOnAutoZoom: this.ui.grapher.includeOriginOnAutoZoom,
      derivatePoints: this.ui.calculation.derivatePoints,
      derivateEdges: this.ui.calculation.derivateEdges,
      angleUnit: this.ui.calculation.angleUnit === 'deg' ? 'deg' : 'rad',
    };
  }

  /**
   * Charge un objet de paramètres dans l'UI de la modale.
   * @param {object} settings
   */
  loadSettingsIntoModalUI(settings) {
    $('#significant-digits-select').value = settings?.significantDigits ?? 4;
    $('#graph-grid-switch').checked = settings.grapherGrid;
    $('#graph-grid-minor-switch').checked = settings.minorGrid ?? true;
    $('#highlight-zero-axes-switch').checked = settings.highlightZeroAxes ?? true;
    const arrowsOnZeroSwitch = $('#arrows-on-zero-axes-switch');
    if (arrowsOnZeroSwitch) {
      arrowsOnZeroSwitch.checked = settings.arrowsOnZeroAxes ?? true;
    }
    this._syncZeroAxesSubOptionUI();
    $('#graph-disable-scientific-switch').checked = settings.disableScientificNotation || false;
    $('#include-origin-switch').checked = settings.includeOriginOnAutoZoom;
    $('#derivative-points-select').value = settings.derivatePoints;
    $('#derivate-edges-switch').checked = settings.derivateEdges;
    const angleUnitSelect = $('#angle-unit-select');
    if (angleUnitSelect) {
      angleUnitSelect.value = settings?.angleUnit === 'deg' ? 'deg' : 'rad';
    }

    $('#save-settings-permanently-switch').checked = false;
  }

  /**
   * Lit les valeurs des champs de la modale et retourne un objet.
   * @returns {object}
   */
  readSettingsFromModal() {
    const angleUnitSelect = document.getElementById('angle-unit-select');
    const arrowsOnZeroSwitch = document.getElementById('arrows-on-zero-axes-switch');
    return {
      significantDigits: parseInt(document.getElementById('significant-digits-select').value) || 4,
      grapherGrid: document.getElementById('graph-grid-switch').checked,
      minorGrid: document.getElementById('graph-grid-minor-switch').checked,
      highlightZeroAxes: document.getElementById('highlight-zero-axes-switch').checked,
      arrowsOnZeroAxes: arrowsOnZeroSwitch ? arrowsOnZeroSwitch.checked : true,
      disableScientificNotation: document.getElementById('graph-disable-scientific-switch').checked,
      includeOriginOnAutoZoom: document.getElementById('include-origin-switch').checked,
      derivatePoints: parseInt(document.getElementById('derivative-points-select').value),
      derivateEdges: document.getElementById('derivate-edges-switch').checked,
      angleUnit: angleUnitSelect?.value === 'deg' ? 'deg' : 'rad',
    };
  }

  /**
   * Applique un objet de paramètres aux différents modules de l'app.
   * @param {object} settings
   */
  applySettingsToApp(settings) {
    if (this.ui.data.settings.significantDigits !== settings.significantDigits) {
      this.ui.data.settings.significantDigits = settings.significantDigits;
      this.ui.spreadsheet.update();

      this.ui.data.models.forEach(model => this.ui.updateModelPanel(model));
      this.ui.updateCalculationUI();
      this.ui.grapher.chart.redraw();
    }

    if (this.ui.grapher.grid !== settings.grapherGrid) {
      this.ui.grapher.setGridVisibility(settings.grapherGrid);
    }
    if (this.ui.grapher.minorGrid !== settings.minorGrid) {
      this.ui.grapher.setMinorGridVisibility(settings.minorGrid);
    }

    if (this.ui.grapher.highlightZeroAxes !== settings.highlightZeroAxes) {
      this.ui.grapher.setHighlightZeroAxes(settings.highlightZeroAxes);
    }

    if (typeof settings.arrowsOnZeroAxes === 'boolean' && this.ui.grapher.arrowsOnZeroAxes !== settings.arrowsOnZeroAxes) {
      this.ui.grapher.setArrowsOnZeroAxes?.(settings.arrowsOnZeroAxes);
    }

    if (this.ui.grapher.disableScientificNotation !== settings.disableScientificNotation) {
      this.ui.grapher.setDisableScientificNotation(settings.disableScientificNotation);
    }

    if (this.ui.grapher.includeOriginOnAutoZoom !== settings.includeOriginOnAutoZoom) {
      this.ui.grapher.setIncludeOriginOnAutoZoom(settings.includeOriginOnAutoZoom);
    }

    let calcSettingsChanged = false;

    if (this.ui.calculation.derivatePoints !== settings.derivatePoints) {
      this.ui.calculation.derivatePoints = settings.derivatePoints;
      calcSettingsChanged = true;
    }

    if (this.ui.calculation.derivateEdges !== settings.derivateEdges) {
      this.ui.calculation.derivateEdges = settings.derivateEdges;
      calcSettingsChanged = true;
    }

    const currentAngleUnit = this.ui.calculation.angleUnit === 'deg' ? 'deg' : 'rad';
    const nextAngleUnit = settings.angleUnit === 'deg' ? 'deg' : 'rad';
    let angleUnitChanged = false;
    if (currentAngleUnit !== nextAngleUnit) {
      this.ui.calculation.angleUnit = nextAngleUnit;
      if (this.ui.data?.settings) {
        this.ui.data.settings.angleUnit = nextAngleUnit;
      }
      syncModelsForAngleUnit(this.ui.data?.models);
      calcSettingsChanged = true;
      angleUnitChanged = true;
    }

    if (angleUnitChanged) {
      this.ui.calculationUI?.updateAngleUnitUI?.();
    }

    if (calcSettingsChanged) {
      this.ui.app.applyCalculation(this.ui.editor.getValue());
    }
  }

  /**
   * Initialise la modale de sauvegarde et gère les événements associés.
   */
  initSaveModal() {
    const fileNameInput = $("#file-name-input");
    const fileExtensionLabel = $("#file-extension-label");
    let selectedFormat = 'pw';

    $("#save-button").addEventListener("click", () => {
      const emptyStateContainer = document.getElementById('empty-state-container');
      const isEmptyState = emptyStateContainer && !emptyStateContainer.classList.contains('is-hidden');
      const hasNoData = (!this.ui.data?.curves || this.ui.data.curves.length === 0) &&
                        (!this.ui.editor?.getValue || this.ui.editor.getValue().trim() === '');

      if (isEmptyState || hasNoData) {
        showToast("Aucune donnée à sauvegarder.", "is-warning");
        return;
      }
      fileNameInput.value = "session";
      if (fileExtensionLabel) fileExtensionLabel.textContent = `.${selectedFormat}`;
      this.ui.common.modalManager.openModal($("#download-modal"));
    });

    function updateFormatSelection(newFormat) {
      selectedFormat = newFormat;

      $("#pw-button").classList.toggle("is-link", newFormat === 'pw');
      $("#csv-button").classList.toggle("is-link", newFormat === 'csv');
      $("#rw3-button").classList.toggle("is-link", newFormat === 'rw3');

      const warningElement = $('#save-format-warning');
      if (newFormat === 'csv') {
        warningElement.innerHTML = "Le format CSV exporte uniquement les données numériques du tableur. Les formules, paramètres, modèles et annotations ne sont pas conservés.";
      } else if (newFormat === 'rw3') {
        warningElement.innerHTML = "Le format RW3 exporte uniquement les données numériques du tableur et le graphique affiché. Les formules, modèles et annotations ne sont pas conservés.";
      } else {
        warningElement.innerHTML = "";
      }

      if (fileExtensionLabel) fileExtensionLabel.textContent = `.${newFormat}`;
      $("#csv-options")?.classList.toggle("is-hidden", newFormat !== 'csv');
    }

    $("#pw-button").addEventListener("click", () => updateFormatSelection('pw'));
    $("#csv-button").addEventListener("click", () => updateFormatSelection('csv'));
    $("#rw3-button").addEventListener("click", () => updateFormatSelection('rw3'));

    $("#csv-format-select")?.addEventListener("change", (event) => {
      const unitSelect = $("#csv-unit-format-select");
      if (!unitSelect) return;
      unitSelect.value = event.target.value === 'standard' ? 'none' : 'parentheses';
    });

    fileNameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        $("#download-file-button").click();
      }
    });

    $("#download-file-button").addEventListener("click", () => {
      const rawBaseName = (fileNameInput.value || "session").trim();
      const extStripRegex = new RegExp(`\\.${selectedFormat}$`, 'i');
      const baseName = rawBaseName.replace(extStripRegex, '') || "session";
      const fileName = `${baseName}.${selectedFormat}`;
      const csvOptions = selectedFormat === 'csv'
        ? {
            unitFormat: $("#csv-unit-format-select")?.value || 'parentheses',
            profile: $("#csv-format-select")?.value || 'excel-fr'
          }
        : {};

      this.ui.app.ioManager.saveFile(fileName, selectedFormat, csvOptions);
      if (selectedFormat === 'pw') {
        this.ui.markAsSaved();
      }
      this.ui.common.modalManager.closeAllModals();
    });
  }

  /**
   * Ouvre la modale de sélection de page pour un fichier Regressi (.rw3) multi-pages.
   * @param {Array<{ index: number, comment: string, rowCount: number, constSummary: string[] }>} pages
   * @param {string} [fileName='']
   * @returns {Promise<number|null>} Index de la page sélectionnée, ou null si annulé.
   */
  promptRW3PageSelection(pages, fileName = '') {
    const modal = $('#rw3-page-modal');
    const listContainer = $('#rw3-page-list');
    const confirmBtn = $('#rw3-page-confirm-button');
    const cancelBtn = $('#rw3-page-cancel-button');
    const closeBtn = $('#rw3-page-close-button');
    const descEl = $('#rw3-page-modal-description');

    // Repli en environnement sans DOM complet (ex: tests unitaires)
    if (!modal || !listContainer || !confirmBtn) {
      return Promise.resolve(0);
    }

    if (descEl) {
      const label = fileName ? `Le fichier « ${fileName} »` : 'Ce fichier Regressi';
      descEl.textContent = `${label} contient ${pages.length} pages de mesures. Sélectionnez celle que vous souhaitez ouvrir dans PhyWeb :`;
    }

    listContainer.innerHTML = '';
    let selectedIndex = 0;

    pages.forEach((page, idx) => {
      const labelEl = document.createElement('label');
      labelEl.className = 'box is-flex is-align-items-center mb-2 p-3';
      labelEl.style.cursor = 'pointer';

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'rw3-page-choice';
      radio.value = String(idx);
      radio.checked = idx === 0;
      radio.className = 'mr-3';
      radio.addEventListener('change', () => {
        selectedIndex = idx;
      });

      const infoDiv = document.createElement('div');
      infoDiv.className = 'is-flex-grow-1';

      const titleLine = document.createElement('div');
      titleLine.className = 'has-text-weight-semibold';
      const commentPart = page.comment ? ` - ${page.comment}` : '';
      titleLine.textContent = `Page ${idx + 1}${commentPart}`;

      const metaLine = document.createElement('div');
      metaLine.className = 'is-size-7 has-text-grey';
      const pointsText = `${page.rowCount} point${page.rowCount > 1 ? 's' : ''}`;
      const constText = page.constSummary?.length ? ` · ${page.constSummary.join(', ')}` : '';
      metaLine.textContent = `${pointsText}${constText}`;

      infoDiv.appendChild(titleLine);
      infoDiv.appendChild(metaLine);
      labelEl.appendChild(radio);
      labelEl.appendChild(infoDiv);
      listContainer.appendChild(labelEl);
    });

    // Masque temporairement le spinner de #new-file-modal pendant le choix
    this.ui.setModalLoading(false);
    const modalManager = this.ui.common?.modalManager;
    if (typeof modalManager?.openModal === 'function') {
      modalManager.openModal(modal);
    } else {
      modal.classList.add('is-active');
    }

    return new Promise((resolve) => {
      let settled = false;
      const bg = modal.querySelector('.modal-background');
      const useFallbackKeydown = !modalManager;

      const cleanup = (result) => {
        if (settled) return;
        settled = true;
        if (typeof modalManager?.closeModal === 'function') {
          modalManager.closeModal(modal);
        } else {
          modal.classList.remove('is-active');
        }
        confirmBtn.removeEventListener('click', onConfirm);
        cancelBtn?.removeEventListener('click', onCancel);
        closeBtn?.removeEventListener('click', onCancel);
        bg?.removeEventListener('click', onCancel);
        if (useFallbackKeydown) {
          document.removeEventListener('keydown', onKeyDown);
        }
        resolve(result);
      };

      const onConfirm = () => cleanup(selectedIndex);
      const onCancel = () => cleanup(null);
      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup(null);
        } else if (e.key === 'Enter') {
          const target = e.target || document.activeElement;
          const tagName = target?.tagName ? String(target.tagName).toUpperCase() : '';
          if (tagName === 'BUTTON' || target?.closest?.('button')) {
            return;
          }
          e.preventDefault();
          cleanup(selectedIndex);
        }
      };

      confirmBtn.addEventListener('click', onConfirm);
      cancelBtn?.addEventListener('click', onCancel);
      closeBtn?.addEventListener('click', onCancel);
      bg?.addEventListener('click', onCancel);
      if (useFallbackKeydown) {
        document.addEventListener('keydown', onKeyDown);
      }
    });
  }

  /**
   * Initialise la modale de création rapide de grandeurs et paramètres.
   */
  initNewSessionModal() {
    const newFileBtn = document.getElementById('new-file-button');
    const initSessionModal = document.getElementById('init-session-modal');
    const closeBtn = document.getElementById('init-session-close-button');
    const skipBtn = document.getElementById('init-session-skip-btn');
    const confirmBtn = document.getElementById('init-session-confirm-btn');

    const grandeursTbody = document.querySelector('#init-grandeurs-table tbody');
    const paramsTbody = document.querySelector('#init-parametres-table tbody');

    const createRow = (isParam) => {
      const tr = document.createElement('tr');
      if (isParam) {
        tr.innerHTML = `
          <td><input class="input is-small name-input" type="text" placeholder="Ex: g"></td>
          <td><input class="input is-small value-input no-spin" type="number" step="any" placeholder="Ex: 9.81"></td>
          <td><input class="input is-small unit-input" type="text" placeholder="Ex: m/s²"></td>
          <td class="has-text-centered">
            <button class="button is-small is-danger is-light delete-row-btn" title="Supprimer">
              <span class="icon"><i class="fas fa-trash"></i></span>
            </button>
          </td>
        `;
      } else {
        tr.innerHTML = `
          <td><input class="input is-small name-input" type="text" placeholder="Ex: t"></td>
          <td><input class="input is-small unit-input" type="text" placeholder="Ex: s"></td>
          <td class="has-text-centered">
            <button class="button is-small is-danger is-light delete-row-btn" title="Supprimer">
              <span class="icon"><i class="fas fa-trash"></i></span>
            </button>
          </td>
        `;
      }

      tr.querySelector('.delete-row-btn').addEventListener('click', () => {
        const tbody = tr.closest('tbody');
        if (tbody.querySelectorAll('tr').length > 1) {
          tr.remove();
        } else {
          tr.querySelectorAll('input').forEach(input => input.value = '');
        }
      });
      return tr;
    };

    document.getElementById('add-init-grandeur-btn').addEventListener('click', () => {
      grandeursTbody.appendChild(createRow(false));
    });

    document.getElementById('add-init-parametre-btn').addEventListener('click', () => {
      paramsTbody.appendChild(createRow(true));
    });

    newFileBtn.addEventListener("click", () => {
      this.ui.navManager.confirmAction(() => {
        this.ui.app.resetSession();
        this.ui.editor.setValue('');

        grandeursTbody.innerHTML = '';
        paramsTbody.innerHTML = '';
        grandeursTbody.appendChild(createRow(false));
        grandeursTbody.appendChild(createRow(false));
        paramsTbody.appendChild(createRow(true));

        this.ui.common.modalManager.closeAllModals();
        initSessionModal.classList.add('is-active');

        setTimeout(() => {
          const firstInput = grandeursTbody.querySelector('.name-input');
          if (firstInput) firstInput.focus();
        }, 100);
      });
    });

    const closeAndStart = () => {
      initSessionModal.classList.remove('is-active');
      this.ui.app.spreadsheet.focusFirstCell(true);
      this.ui.showTabsAndPanels();
    };

    closeBtn.addEventListener('click', closeAndStart);
    skipBtn.addEventListener('click', closeAndStart);

    initSessionModal.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey) {
        const target = event.target;
        const tagName = target?.tagName ? String(target.tagName).toUpperCase() : '';
        if (tagName === 'BUTTON' || (typeof target?.closest === 'function' && target.closest('button'))) {
          return;
        }
        event.preventDefault();
        confirmBtn.click();
      }
    });

    confirmBtn.addEventListener('click', () => {
      let hasError = false;
      let errorMessage = "";

      const itemsToCreate = [];

      grandeursTbody.querySelectorAll('tr').forEach(tr => {
        const name = tr.querySelector('.name-input').value.trim();
        const unit = tr.querySelector('.unit-input').value.trim().replace(/\s+/g, '');
        if (name) itemsToCreate.push({ name, unit, isParam: false });
      });

      paramsTbody.querySelectorAll('tr').forEach(tr => {
        const name = tr.querySelector('.name-input').value.trim();
        const valueStr = tr.querySelector('.value-input').value.trim();
        const value = valueStr !== "" ? parseFloat(valueStr) : 1;
        const unit = tr.querySelector('.unit-input').value.trim().replace(/\s+/g, '');

        if (name) itemsToCreate.push({ name, value, unit, isParam: true });
      });

      const seenSymbols = new Set();
      for (const item of itemsToCreate) {
        const validationResult = this.ui.app.symbolValidator.validate(item.name);

        if (seenSymbols.has(item.name)) {
          hasError = true;
          errorMessage = `Le symbole "${item.name}" est saisi plusieurs fois. Chaque grandeur et paramètre doit avoir un nom unique.`;
          break;
        }

        if (!validationResult.isValid) {
          hasError = true;
          errorMessage = validationResult.message;
          break;
        }
        seenSymbols.add(item.name);
      }

      if (hasError) {
        showToast(errorMessage, "is-danger");
        return;
      }

      let editorContent = "";

      itemsToCreate.forEach(item => {
        if (item.isParam) {
          const finalValue = isNaN(item.value) ? 1 : item.value;
          const varWithUnit = item.unit ? `${item.name}_${item.unit}` : item.name;
          editorContent += `${varWithUnit} = ${finalValue}\n`;
        } else {
          this.ui.app.addCurve(item.name, item.unit, false, true);
        }
      });

      if (editorContent !== "") {
        this.ui.editor.setValue(editorContent.trim());
        this.ui.app.applyCalculation(this.ui.editor.getValue());
      } else {
        this.ui.updateCalculationUI();
      }

      closeAndStart();
    });
  }
}
