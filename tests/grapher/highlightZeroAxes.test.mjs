import '../helpers/setup.mjs';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Data from '../../grapher/modules/data.js';
import Grapher from '../../grapher/modules/grapher.js';
import { computeAxisArrowPositions, ZERO_PLOT_LINE } from '../../grapher/modules/grapher/highchartsSetup.js';
import UIManager from '../../grapher/modules/ui.js';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, clearSavedSettings } from '../../grapher/modules/settingsManager.js';

describe('Grapher - Mise en évidence des axes à zéro (x = 0, y = 0)', () => {
  let data;

  beforeEach(() => {
    clearSavedSettings();
    data = new Data({ significantDigits: 4 });
  });

  it('doit être activée par défaut dans DEFAULT_SETTINGS et loadSettings()', () => {
    assert.equal(DEFAULT_SETTINGS.highlightZeroAxes, true);
    assert.equal(loadSettings().highlightZeroAxes, true);

    saveSettings({ ...DEFAULT_SETTINGS, highlightZeroAxes: false });
    assert.equal(loadSettings().highlightZeroAxes, false);
  });

  it('doit initialiser highlightZeroAxes à true par défaut dans Grapher et respecter false', () => {
    const gDefault = new Grapher(data, { grapherGrid: true });
    assert.equal(gDefault.highlightZeroAxes, true);

    const gDisabled = new Grapher(data, { grapherGrid: true, highlightZeroAxes: false });
    assert.equal(gDisabled.highlightZeroAxes, false);
  });

  it('ne doit plus configurer de plotLines Highcharts (les axes zéro sont dessinés dans drawArrows)', () => {
    let capturedConfig = null;
    const origChart = global.Highcharts.chart;
    const origAddEvent = global.Highcharts.addEvent;

    global.Highcharts.addEvent = () => {};
    global.Highcharts.chart = (_container, config) => {
      capturedConfig = config;
      return {
        options: { customGrapherInstance: null },
        container: { addEventListener: () => {} },
        xAxis: [{}],
        yAxis: [{}],
        series: []
      };
    };

    try {
      const gEnabled = new Grapher(data, { grapherGrid: true, highlightZeroAxes: true });
      gEnabled.newChart();

      assert.equal(capturedConfig.xAxis[0].plotLines, undefined);
      assert.equal(capturedConfig.yAxis[0].plotLines, undefined);
    } finally {
      global.Highcharts.chart = origChart;
      global.Highcharts.addEvent = origAddEvent;
    }
  });

  it('setHighlightZeroAxes() doit mettre à jour la propriété et redessiner le graphe', () => {
    const grapher = new Grapher(data, { grapherGrid: true, highlightZeroAxes: true });
    let redrawCount = 0;
    grapher.chart = {
      redraw() {
        redrawCount += 1;
      }
    };

    grapher.setHighlightZeroAxes(false);
    assert.equal(grapher.highlightZeroAxes, false);
    assert.equal(redrawCount, 1);

    grapher.setHighlightZeroAxes(true);
    assert.equal(grapher.highlightZeroAxes, true);
    assert.equal(redrawCount, 2);
  });

  it('UIManager doit synchroniser highlightZeroAxes avec la modale des paramètres', () => {
    const elements = {
      'significant-digits-select': { value: '4' },
      'graph-grid-switch': { checked: true },
      'graph-grid-minor-switch': { checked: false },
      'highlight-zero-axes-switch': { checked: true },
      'graph-disable-scientific-switch': { checked: false },
      'include-origin-switch': { checked: true },
      'derivative-points-select': { value: '5' },
      'derivate-edges-switch': { checked: false },
      'save-settings-permanently-switch': { checked: false }
    };

    const prevQS = global.__querySelectorOverride;
    const prevGEBI = global.__getElementByIdOverride;
    global.__querySelectorOverride = (sel) => elements[sel.replace(/^#/, '')] || { checked: false, value: '' };
    global.__getElementByIdOverride = (id) => elements[id] || { checked: false, value: '' };

    try {
      const grapher = new Grapher(data, { ...DEFAULT_SETTINGS, highlightZeroAxes: true });
      let redrawCount = 0;
      grapher.chart = {
        update() {},
        redraw() { redrawCount += 1; }
      };
      const calculation = { derivatePoints: 5, derivateEdges: false };
      const ui = new UIManager({}, data, grapher, calculation, { getValue: () => '' }, { update: () => {} });

      assert.equal(ui.readCurrentAppSettings().highlightZeroAxes, true);

      ui.loadSettingsIntoModalUI({ ...DEFAULT_SETTINGS, highlightZeroAxes: false });
      assert.equal(elements['highlight-zero-axes-switch'].checked, false);

      const read = ui.readSettingsFromModal();
      assert.equal(read.highlightZeroAxes, false);

      ui.applySettingsToApp(read);
      assert.equal(grapher.highlightZeroAxes, false);
      assert.ok(redrawCount >= 1);
    } finally {
      global.__querySelectorOverride = prevQS;
      global.__getElementByIdOverride = prevGEBI;
    }
  });
});

describe('Grapher - Flèches au bout des axes à zéro (arrowsOnZeroAxes)', () => {
  let data;

  beforeEach(() => {
    clearSavedSettings();
    data = new Data({ significantDigits: 4 });
  });

  function makeMockChart({ xMin, xMax, yMin, yMax, plotLeft = 50, plotTop = 20, plotWidth = 400, plotHeight = 300 }) {
    return {
      plotLeft,
      plotTop,
      plotWidth,
      plotHeight,
      xAxis: [{
        min: xMin,
        max: xMax,
        toPixels: (v) => plotLeft + ((v - xMin) / (xMax - xMin)) * plotWidth
      }],
      yAxis: [{
        min: yMin,
        max: yMax,
        toPixels: (v) => plotTop + ((yMax - v) / (yMax - yMin)) * plotHeight
      }]
    };
  }

  it('doit être activée par défaut dans DEFAULT_SETTINGS, loadSettings() et Grapher', () => {
    assert.equal(DEFAULT_SETTINGS.arrowsOnZeroAxes, true);
    assert.equal(loadSettings().arrowsOnZeroAxes, true);

    saveSettings({ ...DEFAULT_SETTINGS, arrowsOnZeroAxes: false });
    assert.equal(loadSettings().arrowsOnZeroAxes, false);

    const gDefault = new Grapher(data, { grapherGrid: true });
    assert.equal(gDefault.arrowsOnZeroAxes, true);

    const gDisabled = new Grapher(data, { grapherGrid: true, arrowsOnZeroAxes: false });
    assert.equal(gDisabled.arrowsOnZeroAxes, false);
  });

  it('setArrowsOnZeroAxes() doit mettre à jour la propriété et redessiner le graphe', () => {
    const grapher = new Grapher(data, { grapherGrid: true, arrowsOnZeroAxes: true });
    let redrawCount = 0;
    grapher.chart = { redraw() { redrawCount += 1; } };

    grapher.setArrowsOnZeroAxes(false);
    assert.equal(grapher.arrowsOnZeroAxes, false);
    assert.equal(redrawCount, 1);

    grapher.setArrowsOnZeroAxes(true);
    assert.equal(grapher.arrowsOnZeroAxes, true);
    assert.equal(redrawCount, 2);
  });

  it('doit déplacer les flèches sur x = 0 et y = 0 et arrêter les lignes zéro à la base des flèches', () => {
    const chart = makeMockChart({ xMin: -5, xMax: 5, yMin: -10, yMax: 10 });
    const pos = computeAxisArrowPositions(chart, { highlightZeroAxes: true, arrowsOnZeroAxes: true }, 10);

    assert.equal(pos.xEnd, 450);
    assert.equal(pos.yPos, 170); // milieu vertical (y = 0)
    assert.equal(pos.fillX, ZERO_PLOT_LINE.color);
    assert.deepEqual(pos.zeroLineX, { x1: 50, x2: 440, y: 170 }); // s'arrête à xEnd - arrowLen (450 - 10)
    assert.equal(pos.thickXBorder, false);

    assert.equal(pos.yEnd, 20);
    assert.equal(pos.xPos, 250); // milieu horizontal (x = 0)
    assert.equal(pos.fillY, ZERO_PLOT_LINE.color);
    assert.deepEqual(pos.zeroLineY, { x: 250, y1: 320, y2: 30 }); // s'arrête à yEnd + arrowLen (20 + 10)
    assert.equal(pos.thickYBorder, false);
  });

  it('ne doit pas tracer les lignes zéro quand 0 est pile sur le bord ou hors champ, et n\'épaissir la bordure que quand elle est pile sur 0', () => {
    // 0 sur le bord (cas classique données positives avec origine incluse) -> bordures épaisses
    const chartOnEdge = makeMockChart({ xMin: 0, xMax: 10, yMin: 0, yMax: 10 });
    const posEdge = computeAxisArrowPositions(chartOnEdge, { highlightZeroAxes: true, arrowsOnZeroAxes: true }, 10);
    assert.equal(posEdge.yPos, 320); // plotTop + plotHeight
    assert.equal(posEdge.fillX, 'black');
    assert.equal(posEdge.zeroLineX, null);
    assert.equal(posEdge.thickXBorder, true);
    assert.equal(posEdge.xPos, 50); // plotLeft
    assert.equal(posEdge.fillY, 'black');
    assert.equal(posEdge.zeroLineY, null);
    assert.equal(posEdge.thickYBorder, true);

    // 0 hors champ -> bordures fines (elles ne sont pas sur 0)
    const chartOutside = makeMockChart({ xMin: 2, xMax: 10, yMin: 5, yMax: 15 });
    const posOutside = computeAxisArrowPositions(chartOutside, { highlightZeroAxes: true, arrowsOnZeroAxes: true }, 10);
    assert.equal(posOutside.yPos, 320);
    assert.equal(posOutside.fillX, 'black');
    assert.equal(posOutside.zeroLineX, null);
    assert.equal(posOutside.thickXBorder, false);
    assert.equal(posOutside.xPos, 50);
    assert.equal(posOutside.fillY, 'black');
    assert.equal(posOutside.zeroLineY, null);
    assert.equal(posOutside.thickYBorder, false);

    // 0 juste à l'intérieur du graphe (à ~3 px du bord) : la flèche et la ligne suivent l'axe 0 sans saut
    const chartNearEdge = makeMockChart({ xMin: -0.05, xMax: 10, yMin: -0.1, yMax: 10 });
    const posNear = computeAxisArrowPositions(chartNearEdge, { highlightZeroAxes: true, arrowsOnZeroAxes: true }, 10);
    assert.ok(posNear.yPos < 320 && posNear.yPos > 315);
    assert.equal(posNear.fillX, ZERO_PLOT_LINE.color);
    assert.equal(posNear.zeroLineX.x2, 440);
    assert.equal(posNear.thickXBorder, false);
    assert.ok(posNear.xPos > 50 && posNear.xPos < 55);
    assert.equal(posNear.fillY, ZERO_PLOT_LINE.color);
    assert.equal(posNear.zeroLineY.y2, 30);
    assert.equal(posNear.thickYBorder, false);
  });

  it('doit tracer les lignes zéro jusqu\'au bord si arrowsOnZeroAxes est false, et ne rien tracer si highlightZeroAxes est false', () => {
    const chart = makeMockChart({ xMin: -5, xMax: 5, yMin: -10, yMax: 10 });

    const posNoArrows = computeAxisArrowPositions(chart, { highlightZeroAxes: true, arrowsOnZeroAxes: false }, 10);
    assert.equal(posNoArrows.yPos, 320);
    assert.equal(posNoArrows.fillX, 'black');
    assert.deepEqual(posNoArrows.zeroLineX, { x1: 50, x2: 450, y: 170 }); // va jusqu'au bord droit
    assert.equal(posNoArrows.xPos, 50);
    assert.equal(posNoArrows.fillY, 'black');
    assert.deepEqual(posNoArrows.zeroLineY, { x: 250, y1: 320, y2: 20 }); // va jusqu'au bord haut

    const posNoZero = computeAxisArrowPositions(chart, { highlightZeroAxes: false, arrowsOnZeroAxes: true }, 10);
    assert.equal(posNoZero.yPos, 320);
    assert.equal(posNoZero.fillX, 'black');
    assert.equal(posNoZero.zeroLineX, null);
    assert.equal(posNoZero.xPos, 50);
    assert.equal(posNoZero.fillY, 'black');
    assert.equal(posNoZero.zeroLineY, null);
  });

  it('UIManager doit synchroniser arrowsOnZeroAxes et désactiver la sous-option quand highlightZeroAxes est décoché', () => {
    const rowClasses = new Set();
    const elements = {
      'significant-digits-select': { value: '4' },
      'graph-grid-switch': { checked: true },
      'graph-grid-minor-switch': { checked: false },
      'highlight-zero-axes-switch': { checked: true },
      'arrows-on-zero-axes-switch': { checked: true, disabled: false },
      'arrows-on-zero-axes-row': {
        classList: {
          toggle(cls, force) {
            if (force) rowClasses.add(cls);
            else rowClasses.delete(cls);
          }
        }
      },
      'graph-disable-scientific-switch': { checked: false },
      'include-origin-switch': { checked: true },
      'derivative-points-select': { value: '5' },
      'derivate-edges-switch': { checked: false },
      'save-settings-permanently-switch': { checked: false }
    };

    const prevQS = global.__querySelectorOverride;
    const prevGEBI = global.__getElementByIdOverride;
    global.__querySelectorOverride = (sel) => elements[sel.replace(/^#/, '')] || { checked: false, value: '' };
    global.__getElementByIdOverride = (id) => elements[id] || { checked: false, value: '' };

    try {
      const grapher = new Grapher(data, { ...DEFAULT_SETTINGS, highlightZeroAxes: true, arrowsOnZeroAxes: true });
      let redrawCount = 0;
      grapher.chart = {
        update() {},
        redraw() { redrawCount += 1; }
      };
      const calculation = { derivatePoints: 5, derivateEdges: false };
      const ui = new UIManager({}, data, grapher, calculation, { getValue: () => '' }, { update: () => {} });

      assert.equal(ui.readCurrentAppSettings().arrowsOnZeroAxes, true);

      ui.loadSettingsIntoModalUI({ ...DEFAULT_SETTINGS, highlightZeroAxes: false, arrowsOnZeroAxes: false });
      assert.equal(elements['arrows-on-zero-axes-switch'].checked, false);
      assert.equal(elements['arrows-on-zero-axes-switch'].disabled, true);
      assert.equal(rowClasses.has('is-disabled'), true);

      const read = ui.readSettingsFromModal();
      assert.equal(read.arrowsOnZeroAxes, false);

      ui.applySettingsToApp(read);
      assert.equal(grapher.arrowsOnZeroAxes, false);
      assert.ok(redrawCount >= 1);
    } finally {
      global.__querySelectorOverride = prevQS;
      global.__getElementByIdOverride = prevGEBI;
    }
  });
});
