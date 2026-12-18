import IOManager, { updateFormulasReferences, updateFormulaUnit } from './ioManager.js';
import { replaceVariablesInExpression } from './io/formulaUtils.js';
import { stripInlineComment } from './calculation.js';
import { showToast } from '../../common/common.js';
import SymbolValidator from './symbolValidator.js';

/*----------------------------------------------------------------------------------------------
-------------------------------------------------APP--------------------------------------------
----------------------------------------------------------------------------------------------*/
export default class App {
  constructor(data, spreadsheet, grapher, calculation, editor, uiManager) {
    this.data = data;
    this.spreadsheet = spreadsheet;
    spreadsheet.build(uiManager);
    this.grapher = grapher;
    this.calculation = calculation;
    this.editor = editor;
    this.uiManager = uiManager;

    this.symbolValidator = new SymbolValidator(this.data);

    this.ioManager = new IOManager(this);
  }

  addCurve(title, unit, line, markers, type){
    let curve = this.spreadsheet.addCurve(title, unit, undefined, undefined, line, markers, type);

    if(this.data.curves.length === 1){
      this.grapher.setXCurve(title);
    }

    if(this.data.curves.length === 2){
      this.grapher.updateChart([title]);
    }

    // Mise à jour du tableur et des sélecteurs de l'interface
    this.spreadsheet.update();
    this.uiManager.updateCalculationUI();
    this.uiManager.updateSortUI();
    this.uiManager.updateXAxisSelector();

    return curve;
  }

  _deleteCalculatedCurve(curveTitle) {
    // Suppression des modèles dépendant de cette grandeur
    const modelsToDelete = this.data.models.filter(model => model.x.title === curveTitle || model.y.title === curveTitle);

    if (modelsToDelete.length > 0) {
      console.log(`Deleting ${modelsToDelete.length} model(s) dependent on curve "${curveTitle}".`);
      modelsToDelete.forEach(model => {
        this.deleteModel(model.id);

        // Suppression de la carte du modèle dans le panneau latéral
        this.uiManager?.removeModelPanel?.(model.id);
      });
    }

    // Suppression de la grandeur dans les données puis dans le grapheur
    this.data.deleteCurve(curveTitle);
    this.grapher.deleteCurve(curveTitle);
    if (this.uiManager?.exportCurveLabels && Object.prototype.hasOwnProperty.call(this.uiManager.exportCurveLabels, curveTitle)) {
      delete this.uiManager.exportCurveLabels[curveTitle];
    }
  }

  deleteCurve(curveTitle){
    this._deleteCalculatedCurve(curveTitle);
    this.spreadsheet.update();
    this.uiManager.updateCalculationUI();
    this.uiManager.updateSortUI();
    this.uiManager.updateXAxisSelector();
    if (this.uiManager && typeof this.uiManager.setCalculationsStale === 'function') {
      this.uiManager.setCalculationsStale(true);
    }
  }


  renameCurve(oldTitle, newTitle, newUnit) {
    // Validation du symbole via le SymbolValidator
    const validationResult = this.symbolValidator.validate(newTitle, { ignoreList: [oldTitle] });
    if (!validationResult.isValid) {
      showToast(validationResult.message, "is-danger");
      return false;
    }

    const isXCurve = this.grapher.currentXCurve === oldTitle;

    // Mise à jour des données
    const curve = this.data.getCurveByTitle(oldTitle);
    if (!curve) {
        console.error(`renameCurve: La courbe "${oldTitle}" n'a pas été trouvée.`);
        return false;
    }

    const isCalculatedCurve = curve.type === 'calculation';
    const oldUnit = curve.unit || '';
    const effectiveUnit = isCalculatedCurve
      ? String(newUnit ?? '').trim().replace(/\s+/g, '')
      : newUnit;

    curve.title = newTitle;
    curve.unit = effectiveUnit;

    // Mettre à jour les modèles qui utilisent cette courbe
    this.data.models.forEach(model => {
        if (model.x === curve || model.x.title === oldTitle) {
          model.x.title = newTitle;
          if (model.type === 'custom' && model.customExpression && oldTitle !== newTitle) {
            model.customExpression = replaceVariablesInExpression(model.customExpression, { [oldTitle]: newTitle });
            if (typeof model.compileCustomExpression === 'function') {
              model.compileCustomExpression();
            }
          }
        }
        if (model.y === curve || model.y.title === oldTitle) model.y.title = newTitle;
    });

    // Mettre à jour les annotations associées à cette courbe
    if (Array.isArray(this.data.annotations)) {
        this.data.annotations.forEach(ann => {
            if (ann && ann.type === 'tangent-method' && ann.seriesName === oldTitle) {
                ann.seriesName = newTitle;
            }
            if (ann && ann.xCurve === oldTitle) {
                ann.xCurve = newTitle;
            }
        });
    }

    // Migration des labels personnalisés d'export si la courbe est renommée
    if (oldTitle !== newTitle && this.uiManager?.exportCurveLabels && Object.prototype.hasOwnProperty.call(this.uiManager.exportCurveLabels, oldTitle)) {
      this.uiManager.exportCurveLabels[newTitle] = this.uiManager.exportCurveLabels[oldTitle];
      delete this.uiManager.exportCurveLabels[oldTitle];
    }

    // Mettre à jour la variable de tri si elle correspond à la courbe renommée
    if (this.data.lastSortVariable === oldTitle) {
        this.data.lastSortVariable = newTitle;
    }

    // Mettre à jour le nom de la série pour la légende
    const seriesToUpdate = this.grapher.chart.series.find(s => s.name === oldTitle);
    if (seriesToUpdate) {
        seriesToUpdate.update({
            name: newTitle,
            unit: effectiveUnit // Assure que l'unité est aussi à jour pour les tooltips/légendes
        }, false); // 'false' pour ne pas redessiner tout de suite
    }

    // Mettre à jour l'abscisse si la courbe renommée était l'abscisse
    if (isXCurve) {
        // Cette méthode mettra à jour la propriété et appellera updateChart(), qui redessinera le graphique, y compris le label de l'axe.
        this.grapher.setXCurve(newTitle);
    } else {
        // Si ce n'était pas l'axe X, on force quand même un redessin pour la légende.
        this.grapher.chart.redraw();
    }

    // Rafraîchir l'interface utilisateur
    this.spreadsheet.update();
    this.grapher.updateChart();
    this.uiManager.updateSortUI();
    this.uiManager.updateXAxisSelector();
    this.uiManager.updateCalculationUI();
    this.data.models.forEach(model => this.uiManager.updateModelPanel(model));
    
    // Mise à jour automatique des références et unités dans l'éditeur de calculs
    if (this.editor && typeof this.editor.getValue === 'function' && this.editor.getValue()) {
      const currentCalcText = this.editor.getValue();
      let updatedCalcText = currentCalcText;

      if (oldTitle !== newTitle) {
        updatedCalcText = updateFormulasReferences(updatedCalcText, { [oldTitle]: newTitle });
      }
      if (isCalculatedCurve && oldUnit !== effectiveUnit) {
        updatedCalcText = updateFormulaUnit(updatedCalcText, newTitle, effectiveUnit);
      }

      if (updatedCalcText !== currentCalcText) {
        if (typeof this.editor.setValue === 'function') {
          this.editor.setValue(updatedCalcText);
        }
        if (this.uiManager && typeof this.uiManager.updateCalculationUI === 'function') {
          this.uiManager.updateCalculationUI();
        }
        if (oldTitle !== newTitle && isCalculatedCurve && oldUnit !== effectiveUnit) {
          showToast(`La formule de "${oldTitle}" a été mise à jour ("${newTitle}", unité modifiée).`, "is-info", 4000);
        } else if (oldTitle !== newTitle) {
          showToast(`Les formules utilisant "${oldTitle}" ont été mises à jour avec "${newTitle}".`, "is-info", 4000);
        } else if (isCalculatedCurve && oldUnit !== effectiveUnit) {
          showToast(`L'unité de "${newTitle}" a été mise à jour dans les formules de calcul.`, "is-info", 4000);
        }
      }
    }
    return true;
  }

  resetSession() {
    // Vider toutes les annotations (données + affichage)
    this.grapher.clearAllAnnotations();

    // Supprimer tous les modèles existants
    const allModelIds = this.data.models.map(m => m.id);
    allModelIds.forEach(modelId => this.deleteModel(modelId));

    // Vider le panneau des modèles dans l'interface et mettre à jour les boutons
    this.uiManager?.clearModelPanels?.();
    this.uiManager.updateRecalculateButtonVisibility();
    this.uiManager.updateModelToolVisibility();

    // Réinitialisation des courbes, paramètres et affichages
    this.data.deleteAllCurves();
    this.data.parameters = {};
    this.uiManager.clearActiveTool();
    this.grapher.deleteAllCurves(); 
    this.editor.setValue('');
    this.calculation.clear();
    this.spreadsheet.clear();
    this.uiManager.updateCalculationUI();
    this.uiManager.updateSortUI();
    this.uiManager.updateXAxisSelector();

    // Réinitialisation de l'état de sauvegarde
    if (this.uiManager && typeof this.uiManager.resetSavedState === 'function') {
      this.uiManager.resetSavedState();
    }
    if (this.uiManager && typeof this.uiManager.setCalculationsStale === 'function') {
      this.uiManager.setCalculationsStale(false);
    }
    if (this.uiManager) {
      this.uiManager.exportCurveLabels = {};
    }
    this.pendingRW3 = null;
  }

  deleteRow(startRow, amount) {
    if (typeof startRow === 'undefined' || typeof amount === 'undefined' || amount < 1 || startRow < 0) {
      return;
    }
    this.data.deleteRow(startRow, amount);
    this.spreadsheet.update();
    this.grapher.updateChart();
    if (this.uiManager && typeof this.uiManager.setCalculationsStale === 'function') {
      this.uiManager.setCalculationsStale(true);
    }
  }

  async addModel(x, y, type, options) {
    const modelOptions = type === 'custom'
      ? { ...(options || {}), symbolValidator: this.symbolValidator }
      : options;
    let model = modelOptions !== undefined
      ? await this.data.addModel(x, y, type, modelOptions)
      : await this.data.addModel(x, y, type);

    if (model) {
      this.grapher.addModelSeries(model);
      this.grapher.updateModelVisibility();
      this.grapher.chart.redraw();

      this.uiManager.updateCalculationUI();
      this.uiManager.updateRecalculateButtonVisibility();

      this.uiManager.updateModelToolVisibility();

      return model;
    } else {
      showToast("Pour créer un modèle, vous devez avoir au moins deux grandeurs dans votre tableur.", "is-danger");
    }
  }

  /**
   * Recalcule tous les modèles existants.
   */
  async recalculateAllModels() {
      if (this.data.models.length === 0) {
          return { successful: [], failed: [] }; 
      }

      const modelsSnapshot = [...this.data.models];
      const results = await Promise.allSettled(modelsSnapshot.map(model => model.fit()));
      const successful = [];
      const failed = [];

      results.forEach((res, index) => {
        const model = modelsSnapshot[index];
        if (!model || !this.data.models.includes(model)) {
          return;
        }
        if (res.status === 'fulfilled') {
          successful.push(model);
        } else {
          failed.push({ model, error: res.reason });
        }
      });

      return { successful, failed };
  }

  deleteModel(modelID) {
    const model = this.data.models.find(m => m.id === modelID);
    if (!model) return;

    // Si le modèle supprimé est en cours d'édition des bornes, quitter le mode edit-bounds
    if (
      this.grapher?.crosshairMode === 'edit-bounds' &&
      (this.grapher.editingModel?.id === modelID || this.grapher.editingModel === model)
    ) {
      if (typeof this.grapher.setCrosshairMode === 'function') {
        this.grapher.setCrosshairMode(null);
      } else {
        this.grapher.hideModelBounds?.();
        this.grapher.editingModel = null;
        this.grapher.crosshairMode = null;
      }
    }

    // Supprime la série du graphique
    const series = this.grapher.chart.get(`model-${model.id}`);
    if (series) {
      series.remove();
    }

    // Supprime le modèle de l'objet de données
    this.data.deleteModel(modelID);

    // Met à jour l'UI
    this.uiManager.updateCalculationUI();
    this.uiManager.updateRecalculateButtonVisibility();
    this.uiManager.updateModelToolVisibility();
  }

  applyCalculation(text, options = {}) {
    const { tolerant = false, silentEmptyData = false } = options || {};
    // Analyse syntaxique et validation des formules
    const formulasToEvaluate = [];
    const parsingWarnings = [];

    if (!text || text.trim() === "") {
      const calculationCurves = this.data.curves.filter(curve => curve.type === "calculation");
      calculationCurves.forEach(curve => {
        this._deleteCalculatedCurve(curve.title);
      });
      // Conservation des paramètres de modèles existants
      const parametersToKeep = {};
      for (const key in this.data.parameters) {
        if (Object.prototype.hasOwnProperty.call(this.data.parameters, key)) {
          const param = this.data.parameters[key];
          if (param && param.type === 'model') {
              parametersToKeep[key] = param;
          }
        }
      }
      this.data.parameters = parametersToKeep;

      this.spreadsheet.update();
      this.grapher.updateChart();
      this.uiManager.updateCalculationUI();
      this.uiManager.updateSortUI();
      this.uiManager.updateXAxisSelector();
      if (this.uiManager && typeof this.uiManager.setCalculationsStale === 'function') {
        this.uiManager.setCalculationsStale(false);
      }
      return true;
    }

    const lines = text.trim().split('\n');
    const definedInBlock = new Set();
    const rawCurveTitles = this.data.curves.filter(c => c.type !== 'calculation').map(c => c.title);
    const modelParameterNames = Object.keys(this.data.parameters).filter(key => this.data.parameters[key].type === 'model');

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (
        trimmedLine === '' ||
        trimmedLine.startsWith('#') ||
        trimmedLine.startsWith('//') ||
        trimmedLine.startsWith("'") 
      ) {
        continue;
      }

      const parts = trimmedLine.split('=');
      if (parts.length < 2) {
        parsingWarnings.push(`Syntaxe invalide (ignorée) : "${trimmedLine}"`);
        continue;
      }

      const leftPart = parts[0].trim();
      const rawExpression = parts.slice(1).join('=').trim();
      const expression = stripInlineComment(rawExpression);
      const leftParts = leftPart.split('_');
      
      const variableName = leftParts[0].trim().replace(/\s+/g, '');
      const unit = leftParts.length > 1 ? leftParts.slice(1).join('_').trim().replace(/\s+/g, '') : '';

      // Validation des symboles (conflits avec modèles, grandeurs existantes ou doublons)
      if (modelParameterNames.includes(variableName)) {
        const msg = `Le symbole "${variableName}" est un paramètre de modèle et ne peut pas être redéfini.`;
        if (tolerant) { parsingWarnings.push(msg); continue; }
        showToast(msg, "is-danger");
        return;
      }

      if (rawCurveTitles.includes(variableName)) {
        const msg = `Le symbole "${variableName}" est une grandeur existante et ne peut pas être redéfini.`;
        if (tolerant) { parsingWarnings.push(msg); continue; }
        showToast(msg, "is-danger");
        return;
      }

      const validationResult = this.symbolValidator.validate(variableName);
      if (!validationResult.isValid && !validationResult.message.includes('déjà utilisé')) {
        if (tolerant) { parsingWarnings.push(validationResult.message); continue; }
        showToast(validationResult.message, "is-danger");
        return;
      }

      if (definedInBlock.has(variableName)) {
        const msg = `Le symbole "${variableName}" est défini plusieurs fois dans ce bloc de calcul.`;
        if (tolerant) { parsingWarnings.push(msg); continue; }
        showToast(msg, "is-danger");
        return;
      }
      definedInBlock.add(variableName);

      formulasToEvaluate.push({ variableName, expression, unit });
    }

    // Évaluation des expressions
    const parametersToKeep = {};
    for (const key in this.data.parameters) {
      if (Object.prototype.hasOwnProperty.call(this.data.parameters, key)) {
        const param = this.data.parameters[key];
        if (param && param.type === 'model') {
            parametersToKeep[key] = param;
        }
      }
    }
    this.data.parameters = parametersToKeep;

    // Construction du scope initial pour l'évaluation (uniquement grandeurs brutes et paramètres)
    const initialScope = {};
    this.data.curves.forEach(curve => {
      if (curve.type !== 'calculation') {
        initialScope[curve.title] = curve; 
      }
    });
    for (const key in this.data.parameters) {
        if (Object.prototype.hasOwnProperty.call(this.data.parameters, key)) {
            initialScope[key] = this.data.parameters[key];
        }
    }
    
    const { results, errors } = this.calculation.evaluateBlock(formulasToEvaluate, initialScope);

    // Suppression des grandeurs calculées obsolètes et des modèles associés :
    // Une courbe calculée est obsolète si elle n'est plus évaluée comme une courbe (soit supprimée, soit devenue un paramètre scalaire).
    // Les grandeurs ayant échoué avec une erreur sont conservées (vidées plus bas) pour permettre à l'utilisateur de corriger.
    const newCalculatedCurveTitles = new Set(
      results.filter(r => r.type === 'curve').map(r => r.variableName)
    );
    const errorTitles = new Set(errors.map(e => e.variableName));

    const calculatedCurvesToDelete = this.data.curves.filter(
      curve => curve.type === 'calculation' &&
               !newCalculatedCurveTitles.has(curve.title) &&
               !errorTitles.has(curve.title)
    );

    if (calculatedCurvesToDelete.length > 0) {
      calculatedCurvesToDelete.forEach(curve => {
        console.log(`Deleting calculated curve "${curve.title}" as it is no longer defined as a curve.`);
        this._deleteCalculatedCurve(curve.title);
      });
    }

    // Intégration des résultats dans les données (mise à jour in-place pour préserver l'ordre et le style)
    results.forEach(result => {
      if (result.type === 'parameter') {
        this.data.parameters[result.variableName] = result.data;
        const existingCurve = this.data.getCurveByTitle(result.variableName);
        if (existingCurve && existingCurve.type === 'calculation') {
          this._deleteCalculatedCurve(existingCurve.title);
        }
      } else {
        const existingCurve = this.data.getCurveByTitle(result.variableName);
        if (existingCurve && existingCurve.type === 'calculation') {
          // Mise à jour in-place pour conserver l'ordre des colonnes et les attributs graphiques (couleur, etc.)
          existingCurve.unit = result.unit || '';
          existingCurve.length = 0;
          const dataToAdd = result.data;
          if (dataToAdd) {
            for (let i = 0; i < dataToAdd.length; i++) {
              existingCurve.push(dataToAdd[i]);
            }
          }
        } else {
          // Nouvelle grandeur calculée ajoutée à la fin
          const newCurve = this.addCurve(result.variableName, result.unit, undefined, undefined, 'calculation');
          if (newCurve) {
            newCurve.type = "calculation";
            newCurve.length = 0;
            const dataToAdd = result.data;
            if (dataToAdd) {
              for (let i = 0; i < dataToAdd.length; i++) {
                newCurve.push(dataToAdd[i]);
              }
            }
          }
        }
      }
    });

    if (errors && errors.length > 0) {
      errors.forEach(err => {
        const existingCurve = this.data.getCurveByTitle(err.variableName);
        if (existingCurve && existingCurve.type === 'calculation') {
          existingCurve.length = 0;
        }
      });
    }

    const visibleErrors = silentEmptyData
      ? errors.filter(err => !String(err.error || '').includes('ne contient aucune donnée'))
      : errors;

    const allErrors = [
      ...parsingWarnings,
      ...visibleErrors.map(err => `Calcul impossible pour "${err.variableName}": ${err.error}`)
    ];

    if (allErrors.length > 0) {
      console.error("Erreurs de calcul:", allErrors);
      allErrors.forEach(errMsg => {
        showToast(errMsg, tolerant ? "is-warning" : "is-danger", 6000);
      });
    }

    // Si un tri était actif avant le recalcul, on le réapplique
    if (this.data.lastSortVariable) {
      if (this.data.getCurveByTitle(this.data.lastSortVariable)) {
        this.data.sortDataBy(this.data.lastSortVariable, this.data.lastSortDirection);
      } else {
        this.data.clearSort();
      }
    }

    // Met à jour le tableur, le graphique et l'UI avec les données remplies
    this.spreadsheet.update();
    this.grapher.updateChart();
    this.uiManager.updateCalculationUI();
    this.uiManager.updateSortUI();
    this.uiManager.updateXAxisSelector();
    if (this.uiManager && typeof this.uiManager.setCalculationsStale === 'function') {
      this.uiManager.setCalculationsStale(false);
    }

    // Si un RW3 a été chargé juste avant, on ajoute les courbes demandées
    if (this.pendingRW3 && Array.isArray(this.pendingRW3.y)) {
      const existing = this.data.curves.map(c => c.title);
      const want = this.pendingRW3.y.filter(t => existing.includes(t));
      if (want.length) {
        const currentVisible = (this.grapher.chart?.series || [])
          .filter(s => s.visible !== false && !s.options?.id?.startsWith('model-'))
          .map(s => s.name);
        const merged = Array.from(new Set([...currentVisible, ...want]));
        this.grapher.updateChart(merged);
      }
      this.pendingRW3 = null;
    }

    return allErrors.length === 0;
  }

}
export {App};