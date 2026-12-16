import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Data from '../../grapher/modules/data.js';
import App from '../../grapher/modules/app.js';
import Calculation from '../../grapher/modules/calculation.js';
import { RW3LoadCancelledError } from '../../grapher/modules/ioManager.js';
import { exportToRW3, Serie } from '../../common/common.js';
import { encodeRW3Bytes } from '../../common/modules/rw3.js';
import {
  makeRegressiBinaryBuffer,
  fixtureChuteLibreIndexed,
  fixtureOptiquePenduleDegres,
  fixtureMultiPagesRC,
  fixtureSyntaxesRegressi
} from '../helpers/rw3Fixtures.mjs';

/**
 * Construit une instance réelle de App + Data + Calculation (math.js réel) + IOManager
 * avec uniquement les stubs DOM/Highcharts minimaux.
 */
function createRealGrapherApp({ promptRW3PageSelection = null } = {}) {
  const data = new Data();
  const calculation = new Calculation({ derivatePoints: 3, derivateEdges: true, angleUnit: 'rad' });

  let editorValue = '';
  const editor = {
    getValue: () => editorValue,
    setValue: (v) => { editorValue = String(v ?? ''); }
  };

  const spreadsheet = {
    build: () => {},
    addCurve: (title, unit, size, fill, line, markers, type) => data.addCurve(title, unit, size, fill, line, markers, type),
    deleteCurve: () => {},
    focusFirstCell: () => {},
    update: () => {}
  };

  const chartSeries = [];
  const grapher = {
    data,
    currentXCurve: null,
    hasUserZoom: false,
    chart: {
      series: chartSeries,
      xAxis: [{ setExtremes: () => {} }],
      yAxis: [{ setExtremes: () => {} }],
      get: () => null,
      redraw: () => {}
    },
    setXCurve(title) {
      this.currentXCurve = title;
    },
    updateChart(yList) {
      const xTitle = this.currentXCurve || data.curves[0]?.title;
      const wanted = Array.isArray(yList) ? new Set(yList) : null;
      chartSeries.length = 0;
      for (const c of data.curves) {
        if (c.title === xTitle) continue;
        chartSeries.push({
          name: c.title,
          visible: wanted ? wanted.has(c.title) : true,
          options: {},
          setVisible(v) { this.visible = Boolean(v); }
        });
      }
    },
    setVisibilityFromList(titles) {
      const wanted = new Set(titles);
      for (const s of chartSeries) {
        s.visible = wanted.has(s.name);
      }
    },
    reorderLegendByVisibility: () => {},
    resetZoom: () => {},
    deleteAllCurves() {
      chartSeries.length = 0;
      this.currentXCurve = null;
    },
    deleteCurve(title) {
      const idx = chartSeries.findIndex(s => s.name === title);
      if (idx !== -1) chartSeries.splice(idx, 1);
    },
    updateModelVisibility: () => {},
    clearAnnotations: () => {}
  };

  let angleUnitUiUpdated = 0;
  const uiManager = {
    calculationUI: {
      updateAngleUnitUI: () => { angleUnitUiUpdated++; }
    },
    updateCalculationUI: () => {},
    updateSortUI: () => {},
    updateXAxisSelector: () => {},
    setCalculationsStale: () => {},
    clearModelPanels: () => {},
    updateModelToolVisibility: () => {},
    updateRecalculateButtonVisibility: () => {},
    updateClearAnnotationsButtonVisibility: () => {},
    ...(promptRW3PageSelection ? { promptRW3PageSelection } : {})
  };

  const app = new App(data, spreadsheet, grapher, calculation, editor, uiManager);
  app.resetSession = () => {
    data.deleteAllCurves();
    data.parameters = {};
    data.models = [];
    data.annotations = [];
    editor.setValue('');
    grapher.deleteAllCurves();
  };

  return { app, data, calculation, editor, grapher, getAngleUnitUiUpdated: () => angleUnitUiUpdated };
}

function bufferToMockFile(buf, name = 'test.rw3') {
  return {
    name,
    type: '',
    arrayBuffer: async () => buf
  };
}

describe('RW3 Intégration End-to-End (App + Data + Calculation + IOManager)', () => {
  it('importe un TP de chute libre (CP1252, variables indicées, doublons constantes) et calcule exactement vX, vY, EC, EP, EM', async () => {
    const { app, data, grapher } = createRealGrapherApp();
    await app.ioManager.loadRW3File(bufferToMockFile(fixtureChuteLibreIndexed(), 'chute.rw3'));

    // Courbes mesurées + calculées présentes
    const titles = data.curves.map(c => c.title);
    for (const expected of ['t', 'x', 'y', 'vX', 'vY', 'EC', 'EP', 'EM']) {
      assert.ok(titles.includes(expected), `Courbe "${expected}" manquante (${titles.join(', ')})`);
    }

    // Constantes scalaires évaluées avec unités
    assert.equal(data.parameters.m.value, 0.2);
    assert.equal(data.parameters.m.unit, 'kg');
    assert.equal(data.parameters.g.value, 9.81);

    // Vérifications numériques : x(t) = 2*t => vX = 2.0 m/s
    const vX = data.getCurveByTitle('vX');
    assert.equal(vX.unit, 'm.s⁻¹');
    assert.ok(Math.abs(vX[2] - 2.0) < 1e-6, `vX attendu ~2.0, obtenu ${vX[2]}`);

    // Conservation de l'énergie mécanique : Em = Ec + Ep ~ 0.2*9.81*2 + 0.5*0.2*4 = 4.324 J
    const em = data.getCurveByTitle('EM');
    assert.equal(em.unit, 'J');
    assert.ok(Math.abs(em[2] - 4.324) < 0.05, `EM attendu ~4.324 J, obtenu ${em[2]}`);

    // Graphe configuré selon GRAPHE VAR (X = t, Y visibles = EC, EP, EM)
    assert.equal(grapher.currentXCurve, 't');
    const visibleY = grapher.chart.series.filter(s => s.visible).map(s => s.name);
    assert.deepEqual(visibleY, ['EC', 'EP', 'EM']);
  });

  it('synchronise TRIGO=1 (degrés) et évalue sin(30°) = 0.5 sur le pendule / optique', async () => {
    const { app, data, calculation, grapher, getAngleUnitUiUpdated } = createRealGrapherApp();
    await app.ioManager.loadRW3File(bufferToMockFile(fixtureOptiquePenduleDegres(), 'pendule.rw3'));

    assert.equal(calculation.angleUnit, 'deg');
    assert.ok(getAngleUnitUiUpdated() >= 1);

    const sinTheta = data.getCurveByTitle('sinTheta');
    assert.ok(sinTheta, 'La courbe sinTheta doit être calculée');
    assert.ok(Math.abs(sinTheta[0] - 0) < 1e-9);
    assert.ok(Math.abs(sinTheta[1] - 0.5) < 1e-9, `sin(30°) doit valoir 0.5, obtenu ${sinTheta[1]}`);
    assert.ok(Math.abs(sinTheta[2] - 1.0) < 1e-9);

    assert.equal(data.parameters.R.value, 4700);
    assert.equal(data.parameters.R.unit, 'Ω');
    assert.equal(grapher.currentXCurve, 't');
    assert.deepEqual(grapher.chart.series.filter(s => s.visible).map(s => s.name), ['theta', 'sinTheta']);
  });

  it('évalue les syntaxes mathématiques Regressi (**, sqr, integ, tg, arctg, sh/ch/th, lg, ent, sign, d/dt, diff2) malgré une ligne FOR exotique', async () => {
    const { app, data } = createRealGrapherApp();
    await app.ioManager.loadRW3File(bufferToMockFile(fixtureSyntaxesRegressi(), 'syntaxes.rw3'));

    // p1 = t**2 et p2 = sqr(t) : [0, 1, 4, 9, 16]
    assert.deepEqual(Array.from(data.getCurveByTitle('p1')), [0, 1, 4, 9, 16]);
    assert.deepEqual(Array.from(data.getCurveByTitle('p2')), [0, 1, 4, 9, 16]);

    // vit = d(y)/d(t) sur y = t² => à t=2, vit = 4
    assert.ok(Math.abs(data.getCurveByTitle('vit')[2] - 4) < 1e-6);

    // acc = diff(y, t, 2) sur y = t² => à t=2, acc = 2
    assert.ok(Math.abs(data.getCurveByTitle('acc')[2] - 2) < 1e-6);

    // prim = integ(y, t) existe et est croissante
    const prim = data.getCurveByTitle('prim');
    assert.equal(prim[0], 0);
    assert.ok(prim[4] > prim[2] && prim[2] > 0);

    // Fonctions scalaires Regressi
    assert.ok(Math.abs(data.parameters.valTg.value - Math.tan(0.5)) < 1e-9);
    assert.ok(Math.abs(data.parameters.valArctg.value - Math.PI / 4) < 1e-9);
    assert.equal(data.parameters.valSh.value, 0);
    assert.equal(data.parameters.valCh.value, 1);
    assert.equal(data.parameters.valTh.value, 0);
    assert.ok(Math.abs(data.parameters.valLg.value - 2) < 1e-9);
    assert.equal(data.parameters.valEnt.value, 3);
    assert.deepEqual(Array.from(data.getCurveByTitle('valSign')), [-1, -1, 1, 1, 1]);
  });

  it('gère le choix de page sur un fichier multi-pages et préserve la session si l\'utilisateur annule', async () => {
    // 1. Sélection de la page 3 (index 2)
    let receivedPages = null;
    const { app, data } = createRealGrapherApp({
      promptRW3PageSelection: async (pages) => {
        receivedPages = pages;
        return 2;
      }
    });

    await app.ioManager.loadRW3File(bufferToMockFile(fixtureMultiPagesRC(), 'rc_multi.rw3'));
    assert.equal(receivedPages.length, 3);
    assert.equal(data.getCurveByTitle('t').length, 4);
    assert.equal(data.parameters.R.value, 4700);
    assert.equal(data.parameters.C.value, 22);
    const iCurve = data.getCurveByTitle('i');
    assert.ok(Math.abs(iCurve[0] - 5.0 / 4700) < 1e-9);

    // 2. Annulation du choix : ne doit pas écraser la session existante
    app.uiManager.promptRW3PageSelection = async () => null;
    await assert.rejects(
      () => app.ioManager.loadRW3File(bufferToMockFile(fixtureMultiPagesRC(), 'rc_multi.rw3')),
      (err) => err instanceof RW3LoadCancelledError && err.isCancelled === true
    );
    assert.equal(data.parameters.R.value, 4700, 'La session existante doit rester intacte après annulation');
  });

  it('Round-Trip Grapher -> generateRW3 -> encodeRW3Bytes -> loadRW3File -> Grapher', async () => {
    const src = createRealGrapherApp();
    src.calculation.angleUnit = 'deg';
    const t = src.app.addCurve('t', 'µs'); t.push(0, 1.5, 3.0);
    const u = src.app.addCurve('U', 'V'); u.push(1.25, null, 4.75);
    const r = src.app.addCurve('R', 'Ω'); r.push(100, 200, 300);
    src.grapher.setXCurve('t');
    src.grapher.updateChart(['U']);

    const rw3Text = src.app.ioManager.generateRW3();
    const bytes = encodeRW3Bytes(rw3Text);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const dst = createRealGrapherApp();
    await dst.app.ioManager.loadRW3File(bufferToMockFile(ab, 'roundtrip.rw3'));

    assert.equal(dst.calculation.angleUnit, 'deg');
    assert.deepEqual(dst.data.curves.map(c => c.title), ['t', 'U', 'R']);
    assert.deepEqual(dst.data.curves.map(c => c.unit), ['µs', 'V', 'Ω']);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('t')), [0, 1.5, 3.0]);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('U')), [1.25, null, 4.75]);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('R')), [100, 200, 300]);
    assert.equal(dst.grapher.currentXCurve, 't');
    assert.deepEqual(dst.grapher.chart.series.filter(s => s.visible).map(s => s.name), ['U']);
  });

  it('Round-Trip Tracker (2 objets dont 1 occulté) -> exportToRW3 -> loadRW3File -> Grapher sans décalage', async () => {
    const t = new Serie('t', 's'); t.type = 'x'; t.setData([0, 0.04, 0.08]);
    const x1 = new Serie('x1', 'm'); x1.type = 'y'; x1.setData([0.1, 0.2, 0.3]);
    const x2 = new Serie('x2', 'm'); x2.type = 'y'; x2.setData([0.5, '', 0.7]);

    const rw3Text = exportToRW3([t, x1, x2], false, 'Pointage PhyWeb Tracker');
    const bytes = encodeRW3Bytes(rw3Text);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const dst = createRealGrapherApp();
    await dst.app.ioManager.loadRW3File(bufferToMockFile(ab, 'tracker.rw3'));

    assert.deepEqual(Array.from(dst.data.getCurveByTitle('t')), [0, 0.04, 0.08]);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('x1')), [0.1, 0.2, 0.3]);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('x2')), [0.5, null, 0.7]);
    assert.equal(dst.grapher.currentXCurve, 't');
    assert.deepEqual(dst.grapher.chart.series.filter(s => s.visible).map(s => s.name), ['x1', 'x2']);
  });

  it('Round-Trip Audio (signal + FFT de longueurs différentes) -> exportToRW3 -> loadRW3File -> Grapher', async () => {
    const t = new Serie('Temps', 's'); t.type = 'x'; t.setData([0, 0.001, 0.002, 0.003, 0.004]);
    const a = new Serie('Amplitude', 'u.a.'); a.type = 'y'; a.setData([0, 0.5, 1, 0.5, 0]);
    const f = new Serie('Fréquence', 'Hz'); f.setData([0, 250]);
    const s = new Serie('AmplitudeSpectrale', 'u.a.'); s.setData([0.1, 0.9]);

    const rw3Text = exportToRW3([t, a, f, s], false, 'Enregistrement PhyWeb Audio');
    const bytes = encodeRW3Bytes(rw3Text);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const dst = createRealGrapherApp();
    await dst.app.ioManager.loadRW3File(bufferToMockFile(ab, 'audio.rw3'));

    assert.deepEqual(dst.data.curves.map(c => c.title), ['Temps', 'Amplitude', 'Frequence', 'AmplitudeSpectrale']);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('Frequence')), [0, 250, null, null, null]);
    assert.deepEqual(Array.from(dst.data.getCurveByTitle('AmplitudeSpectrale')), [0.1, 0.9, null, null, null]);
  });

  it('supporte les fichiers EXAO volumineux (50 000 lignes x 4 colonnes) en import et export rapidement', async () => {
    const N = 50000;
    const lines = [
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£4 NOM VAR',
      't', 'U1', 'U2', 'I',
      '£4 GENRE VAR',
      '0', '0', '0', '0',
      '£4 UNITE VAR',
      's', 'V', 'V', 'A',
      '£1 PAGE COMMENT',
      'Acquisition EXAO',
      `&${N} VALEUR VAR`
    ];
    for (let i = 0; i < N; i++) {
      lines.push(`${(i * 0.0001).toFixed(4).replace('.', ',')}\t${(Math.sin(i * 0.01)).toFixed(4).replace('.', ',')}\t1,23\t0,05`);
    }

    const buf = makeRegressiBinaryBuffer(lines);
    const dst = createRealGrapherApp();
    const startImport = Date.now();
    await dst.app.ioManager.loadRW3File(bufferToMockFile(buf, 'exao_50k.rw3'));
    const elapsedImport = Date.now() - startImport;

    assert.equal(dst.data.getCurveByTitle('t').length, N);
    assert.equal(dst.data.getCurveByTitle('I')[N - 1], 0.05);
    assert.ok(elapsedImport < 5000, `Import 50 000 lignes trop lent (${elapsedImport} ms)`);

    const startExport = Date.now();
    const exportedText = dst.app.ioManager.generateRW3();
    const exportedBytes = encodeRW3Bytes(exportedText);
    const elapsedExport = Date.now() - startExport;

    assert.ok(exportedBytes.byteLength > 500000);
    assert.ok(elapsedExport < 5000, `Export 50 000 lignes trop lent (${elapsedExport} ms)`);
  });

  it('évalue aussi les variantes de dérivée seconde deriv2(y, t) et d²(y)/d(t)²', async () => {
    const buf = makeRegressiBinaryBuffer([
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£2 NOM VAR',
      't', 'y',
      '£2 GENRE VAR',
      '0', '0',
      '£2 UNITE VAR',
      's', 'm',
      '£2 MEMO GRANDEURS',
      'a1 = deriv2(y, t)',
      'a2 = d²(y)/d(t)²',
      '£1 PAGE COMMENT',
      '',
      '&5 VALEUR VAR',
      '0\t0',
      '1\t1',
      '2\t4',
      '3\t9',
      '4\t16'
    ]);

    const { app, data } = createRealGrapherApp();
    await app.ioManager.loadRW3File(bufferToMockFile(buf, 'deriv2.rw3'));

    assert.ok(Math.abs(data.getCurveByTitle('a1')[2] - 2) < 1e-6);
    assert.ok(Math.abs(data.getCurveByTitle('a2')[2] - 2) < 1e-6);
  });

  it('évalue correctement les formules Regressi portant un suffixe _unité en fin d\'expression (diff()_m/s, v^2_J, 9.81_m.s⁻²)', async () => {
    const buf = makeRegressiBinaryBuffer([
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£5 NOM VAR',
      't',
      'x',
      'v_x',
      'Ec',
      'c',
      '£5 GENRE VAR',
      '0',
      '0',
      '2',
      '1',
      '1',
      '£5 UNITE VAR',
      's',
      'm',
      '',
      '',
      'mol L⁻¹',
      '£1 TRIGO',
      '0',
      '£5 MEMO GRANDEURS',
      'm = 0.5_kg',
      'g = 9.81_m.s⁻²',
      'v_x = diff(x, t)_m/s',
      'Ec = 0.5 * m * v_x^2_J',
      'c = x / 2',
      '£1 PAGE COMMENT',
      '',
      '&3 VALEUR VAR',
      '0\t0',
      '1\t2',
      '2\t4'
    ]);

    const { app, data } = createRealGrapherApp();
    await app.ioManager.loadRW3File(bufferToMockFile(buf, 'unites_memo.rw3'));

    assert.equal(data.parameters.m.value, 0.5);
    assert.equal(data.parameters.m.unit, 'kg');
    assert.equal(data.parameters.g.value, 9.81);
    assert.equal(data.parameters.g.unit, 'm.s⁻²');

    const vX = data.getCurveByTitle('vX');
    assert.equal(vX.unit, 'm/s');
    assert.ok(Math.abs(vX[1] - 2) < 1e-6);

    const ec = data.getCurveByTitle('Ec');
    assert.equal(ec.unit, 'J');
    assert.ok(Math.abs(ec[1] - 1) < 1e-6);

    const c = data.getCurveByTitle('c');
    assert.equal(c.unit, 'mol.L⁻¹');
    assert.equal(c[1], 1);
  });
});
