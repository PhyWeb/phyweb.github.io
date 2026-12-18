import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatNumber } from '../../common/formatter.js';
import { getModelEquationString } from '../../grapher/modules/models/modelDefinitions.js';
import { buildPrintHTML } from '../../grapher/modules/export/printTemplates.js';
import ToolsController from '../../grapher/modules/grapher/toolsController.js';
import AnnotationsRenderer from '../../grapher/modules/grapher/annotationsRenderer.js';
import { buildChartOptions } from '../../grapher/modules/grapher/highchartsSetup.js';

describe('Lot 3 — Sécurité & rendu/export', () => {
  describe('E3 : formatNumber() sur infinis et franchissement de seuil d\'arrondi', () => {
    it('formate Infinity et -Infinity sans produire Infinity·10NaN', () => {
      assert.equal(formatNumber(Infinity, 4), 'Infinity');
      assert.equal(formatNumber(-Infinity, 4), '-Infinity');
      assert.equal(formatNumber(-Infinity, 4, { html: true }), '-Infinity');
    });

    it('utilise la notation scientifique quand l\'arrondi franchit 10^significantDigits', () => {
      assert.equal(formatNumber(9999.9, 4), '1,000·10⁴');
      assert.equal(formatNumber(999.99, 3), '1,00·10³');
    });

    it('déplie les grands nombres quand useScientificNotation est false', () => {
      assert.equal(formatNumber(123456, 4, { useScientificNotation: false }), '123500');
      assert.equal(formatNumber(-123456, 4, { useScientificNotation: false }), '-123500');
    });
  });

  describe('E16 : Échappement HTML/XML (modèles, impression, légende, annotations)', () => {
    it('échappe xTitle, yTitle et noms de paramètres dans getModelEquationString()', () => {
      const html = getModelEquationString('affine', '<x>', '<y>', [{ name: 'a"b', value: 1 }, { name: 'c&d', value: 2 }]);
      assert.equal(html, '&lt;y&gt; = a&quot;b·&lt;x&gt; + c&amp;d');
    });

    it('buildPrintHTML applique exportCurveLabels à l\'équation du modèle et échappe le HTML', () => {
      const html = buildPrintHTML({
        title: 'Export <test>',
        includeGraph: false,
        includeModels: true,
        includeTable: false,
        models: [
          {
            type: 'affine',
            color: '#ff0000',
            x: { title: 't', unit: 's' },
            y: { title: 'U', unit: 'V' },
            parameters: [{ name: 'a', value: 2, unit: 'V/s' }, { name: 'b', value: 1, unit: 'V' }],
            getModelName: () => 'Affine',
            getEquationString: () => 'U = a·t + b'
          }
        ],
        getExportCurveLabel: (t, u) => {
          if (t === 't') return { title: 'Temps<1>', unit: 's' };
          if (t === 'U') return { title: 'u_c', unit: 'V' };
          return { title: t || '', unit: u || '' };
        }
      });
      assert.ok(html.includes('u_c = f(Temps&lt;1&gt;)'));
      assert.ok(html.includes('u_c = a·Temps&lt;1&gt; + b'));
      assert.ok(!html.includes('Temps<1>'));
    });

    it('legend.labelFormatter échappe les titres et unités (écran et export)', () => {
      const opts = buildChartOptions({
        data: { curves: [], settings: { significantDigits: 4 } },
        currentXCurve: 't',
        grapherGrid: true,
        minorGrid: false,
        highlightZeroAxes: false,
        arrowsOnZeroAxes: false,
        disableScientificNotation: false,
        orthonormal: false
      });

      const screenLabel = opts.legend.labelFormatter.call({
        name: 'A<img src=x>',
        userOptions: { unit: 'm&s' },
        chart: { yAxis: [{ exponent: 0 }], renderer: { forExport: false } }
      });
      assert.ok(!screenLabel.includes('<img'));
      assert.ok(screenLabel.includes('A&lt;img src=x&gt; (m&amp;s)'));

      const exportLabel = opts.legend.labelFormatter.call({
        name: 'A<B',
        userOptions: { unit: 'µm&nm' },
        chart: { yAxis: [{ exponent: 0 }], renderer: { forExport: true } }
      });
      assert.equal(exportLabel, 'A&lt;B (µm&amp;nm)');
    });
  });

  describe('E17 : Outils, annotations texte, segments export et mode orthonormé 1:1', () => {
    it('_bindTextAnnotationInteractions ouvre l\'éditeur sur mousedown avec detail === 2', () => {
      const handlers = {};
      const domEl = {
        style: {},
        addEventListener: (type, fn) => { handlers[type] = fn; }
      };
      let opened = null;
      const grapher = {
        crosshairMode: null,
        chart: {
          xAxis: [{ toPixels: (x) => x * 10 }],
          yAxis: [{ toPixels: (y) => y * 10 }]
        },
        openTextAnnotationEditor: (payload) => { opened = payload; }
      };
      const renderer = new AnnotationsRenderer(grapher);
      const ann = { id: 't1', type: 'text', x: 2, y: 3, text: 'Hello' };
      renderer._attachTextInteractionHandlers({ element: domEl }, ann, 'box');

      let stopped = false;
      let prevented = false;
      handlers.mousedown({
        button: 0,
        detail: 2,
        stopPropagation: () => { stopped = true; },
        preventDefault: () => { prevented = true; }
      });

      assert.equal(stopped, true);
      assert.equal(prevented, true);
      assert.equal(opened?.annotation, ann);
      assert.equal(opened?.pixelX, 20);
      assert.equal(opened?.pixelY, 30);
    });

    it('drawAnnotations ne remplace pas yUnit d\'un segment free/B par l\'override de la 1re série A à l\'export', () => {
      const renderedTexts = [];
      const makeEl = (text) => {
        if (text) renderedTexts.push(text);
        return {
          element: { style: {}, addEventListener: () => {} },
          attr: function () { return this; },
          css: function () { return this; },
          add: function () { return this; },
          clip: function () { return this; },
          translate: function () { return this; },
          destroy: () => {},
          getBBox: () => ({ width: 20, height: 10, x: 0, y: 0 })
        };
      };
      const mockChart = {
        plotLeft: 0,
        plotTop: 0,
        plotWidth: 500,
        plotHeight: 400,
        options: {
          chart: {
            exportCurveLabels: {
              t: { title: 't', unit: 's' },
              A: { title: 'A_renommé', unit: 'mV' },
              B: { title: 'B', unit: 'kA' }
            }
          }
        },
        series: [
          { name: 'A', visible: true, yAxis: { index: 0 }, userOptions: { unit: 'V' }, options: { id: 'A' } },
          { name: 'B', visible: true, yAxis: { index: 0 }, userOptions: { unit: 'mA' }, options: { id: 'B' } }
        ],
        xAxis: [{ min: 0, max: 10, toPixels: (x) => x * 50 }],
        yAxis: [{ min: 0, max: 10, toPixels: (y) => 400 - y * 40 }],
        renderer: {
          forExport: true,
          path: () => makeEl(),
          text: (txt) => makeEl(txt),
          label: (txt) => makeEl(txt),
          rect: () => makeEl(),
          circle: () => makeEl()
        }
      };

      const grapher = {
        chart: mockChart,
        currentXCurve: 't',
        selectedAnnotationId: null,
        data: {
          settings: { significantDigits: 4 },
          getCurveByTitle: (name) => ({ title: name, unit: name === 't' ? 's' : (name === 'A' ? 'V' : 'mA') }),
          annotations: [
            { id: 's-free', type: 'segment', xCurve: 't', yUnit: '', points: [{ x: 1, y: 2 }, { x: 3, y: 5 }] },
            { id: 's-b', type: 'segment', xCurve: 't', seriesName: 'B', yUnit: 'mA', points: [{ x: 1, y: 2 }, { x: 3, y: 5 }] }
          ]
        }
      };

      const renderer = new AnnotationsRenderer(grapher);
      renderer.drawAnnotations(mockChart);

      const joined = renderedTexts.join('\n');
      assert.ok(!joined.includes('mV'), `mV de la série A ne doit pas fuiter dans Δy : ${joined}`);
      assert.ok(joined.includes('kA'), `kA de la série B doit être appliqué : ${joined}`);
    });

    it('_findTangentMethodPoints gère X non trié, points null, doublon X et clic sur le saut', () => {
      const controller = new ToolsController({});
      const unsortedData = [
        [8, 12.2],
        null,
        [2, 2.2],
        [0, 2],
        [6, 12],
        [5, 7],
        [4, 2.4],
        [10, 12.4],
        [2, 2.2] // doublon X
      ];
      const series = { options: { data: unsortedData } };
      const res = controller._findTangentMethodPoints({ x: 0, y: 2, series }, 0.1);
      assert.ok(res, 'Doit trouver une seconde tangente même avec X non trié et null');
      assert.equal(res.p1.x, 0);
      assert.ok(res.p2.x >= 6, `p2 devrait être sur la branche après le saut, obtenu x=${res.p2.x}`);

      // Clic exactement sur le point de saut (x = 5, y = 7)
      const onJump = controller._findTangentMethodPoints({ x: 5, y: 7, series }, 5);
      assert.equal(onJump, null);
    });
  });
});
