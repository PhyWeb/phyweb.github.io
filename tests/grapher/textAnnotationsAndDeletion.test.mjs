import '../helpers/setup.mjs';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Data from '../../grapher/modules/data.js';
import Grapher from '../../grapher/modules/grapher.js';
import { formatTextAnnotationSVG } from '../../grapher/modules/grapher/annotationsRenderer.js';
import { normalizeTextAnnotationStyle } from '../../grapher/modules/grapher/annotationInteractionUI.js';
import { GRAPHER_TOOL_HINTS } from '../../grapher/modules/grapher/toolsController.js';
import { generatePW, restorePWState } from '../../grapher/modules/io/pwCodec.js';

function createMockSvgEl(meta = {}) {
  const el = {
    ...meta,
    destroyed: false,
    attrs: {},
    cssProps: {},
    clipped: false,
    attr(a) { Object.assign(this.attrs, a); return this; },
    css(c) { Object.assign(this.cssProps, c); return this; },
    add() { return this; },
    clip() { this.clipped = true; return this; },
    getBBox() { return { width: 60, height: 22 }; },
    translate(x, y) { this.tx = x; this.ty = y; return this; },
    destroy() { this.destroyed = true; }
  };
  return el;
}

function createMockChart({ forExport = false, exportTextScale = 1 } = {}) {
  const drawnPaths = [];
  const drawnCircles = [];
  const drawnLabels = [];

  const xAxis = {
    min: 0,
    max: 10,
    getExtremes: () => ({ min: 0, max: 10 }),
    setExtremes: () => {},
    toPixels: (v) => 100 + v * 40,
    toValue: (px) => (px - 100) / 40
  };
  const yAxis = {
    min: 0,
    max: 10,
    getExtremes: () => ({ min: 0, max: 10 }),
    setExtremes: () => {},
    toPixels: (v) => 300 - v * 20,
    toValue: (py) => (300 - py) / 20
  };

  return {
    plotLeft: 100,
    plotTop: 100,
    plotWidth: 400,
    plotHeight: 200,
    options: { chart: { exportTextScale } },
    container: {
      classList: {
        classes: new Set(),
        add(c) { this.classes.add(c); },
        remove(c) { this.classes.delete(c); }
      }
    },
    pointer: {
      getChartPosition: () => ({ left: 0, top: 0 })
    },
    xAxis: [xAxis],
    yAxis: [yAxis],
    series: [
      {
        name: 'U',
        visible: true,
        yAxis: { index: 0 },
        userOptions: { unit: 'V' },
        options: { data: [[0, 0], [5, 5], [10, 10]] }
      }
    ],
    redrawCount: 0,
    redraw() { this.redrawCount++; },
    update() {},
    getSelectedPoints: () => [],
    renderer: {
      forExport,
      path: (d) => {
        const el = createMockSvgEl({ d });
        drawnPaths.push(el);
        return el;
      },
      circle: (cx, cy, r) => {
        const el = createMockSvgEl({ cx, cy, r });
        drawnCircles.push(el);
        return el;
      },
      label: (text, x, y, shape, ax, ay, useHTML) => {
        const el = createMockSvgEl({ text, shape, useHTML });
        drawnLabels.push(el);
        return el;
      },
      rect: () => createMockSvgEl(),
      clipRect: () => createMockSvgEl()
    },
    drawnPaths,
    drawnCircles,
    drawnLabels
  };
}

describe('Grapher - Annotations textuelles (V1) et suppression individuelle', () => {
  let data;
  let grapher;

  beforeEach(() => {
    data = new Data({ significantDigits: 4 });
    const t = data.addCurve('t', 's');
    t.push(0, 5, 10);
    const u = data.addCurve('U', 'V');
    u.push(0, 5, 10);

    grapher = new Grapher(data, { grapherGrid: true });
    grapher.currentXCurve = 't';
    grapher.chart = createMockChart();
  });

  it('index.html expose le bouton #tool-text-annotation dans le menu Outils', () => {
    const html = fs.readFileSync(path.resolve('grapher/index.html'), 'utf8');
    assert.match(html, /id="tool-text-annotation"/);
  });

  it('formatTextAnnotationSVG échappe les balises et convertit les retours à la ligne en <br/>', () => {
    assert.equal(
      formatTextAnnotationSVG('Régime <permanent>\nU & I > 0'),
      'Régime &lt;permanent&gt;<br/>U &amp; I &gt; 0'
    );
  });

  it('normalizeTextAnnotationStyle applique les valeurs par défaut et borne la taille de police', () => {
    assert.deepEqual(normalizeTextAnnotationStyle(null), {
      color: '#1f2937',
      fontSize: 13,
      boxed: true
    });
    assert.deepEqual(normalizeTextAnnotationStyle({ color: '#dc2626', fontSize: 100, boxed: false }), {
      color: '#dc2626',
      fontSize: 32,
      boxed: false
    });
  });

  it('drawAnnotations rend une annotation texte simple et avec flèche en SVG pur (useHTML=false)', () => {
    data.annotations.push(
      {
        id: 'txt-1',
        type: 'text',
        x: 3,
        y: 6,
        anchor: null,
        text: 'Note simple',
        style: { color: '#2563eb', fontSize: 13, boxed: true },
        xCurve: 't'
      },
      {
        id: 'txt-2',
        type: 'text',
        x: 7,
        y: 8,
        anchor: { x: 5, y: 5 },
        text: 'Pic\nprincipal',
        style: { color: '#dc2626', fontSize: 16, boxed: false },
        xCurve: 't'
      },
      {
        id: 'txt-other',
        type: 'text',
        x: 5,
        y: 5,
        anchor: null,
        text: 'Autre axe',
        xCurve: 'autre'
      }
    );

    grapher.drawAnnotations();

    assert.equal(grapher.renderedAnnotations.length, 2);
    assert.equal(grapher.chart.drawnLabels.length, 2);
    assert.equal(grapher.chart.drawnLabels[0].useHTML, false);
    assert.equal(grapher.chart.drawnLabels[0].text, 'Note simple');
    assert.equal(grapher.chart.drawnLabels[1].text, 'Pic<br/>principal');
    assert.equal(grapher.chart.drawnLabels[1].cssProps.color, '#dc2626');
    assert.equal(grapher.chart.drawnLabels[1].cssProps.fontSize, '16px');
    // La flèche de txt-2 produit 1 trait + 1 pointe de flèche = 2 paths clippés
    assert.equal(grapher.chart.drawnPaths.length, 2);
    assert.ok(grapher.chart.drawnPaths.every(p => p.clipped));
  });

  it('drawAnnotations en mode export applique exportTextScale et omet la poignée de sélection', () => {
    data.annotations.push({
      id: 'txt-exp',
      type: 'text',
      x: 7,
      y: 8,
      anchor: { x: 5, y: 5 },
      text: 'Export',
      style: { color: '#1f2937', fontSize: 13, boxed: true },
      xCurve: 't'
    });
    grapher.selectedAnnotationId = 'txt-exp';

    // En mode normal (sélectionné), la poignée d'ancre est dessinée
    grapher.drawAnnotations(grapher.chart);
    assert.equal(grapher.chart.drawnCircles.length, 1);

    // En mode export, aucune poignée n'est dessinée et la police est mise à l'échelle
    const exportChart = createMockChart({ forExport: true, exportTextScale: 1.5 });
    grapher.drawAnnotations(exportChart);
    assert.equal(exportChart.drawnCircles.length, 0);
    assert.equal(exportChart.drawnLabels.length, 1);
    assert.equal(exportChart.drawnLabels[0].cssProps.fontSize, '20px');
  });

  it('ToolsController en mode text ouvre l\'éditeur au clic (sans flèche) et au glisser (avec flèche)', () => {
    const editorCalls = [];
    grapher.openTextAnnotationEditor = (opts) => editorCalls.push(opts);

    grapher.setCrosshairMode('text');
    assert.equal(grapher.crosshairMode, 'text');
    assert.ok(grapher.chart.container.classList.classes.has('chart-free-crosshair'));

    // 1. Clic simple à (px=260, py=200) -> x=4, y=5
    grapher.isDragging = true;
    grapher.mouseDownInfo = { chartX: 260, chartY: 200 };
    grapher.handleMouseUp({ pageX: 261, pageY: 201 });

    assert.equal(editorCalls.length, 1);
    assert.equal(editorCalls[0].anchor, null);
    assert.ok(Math.abs(editorCalls[0].x - 4.025) < 1e-6);
    assert.ok(Math.abs(editorCalls[0].y - 4.95) < 1e-6);

    // 2. Clic-glisser de (260, 200) vers (340, 140) -> aperçu flèche puis éditeur avec anchor
    grapher.isDragging = true;
    grapher.mouseDownInfo = { chartX: 260, chartY: 200 };
    grapher.handleMouseMove({ pageX: 340, pageY: 140 });
    assert.ok(Array.isArray(grapher.tempAnnotation));
    assert.equal(grapher.tempAnnotation.length, 2); // trait + pointe

    grapher.handleMouseUp({ pageX: 340, pageY: 140 });
    assert.equal(grapher.tempAnnotation, null);
    assert.equal(editorCalls.length, 2);
    assert.deepEqual(editorCalls[1].anchor, { x: 4, y: 5 });
    assert.equal(editorCalls[1].x, 6);
    assert.equal(editorCalls[1].y, 8);
  });

  it('removeAnnotation supprime individuellement n\'importe quel type d\'annotation et met à jour l\'UI', () => {
    let clearBtnUpdates = 0;
    grapher.setUIManager({
      updateClearAnnotationsButtonVisibility: () => { clearBtnUpdates++; }
    });

    data.annotations.push(
      { id: 'p1', type: 'point', x: 2, y: 2, xCurve: 't' },
      { id: 's1', type: 'segment', points: [{ x: 1, y: 1 }, { x: 4, y: 4 }], yUnit: 'V', xCurve: 't' },
      { id: 'tg1', type: 'tangent', point: { x: 5, y: 5 }, slope: 1, xCurve: 't' },
      { id: 'txt1', type: 'text', x: 7, y: 7, anchor: null, text: 'Note', xCurve: 't' }
    );

    grapher.selectAnnotation('s1');
    assert.equal(grapher.selectedAnnotationId, 's1');

    const removed = grapher.removeAnnotation('s1');
    assert.equal(removed, true);
    assert.equal(grapher.selectedAnnotationId, null);
    assert.deepEqual(data.annotations.map(a => a.id), ['p1', 'tg1', 'txt1']);
    assert.equal(clearBtnUpdates, 1);
    assert.equal(grapher.chart.redrawCount, 1);

    // Suppression d'un id inexistant retourne false sans effet
    assert.equal(grapher.removeAnnotation('inexistant'), false);
    assert.equal(data.annotations.length, 3);
  });

  it('pwCodec sauvegarde et restaure proprement les annotations textuelles en filtrant les entrées invalides', async () => {
    data.annotations.push(
      {
        id: 'txt-ok',
        type: 'text',
        x: 4,
        y: 6,
        anchor: { x: 2, y: 3 },
        text: 'Point remarquable',
        style: { color: '#16a34a', fontSize: 16, boxed: false },
        xCurve: 't'
      }
    );

    const mockApp = {
      data,
      editor: { getValue: () => '', setValue: () => {} },
      calculation: { angleUnit: 'rad' },
      spreadsheet: { focusFirstCell: () => {}, update: () => {}, setSort: () => {} },
      grapher: {
        currentXCurve: 't',
        hasUserZoom: false,
        orthonormal: false,
        chart: grapher.chart,
        addModelSeries: () => {},
        setXCurve: () => {},
        updateChart: () => {},
        setVisibilityFromList: () => {},
        updateModelVisibility: () => {},
        reorderLegendByVisibility: () => {},
        redrawAllModels: () => {},
        setOrthonormal: () => {}
      },
      uiManager: {
        createModelPanel: () => {},
        updateClearAnnotationsButtonVisibility: () => {},
        updateAutoZoomButtonVisibility: () => {},
        updateOrthonormalButtonState: () => {},
        updateAllModelPanelVisibilityIcons: () => {},
        updateXAxisSelector: () => {},
        updateCalculationUI: () => {},
        updateRecalculateButtonVisibility: () => {},
        updateSortUI: () => {},
        resetZoomUI: () => {}
      }
    };

    const jsonStr = generatePW(mockApp);
    const parsed = JSON.parse(jsonStr);

    // Injecte une annotation texte malformée (texte vide) et une avec style incomplet
    parsed.data.annotations.push(
      { id: 'txt-empty', type: 'text', x: 1, y: 1, text: '   ', xCurve: 't' },
      { id: 'txt-default', type: 'text', x: 8, y: 9, text: 'Sans style', xCurve: 't' }
    );

    await restorePWState(mockApp, parsed);

    assert.equal(mockApp.data.annotations.length, 2);
    assert.equal(mockApp.data.annotations[0].id, 'txt-ok');
    assert.deepEqual(mockApp.data.annotations[0].anchor, { x: 2, y: 3 });
    assert.deepEqual(mockApp.data.annotations[0].style, { color: '#16a34a', fontSize: 16, boxed: false });

    assert.equal(mockApp.data.annotations[1].id, 'txt-default');
    assert.equal(mockApp.data.annotations[1].anchor, null);
    assert.deepEqual(mockApp.data.annotations[1].style, { color: '#1f2937', fontSize: 13, boxed: true });
  });

  it('updateToolBanner affiche le bandeau contextuel pour chaque mode et le masque en mode Naviguer', () => {
    const classes = new Set(['is-hidden']);
    const bannerEl = {
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      }
    };
    const iconEl = { innerHTML: '' };
    const textEl = { innerHTML: '' };

    const prevQS = global.__querySelectorOverride;
    global.__querySelectorOverride = (sel) => {
      if (sel === '#grapher-tool-banner') return bannerEl;
      if (sel === '#grapher-tool-banner-icon') return iconEl;
      if (sel === '#grapher-tool-banner-text') return textEl;
      return prevQS ? prevQS(sel) : null;
    };

    try {
      for (const mode of Object.keys(GRAPHER_TOOL_HINTS)) {
        grapher.updateToolBanner(mode);
        assert.equal(bannerEl.classList.contains('is-hidden'), false, `Bandeau visible pour ${mode}`);
        assert.ok(textEl.innerHTML.includes('<kbd>Échap</kbd>'), `Mention Échap présente pour ${mode}`);
        assert.ok(iconEl.innerHTML.includes(GRAPHER_TOOL_HINTS[mode].icon));
      }

      grapher.updateToolBanner(null);
      assert.equal(bannerEl.classList.contains('is-hidden'), true);
    } finally {
      global.__querySelectorOverride = prevQS;
    }
  });
});
