import { Curve, Model, COLOR_LIST } from '../data.js';
import { sanitizeSymbol, sanitizeUnit, updateFormulasReferences, replaceVariablesInExpression } from './formulaUtils.js';
import { normalizeTextAnnotationStyle } from '../grapher/annotationInteractionUI.js';

/**
 * Génère le contenu JSON pour un fichier de session .pw (version 3.0).
 * @param {object} app
 * @returns {string}
 */
export function generatePW(app) {
  const dataToSave = {
    curves: app.data.curves.map(curve => ({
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
    })),

    parameters: app.data.parameters,

    models: app.data.models.map(m => ({
      id: m.id,
      xTitle: m.x.title,
      yTitle: m.y.title,
      type: m.type,
      ...(m.type === 'custom' && m.customExpression ? { customExpression: m.customExpression } : {}),
      visible: m.visible,
      color: m.color,
      lineWidth: m.lineWidth,
      lineStyle: m.lineStyle,
      minX: m.minX,
      maxX: m.maxX,
      parameters: m.parameters,
      rmse: m.rmse,
      rSquared: m.rSquared,
    })),

    annotations: app.data.annotations ?? [],
  };

  const yCurves = app.grapher?.chart?.series
    ? app.grapher.chart.series
        .filter(s => !s.options?.id?.startsWith('model-') && s.visible !== false)
        .map(s => s.name)
    : [];

  let zoomState = null;
  if (app.grapher.chart) {
    const xEx = app.grapher.chart.xAxis[0].getExtremes();
    const yEx = app.grapher.chart.yAxis[0].getExtremes();
    const hasUserZoom = app.grapher.hasUserZoom;
    zoomState = {
      xUserMin: hasUserZoom && xEx.userMin !== undefined ? xEx.userMin : null,
      xUserMax: hasUserZoom && xEx.userMax !== undefined ? xEx.userMax : null,
      yUserMin: hasUserZoom && yEx.userMin !== undefined ? yEx.userMin : null,
      yUserMax: hasUserZoom && yEx.userMax !== undefined ? yEx.userMax : null
    };
  }

  const state = {
    version: "3.0",
    data: dataToSave,
    calculations: app.editor.getValue(),
    calculation: {
      angleUnit: app.calculation?.angleUnit === 'deg' ? 'deg' : 'rad'
    },
    grapher: {
      xCurve: app.grapher.currentXCurve,
      yCurves: yCurves,
      zoom: zoomState,
      orthonormal: Boolean(app.grapher.orthonormal)
    },
    sort: {
      lastSortVariable: app.data.lastSortVariable ?? null,
      lastSortDirection: app.data.lastSortDirection === 'desc' ? 'desc' : 'asc',
    },
  };

  return JSON.stringify(state, null, 2);
}

/**
 * Parse une entrée .pw (chaîne JSON éventuellement précédée d'un BOM UTF-8, ou objet direct).
 * @param {string|object} pwInput
 * @returns {object}
 */
export function parsePWInput(pwInput) {
  if (typeof pwInput === 'string') {
    const cleanData = pwInput.replace(/^\uFEFF/, '').trim();
    if (!cleanData) {
      throw new Error("Fichier PW invalide : contenu vide.");
    }
    return JSON.parse(cleanData);
  }
  if (pwInput && typeof pwInput === 'object' && !Array.isArray(pwInput)) {
    return pwInput;
  }
  throw new Error("Fichier PW invalide : format d'entrée incorrect.");
}

/**
 * Valide la structure minimale d'un état .pw avant de modifier ou réinitialiser la session active.
 * @param {object} state
 */
export function validatePWState(state) {
  if (
    !state ||
    typeof state !== 'object' ||
    Array.isArray(state) ||
    !state.data ||
    typeof state.data !== 'object' ||
    Array.isArray(state.data) ||
    !Array.isArray(state.data.curves)
  ) {
    throw new Error("Fichier PW invalide : données de courbes manquantes.");
  }
  if (state.data.curves.some(curve => !curve || typeof curve !== 'object' || Array.isArray(curve))) {
    throw new Error("Fichier PW invalide : format de courbe incorrect.");
  }
  if (
    state.data.parameters !== undefined &&
    state.data.parameters !== null &&
    (typeof state.data.parameters !== 'object' || Array.isArray(state.data.parameters))
  ) {
    throw new Error("Fichier PW invalide : format de paramètres incorrect.");
  }
  if (state.data.models !== undefined && state.data.models !== null && !Array.isArray(state.data.models)) {
    throw new Error("Fichier PW invalide : format de modèles incorrect.");
  }
  if (state.data.annotations !== undefined && state.data.annotations !== null && !Array.isArray(state.data.annotations)) {
    throw new Error("Fichier PW invalide : format d'annotations incorrect.");
  }
}

/**
 * Restaure un état .pw validé dans l'application.
 * @param {object} app
 * @param {object} state
 */
function advanceUniqueKeyPast(id) {
  if (typeof Highcharts === 'undefined' || typeof Highcharts.uniqueKey !== 'function') return;
  if (typeof id !== 'string') return;
  const match = /^highcharts-(\d+)$/.exec(id);
  if (!match) return;
  const target = parseInt(match[1], 10);
  if (!Number.isFinite(target) || target < 0 || target > 100000) return;
  let safety = 0;
  while (safety < target + 2) {
    safety++;
    const next = Highcharts.uniqueKey();
    const nextMatch = /^highcharts-(\d+)$/.exec(next);
    if (!nextMatch || parseInt(nextMatch[1], 10) > target) {
      break;
    }
  }
}

function generateUniqueAnnotationId(usedIds) {
  if (typeof Highcharts !== 'undefined' && typeof Highcharts.uniqueKey === 'function') {
    let candidate = Highcharts.uniqueKey();
    let guard = 0;
    while (usedIds.has(candidate) && guard < 10000) {
      candidate = Highcharts.uniqueKey();
      guard++;
    }
    if (!usedIds.has(candidate)) return candidate;
  }
  let counter = usedIds.size + 1;
  while (usedIds.has(`ann-${counter}`)) counter++;
  return `ann-${counter}`;
}

export async function restorePWState(app, state) {
  validatePWState(state);

  const existingSymbols = new Set();
  const curveNameMap = {};
  const paramNameMap = {};

  app.data.curves = [];
  state.data.curves.forEach((savedCurve, index) => {
    const oldTitle = savedCurve.title || `Courbe ${index + 1}`;
    const newTitle = sanitizeSymbol(oldTitle, existingSymbols);
    if (oldTitle !== newTitle) curveNameMap[oldTitle] = newTitle;

    let curveColor = savedCurve.color;
    if (!curveColor || typeof curveColor !== 'string') {
      curveColor = COLOR_LIST.find(c => !app.data.curves.some(curve => curve.color === c));
      if (!curveColor) {
        curveColor = '#' + Math.floor(Math.random() * 16777215).toString(16);
        console.warn('No COLORLIST available, using random color for', newTitle);
      }
    }

    const sanitizedUnit = sanitizeUnit(savedCurve.unit);
    const newCurve = new Curve(
      newTitle,
      sanitizedUnit,
      curveColor,
      savedCurve.line,
      savedCurve.markers,
      savedCurve.lineWidth,
      savedCurve.lineStyle,
      savedCurve.markerSymbol,
      savedCurve.markerRadius
    );
    if (savedCurve.type !== undefined) {
      newCurve.type = savedCurve.type;
    }

    if (Array.isArray(savedCurve.values)) {
      savedCurve.values.forEach(val => {
        if (typeof val === 'number' && Number.isFinite(val)) {
          newCurve.push(val);
        } else if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
          newCurve.push(Number(val));
        } else {
          newCurve.push(null);
        }
      });
    } else {
      console.error('Invalid values array:', savedCurve.values);
    }

    app.data.curves.push(newCurve);
  });

  // Restauration des paramètres (espace de noms séparé des courbes)
  app.data.parameters = {};
  if (state.data.parameters) {
    for (const [oldName, paramObj] of Object.entries(state.data.parameters)) {
      const newName = sanitizeSymbol(oldName, existingSymbols);
      if (oldName !== newName) paramNameMap[oldName] = newName;
      app.data.parameters[newName] = paramObj;
    }
  }

  // Restauration de l'unité angulaire avant les modèles personnalisés
  const restoredAngleUnit = state.calculation?.angleUnit === 'deg' ? 'deg' : 'rad';
  if (app.calculation) {
    app.calculation.angleUnit = restoredAngleUnit;
  }
  if (app.data?.settings) {
    app.data.settings.angleUnit = restoredAngleUnit;
  }

  // Restauration des modèles sans recalcul
  const usedModelIds = new Set();
  if (Array.isArray(state.data.models)) {
    for (const savedModel of state.data.models) {
      const updatedXTitle = curveNameMap[savedModel.xTitle] || savedModel.xTitle;
      const updatedYTitle = curveNameMap[savedModel.yTitle] || savedModel.yTitle;

      const xCurve = app.data.getCurveByTitle(updatedXTitle);
      const yCurve = app.data.getCurveByTitle(updatedYTitle);

      if (!xCurve || !yCurve) {
        console.warn(`Modèle pour "${savedModel.yTitle}" ignoré car les courbes sont introuvables.`);
        continue;
      }

      const model = new Model(xCurve, yCurve, savedModel.type, app.data);
      const generatedId = model.id;

      Object.assign(model, savedModel);
      // Préserve les références live et invariants de l'instance Model
      model.x = xCurve;
      model.y = yCurve;
      model.data = app.data;
      if (!Array.isArray(model.parameters)) {
        model.parameters = [];
      }
      if (!savedModel.id || usedModelIds.has(savedModel.id)) {
        model.id = generatedId;
      } else {
        advanceUniqueKeyPast(savedModel.id);
      }
      usedModelIds.add(model.id);

      model.minX = savedModel.minX ?? savedModel.bornedebut ?? null;
      model.maxX = savedModel.maxX ?? savedModel.bornefin ?? null;

      const modelExprNameMap = {};
      if (savedModel.xTitle && updatedXTitle !== savedModel.xTitle) {
        modelExprNameMap[savedModel.xTitle] = updatedXTitle;
      }

      if (Array.isArray(savedModel.parameters)) {
        model.parameters = savedModel.parameters.map(p => {
          const pName = paramNameMap[p.name] || p.name;
          if (p.name && pName !== p.name) {
            modelExprNameMap[p.name] = pName;
          }
          if (!app.data.parameters[pName]) {
            const pUnit = p.unit || '';
            app.data.parameters[pName] = { value: p.value, unit: pUnit, type: 'model' };
          }
          const finalUnit = p.unit || app.data.parameters[pName]?.unit || '';
          return {
            name: pName,
            value: p.value,
            ...(finalUnit ? { unit: finalUnit } : (p.unit !== undefined ? { unit: p.unit } : {}))
          };
        });
      }

      if (model.type === 'custom' && typeof savedModel.customExpression === 'string') {
        model.customExpression = replaceVariablesInExpression(savedModel.customExpression, modelExprNameMap);
        if (typeof model.compileCustomExpression === 'function') {
          model.compileCustomExpression();
        }
      }

      app.data.models.push(model);
      app.grapher.addModelSeries(model);
      app.uiManager.createModelPanel(model.id);
    }
  }

  // Restauration des calculs et annotations
  const formulaNameMap = { ...curveNameMap };
  for (const [oldParam, newParam] of Object.entries(paramNameMap)) {
    if (!Object.prototype.hasOwnProperty.call(formulaNameMap, oldParam) && !app.data.getCurveByTitle(oldParam)) {
      formulaNameMap[oldParam] = newParam;
    }
  }

  let calculationsText = state.calculations ?? "";
  calculationsText = updateFormulasReferences(calculationsText, formulaNameMap);
  app.editor.setValue(calculationsText);
  const usedAnnotationIds = new Set();
  app.data.annotations = (state.data.annotations ?? []).reduce((acc, ann) => {
    if (!ann || typeof ann !== 'object') return acc;
    const updated = { ...ann };
    if (updated.id && !usedAnnotationIds.has(updated.id)) {
      advanceUniqueKeyPast(updated.id);
      usedAnnotationIds.add(updated.id);
    } else if (updated.id && usedAnnotationIds.has(updated.id)) {
      updated.id = generateUniqueAnnotationId(usedAnnotationIds);
      usedAnnotationIds.add(updated.id);
    }
    if (updated.type === 'tangent-method' && updated.seriesName && curveNameMap[updated.seriesName]) {
      updated.seriesName = curveNameMap[updated.seriesName];
    }
    if (updated.xCurve && curveNameMap[updated.xCurve]) {
      updated.xCurve = curveNameMap[updated.xCurve];
    }
    if (updated.type === 'text') {
      const x = Number(updated.x);
      const y = Number(updated.y);
      const text = typeof updated.text === 'string' ? updated.text.trim() : '';
      if (!Number.isFinite(x) || !Number.isFinite(y) || !text) {
        return acc;
      }
      updated.x = x;
      updated.y = y;
      updated.text = text;
      if (updated.anchor && typeof updated.anchor === 'object') {
        const ax = Number(updated.anchor.x);
        const ay = Number(updated.anchor.y);
        updated.anchor = (Number.isFinite(ax) && Number.isFinite(ay)) ? { x: ax, y: ay } : null;
      } else {
        updated.anchor = null;
      }
      updated.style = normalizeTextAnnotationStyle(updated.style);
    }
    acc.push(updated);
    return acc;
  }, []);
  app.uiManager.updateClearAnnotationsButtonVisibility();

  // Restauration du graphique (abscisse, courbes affichées et visibilité)
  const existingTitles = app.data.curves.map(c => c.title);
  const rawXCurve = state.grapher?.xCurve;
  const mappedXCurve = rawXCurve ? (curveNameMap[rawXCurve] || rawXCurve) : null;

  const chosenX = (mappedXCurve && existingTitles.includes(mappedXCurve))
    ? mappedXCurve
    : (app.data.curves.find(c => c.type === 'x')?.title || existingTitles[0] || null);

  if (chosenX) {
    app.grapher.setXCurve(chosenX, false);
  }

  app.grapher.updateChart();

  if (Array.isArray(state.grapher?.yCurves)) {
    const mappedYCurves = state.grapher.yCurves.map(y => curveNameMap[y] || y);
    const validYCurves = mappedYCurves.filter(y => existingTitles.includes(y));
    if (mappedYCurves.length === 0 || validYCurves.length > 0) {
      app.grapher.setVisibilityFromList(mappedYCurves);
    }
  }

  if (state.sort && state.sort.lastSortVariable) {
    app.data.lastSortVariable = curveNameMap[state.sort.lastSortVariable] || state.sort.lastSortVariable;
  }
  app.data.lastSortDirection = state.sort?.lastSortDirection === 'desc' ? 'desc' : 'asc';

  // Finalisation UI
  app.spreadsheet.focusFirstCell(false);
  app.spreadsheet.update();
  app.uiManager.updateCalculationUI();
  app.uiManager.updateAllModelPanelVisibilityIcons();
  app.uiManager.updateRecalculateButtonVisibility();
  app.uiManager.updateSortUI();
  app.uiManager.updateXAxisSelector();
  app.grapher.updateModelVisibility();
  app.grapher.reorderLegendByVisibility();

  // Restauration du mode repère orthonormé (1:1)
  app.grapher.orthonormal = Boolean(state.grapher?.orthonormal);
  app.grapher.updateOrthonormalButtonUI?.();

  // Restauration de l'état de Zoom
  const autoZoomBtn = typeof document !== 'undefined' ? document.querySelector("#auto-zoom-button") : null;
  const syncAutoZoomButton = (active) => {
    if (typeof app.grapher.updateAutoZoomButtonVisibility === 'function') {
      app.grapher.updateAutoZoomButtonVisibility();
      return;
    }
    if (autoZoomBtn && autoZoomBtn.classList) {
      if (active) {
        autoZoomBtn.classList.add("is-info");
        autoZoomBtn.classList.add("is-light");
        autoZoomBtn.classList.remove("is-white");
      } else {
        autoZoomBtn.classList.remove("is-info");
        autoZoomBtn.classList.remove("is-light");
        autoZoomBtn.classList.add("is-white");
      }
    }
  };
  if (state.grapher && state.grapher.zoom) {
    const z = state.grapher.zoom;
    app.grapher.chart.xAxis[0].setExtremes(z.xUserMin ?? null, z.xUserMax ?? null, false);
    app.grapher.chart.yAxis[0].setExtremes(z.yUserMin ?? null, z.yUserMax ?? null, false);

    const hasManualZoom = z.xUserMin != null || z.xUserMax != null || z.yUserMin != null || z.yUserMax != null;
    if (hasManualZoom) {
      app.grapher.hasUserZoom = true;
      syncAutoZoomButton(true);
    } else {
      app.grapher.hasUserZoom = false;
      syncAutoZoomButton(false);
      app.uiManager.resetZoomUI();
    }
    if (app.grapher.orthonormal) {
      app.grapher.applyOrthonormalBounds?.(false);
    }
    app.grapher.chart.redraw();
  } else {
    app.grapher.resetZoom();
    syncAutoZoomButton(false);
  }

  console.log("Session .pw (v3.0) restaurée avec succès.");
}
