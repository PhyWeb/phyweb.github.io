import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import MEASUREMENT from '../../tracker/modules/measurement.js';
import { exportToPW, Serie } from '../../common/common.js';
import IOManager from '../../grapher/modules/ioManager.js';
import Data from '../../grapher/modules/data.js';
import Grapher from '../../grapher/modules/grapher.js';
import Calculation from '../../grapher/modules/calculation.js';

function createGrapherHarness() {
  const mockSeries = [];
  const xAxis = {
    isXAxis: true,
    index: 0,
    min: 0,
    max: 10,
    userMin: undefined,
    userMax: undefined,
    getExtremes() { return { min: this.min, max: this.max, userMin: this.userMin, userMax: this.userMax }; },
    setExtremes(min, max) { this.userMin = min; this.userMax = max; }
  };
  const yAxis = {
    isXAxis: false,
    index: 0,
    min: 0,
    max: 20,
    userMin: undefined,
    userMax: undefined,
    getExtremes() { return { min: this.min, max: this.max, userMin: this.userMin, userMax: this.userMax }; },
    setExtremes(min, max) { this.userMin = min; this.userMax = max; }
  };

  const mockChart = {
    series: mockSeries,
    xAxis: [xAxis],
    yAxis: [yAxis],
    get(id) { return mockSeries.find((s) => s.options?.id === id); },
    addSeries(options) {
      const s = {
        name: options.name,
        options,
        data: options.data,
        visible: options.visible !== undefined ? options.visible : true,
        userOptions: options,
        setData(d) { this.data = d; this.options.data = d; },
        setVisible(v) { this.visible = v; this.options.visible = v; },
        remove() {
          const i = mockSeries.indexOf(this);
          if (i !== -1) mockSeries.splice(i, 1);
        },
        update(opt) { Object.assign(this.options, opt); }
      };
      mockSeries.push(s);
      return s;
    },
    redraw() {},
    update() {}
  };

  const data = new Data({ significantDigits: 4 });
  let editorCode = '';

  const grapher = {
    chart: mockChart,
    currentXCurve: null,
    hasUserZoom: false,
    setXCurve(title) { this.currentXCurve = title; },
    updateChart() {
      if (!this.chart || !this.currentXCurve) return;
      data.curves.forEach((curve) => {
        if (curve.title === this.currentXCurve) return;
        if (!mockChart.series.some((s) => s.name === curve.title)) {
          mockChart.addSeries({
            name: curve.title,
            data: Array.from(curve),
            color: curve.color,
            visible: true
          });
        }
      });
    },
    setVisibilityFromList(titles) {
      const set = new Set(titles);
      mockChart.series
        .filter((s) => !s.options.id?.startsWith('model-'))
        .forEach((s) => s.setVisible(set.has(s.name)));
    },
    addModelSeries(model) { Grapher.prototype.addModelSeries.call(this, model); },
    updateModelVisibility() {},
    reorderLegendByVisibility() {},
    resetZoom() {
      this.hasUserZoom = false;
      mockChart.xAxis[0].setExtremes(null, null);
      mockChart.yAxis[0].setExtremes(null, null);
    },
    clearAllAnnotations() { data.annotations = []; },
    deleteAllCurves() {
      mockSeries.length = 0;
      this.currentXCurve = null;
      this.hasUserZoom = false;
    }
  };

  const editor = {
    getValue: () => editorCode,
    setValue: (v) => { editorCode = v; }
  };

  const uiManager = {
    createModelPanel() {},
    updateCalculationUI() {},
    updateAllModelPanelVisibilityIcons() {},
    updateRecalculateButtonVisibility() {},
    updateModelToolVisibility() {},
    updateClearAnnotationsButtonVisibility() {},
    updateSortUI() {},
    updateXAxisSelector() {},
    resetZoomUI() {},
    resetSavedState() {},
    updateCurveList() {},
    updateModelList() {},
    updateModelDropdowns() {},
    updateCurvesDropdown() {},
    updateConstantsDropdown() {},
    updateXVariableSelector() {},
    updateAll() {},
    updateCalcDropdowns() {},
    hideStartupModal() {},
    markAsSaved() {},
    showToast() {}
  };

  const spreadsheet = {
    focusFirstCell() {},
    update() {},
    clear() {}
  };

  const calculation = new Calculation({ significantDigits: 4, angleUnit: 'rad' });

  const app = {
    data,
    grapher,
    uiManager,
    spreadsheet,
    editor,
    calculation,
    addCurve(title, unit, values) {
      const c = data.addCurve(title, unit);
      if (Array.isArray(values)) c.push(...values);
      return c;
    },
    applyCalculation() {},
    resetSession() {
      grapher.clearAllAnnotations();
      data.curves = [];
      data.parameters = {};
      data.models = [];
      grapher.deleteAllCurves();
      editor.setValue('');
    }
  };

  const ioManager = new IOManager(app);
  app.ioManager = ioManager;

  return { app, data, ioManager, calculation, grapher, editor };
}

function makeSerie(title, unit, values, type = 'y') {
  const s = new Serie(title, unit, type);
  values.forEach((v) => s.push(v));
  return s;
}

describe('Parcours inter-applications bout-en-bout (Tracker / Audio -> Grapher)', () => {
  const originalQS = global.__querySelectorOverride;
  const originalQSA = global.__querySelectorAllOverride;

  beforeEach(() => {
    const inputs = {
      '#distance-input': { value: '2', classList: { add() {}, remove() {}, contains: () => false } },
      '#scale-input': { value: '2', classList: { add() {}, remove() {}, contains: () => false } },
      '#unit-select': { value: 'm' },
      '#origin-frame-input': { value: '1' }
    };
    global.__querySelectorOverride = (sel) => {
      if (inputs[sel]) return inputs[sel];
      return {
        value: '',
        textContent: '',
        innerHTML: '',
        checked: false,
        style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        appendChild() {}
      };
    };
    global.__querySelectorAllOverride = () => [];
    global.document.getElementById = (id) => global.__querySelectorOverride(`#${id}`);
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQS;
    global.__querySelectorAllOverride = originalQSA;
  });

  it('Parcours Élève : Tracker (étalonnage + pointage chute parabolique) -> .pw -> Grapher -> calcul dérivée vx = diff(x, t) -> sauvegarde & rechargement .pw', async () => {
    // 1. Pointage dans Tracker (5 images, dt = 0.1 s, aspect 1:1, largeur totale = 2 m)
    const measurement = new MEASUREMENT();
    const fakePlayer = { setFrame() {} };
    measurement.init(
      {
        width: 1000,
        height: 1000,
        duration: 500,
        frames: [{}, {}, {}, {}, {}],
        timestamps: [0, 0.1, 0.2, 0.3, 0.4]
      },
      fakePlayer
    );
    measurement.scale.origin = { type: 'topright', x: 0, y: 1 };
    measurement.scale.scaleSegment = { x1: 0, y1: 1, x2: 1, y2: 1 }; // Toute la largeur = 2 m
    document.querySelector('#scale-input').value = '2';
    measurement.scale.update(measurement.aspectRatio, 2);

    // Mouvement uniforme en x (vx = 2 m/s => x = 2t) et chute en y (y = 1.5 - 4.9 t^2)
    const times = [0, 0.1, 0.2, 0.3, 0.4];
    times.forEach((t, idx) => {
      const xMeters = 2 * t;
      const yMeters = 1.5 - 4.9 * t * t;
      measurement.changeValue(idx, 0, xMeters / 2, 1 - yMeters / 2);
    });

    // 2. Export .pw depuis Tracker (tel que envoyé par ExchangeManager.sendToGrapher)
    const trackerSeries = measurement.getExportSeries();
    const pwFromTracker = exportToPW(trackerSeries, { rowMustBeComplete: true }, 'Tracker', '// Pointage PhyWeb Tracker');

    // 3. Réception dans Grapher
    const { data, ioManager, calculation, editor } = createGrapherHarness();
    await ioManager.loadPWFromString(pwFromTracker);

    assert.equal(data.curves.length, 3, 'Grapher doit contenir t, x et y');
    assert.deepEqual(data.curves.map((c) => c.title), ['t', 'x', 'y']);
    assert.equal(data.curves[0].unit, 's');
    assert.equal(data.curves[1].unit, 'm');
    assert.equal(data.curves[2].unit, 'm');
    assert.equal(data.curves[0].length, 5);
    assert.ok(Math.abs(data.curves[1][4] - 0.8) < 1e-3, `x(0.4s) attendu 0.8 m, obtenu ${data.curves[1][4]}`);

    // 4. L'élève calcule la vitesse vx = diff(x, t) dans Grapher
    const scope = {};
    data.curves.forEach((c) => { scope[c.title] = Array.from(c); });
    const calcResult = calculation.evaluateBlock(
      [{ variableName: 'vx', unit: 'm/s', expression: 'diff(x, t)' }],
      scope
    );
    assert.equal(calcResult.errors.length, 0, `Le calcul de dérivée doit réussir : ${JSON.stringify(calcResult.errors)}`);
    const vxValues = calcResult.results.find((r) => r.variableName === 'vx');
    assert.ok(vxValues, 'La série calculée vx doit être produite');
    assert.equal(vxValues.unit, 'm/s');
    const vxCurve = data.addCurve(vxValues.variableName, vxValues.unit);
    vxCurve.push(...vxValues.data);
    assert.ok(Math.abs(vxCurve[2] - 2.0) < 1e-2, `vx(0.2s) attendu ~2.0, obtenu ${vxCurve[2]}`);

    // 5. Sauvegarde de la session Grapher (.pw) et réouverture
    editor.setValue('vx_m/s = diff(x, t)');
    const savedPw = ioManager.generatePW();
    const harness2 = createGrapherHarness();
    await harness2.ioManager.loadPWFromString(savedPw);

    assert.ok(harness2.data.curves.find((c) => c.title === 't'));
    assert.ok(harness2.data.curves.find((c) => c.title === 'x'));
    assert.ok(harness2.data.curves.find((c) => c.title === 'y'));
    assert.ok(harness2.data.curves.find((c) => c.title === 'vx'), 'La grandeur calculée vx doit être conservée après sauvegarde/réouverture .pw');
  });

  it('Parcours Élève : Tracker multi-objets (2 points/image avec point masqué) -> .pw -> Grapher', async () => {
    const measurement = new MEASUREMENT();
    const fakePlayer = { setFrame() {}, resetCurrentPoint() {}, draw() {} };
    measurement.init(
      {
        width: 1000,
        height: 1000,
        duration: 300,
        frames: [{}, {}, {}],
        timestamps: [0, 0.1, 0.2]
      },
      fakePlayer
    );
    measurement.setPointPerFrame(2, fakePlayer);
    measurement.scale.origin = { type: 'topright', x: 0, y: 1 };
    measurement.scale.scaleSegment = { x1: 0, y1: 1, x2: 1, y2: 1 }; // Largeur = 2 m
    document.querySelector('#scale-input').value = '2';
    measurement.scale.update(measurement.aspectRatio, 2);

    // Frame 0 : 2 objets
    measurement.changeValue(0, 0, 0.1, 0.5);
    measurement.changeValue(0, 1, 0.4, 0.5);
    // Frame 1 : objet 1 non pointé (null), objet 2 pointé
    measurement.changeValue(1, 1, 0.6, 0.5);
    // Frame 2 : 2 objets
    measurement.changeValue(2, 0, 0.3, 0.5);
    measurement.changeValue(2, 1, 0.8, 0.5);

    const pw = exportToPW(measurement.getExportSeries(), { rowMustBeComplete: false }, 'Tracker', '// Multi-objets');
    const { data, ioManager } = createGrapherHarness();
    await ioManager.loadPWFromString(pw);

    assert.deepEqual(data.curves.map((c) => c.title), ['t', 'x1', 'y1', 'x2', 'y2']);
    assert.equal(data.curves[0].length, 3);
    assert.equal(data.curves[1][1], null, 'Le point masqué sur x1 doit rester null dans Grapher');
    assert.ok(Math.abs(data.curves[3][1] - 1.2) < 1e-3, `x2 sur frame 1 attendu 1.2 m, obtenu ${data.curves[3][1]}`);
  });

  it('Parcours Élève : Tracker copie presse-papiers (TSV) -> Collage dans Grapher', async () => {
    let copiedText = '';
    const prevNavigator = global.navigator;
    Object.defineProperty(global, 'navigator', {
      value: {
        clipboard: {
          writeText: async (text) => { copiedText = text; }
        }
      },
      configurable: true
    });

    try {
      const measurement = new MEASUREMENT();
      measurement.init(
        {
          width: 1000,
          height: 1000,
          duration: 300,
          frames: [{}, {}, {}],
          timestamps: [0, 0.05, 0.10]
        },
        { setFrame() {} }
      );
      measurement.scale.origin = { type: 'topright', x: 0, y: 1 };
      measurement.scale.scaleSegment = { x1: 0, y1: 1, x2: 1, y2: 1 }; // Largeur = 2 m
      document.querySelector('#scale-input').value = '2';
      measurement.scale.update(measurement.aspectRatio, 2);

      measurement.changeValue(0, 0, 0, 1);
      measurement.changeValue(1, 0, 0.25, 0.75);
      measurement.changeValue(2, 0, 0.5, 0.5);

      await measurement.exportToClipboard();
      assert.ok(copiedText.includes('\t'), 'Le format presse-papiers doit être du TSV');

      const { data, ioManager } = createGrapherHarness();
      const tsvFile = new File([copiedText], 'clipboard.tsv', { type: 'text/tab-separated-values' });
      await ioManager.loadCSVFile(tsvFile);
      assert.equal(data.curves.length, 3);
      assert.equal(data.curves[0].length, 3);
      assert.ok(Math.abs(data.curves[1][2] - 1.0) < 1e-3);
      assert.ok(Math.abs(data.curves[2][2] - 1.0) < 1e-3);
    } finally {
      Object.defineProperty(global, 'navigator', { value: prevNavigator, configurable: true });
    }
  });

  it('Parcours Élève : Audio (mode Complet : signal temporel + spectre FFT de longueurs différentes) -> .pw -> Grapher', async () => {
    const timeSeries = makeSerie('Temps', 's', [0, 0.001, 0.002, 0.003, 0.004, 0.005], 'x');
    const ampSeries = makeSerie('Amplitude', 'u.a.', [0, 0.866, 0.866, 0, -0.866, -0.866], 'y');
    const freqSeries = makeSerie('Fréquence', 'Hz', [0, 220, 440, 880], 'x');
    const specSeries = makeSerie('AmplitudeSpectrale', 'u.a.', [0.01, 0.05, 1.0, 0.15], 'y');

    const pwFromAudio = exportToPW(
      [timeSeries, ampSeries, freqSeries, specSeries],
      { rowMustBeComplete: false },
      'Audio',
      '// Enregistrement PhyWeb Audio'
    );

    const { data, ioManager } = createGrapherHarness();
    await ioManager.loadPWFromString(pwFromAudio);

    assert.equal(data.curves.length, 4);
    assert.deepEqual(data.curves.map((c) => c.title), ['Temps', 'Amplitude', 'Fréquence', 'AmplitudeSpectrale']);
    assert.equal(data.curves[0].length, 6);
    assert.equal(data.curves[2].length, 4);
    assert.equal(data.curves[3][2], 1.0, 'Le pic fondamental à 440 Hz doit être préservé');
  });
});
