import '../helpers/setup.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Data from '../../grapher/modules/data.js';
import App from '../../grapher/modules/app.js';
import Calculation from '../../grapher/modules/calculation.js';
import { parseRW3Buffer } from '../../grapher/modules/io/rw3Codec.js';
import { encodeRW3Bytes } from '../../common/modules/rw3.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_DIR = path.resolve(__dirname, '../fixtures/rw3_corpus');

const corpusFiles = fs.existsSync(CORPUS_DIR)
  ? fs.readdirSync(CORPUS_DIR).filter(f => f.toLowerCase().endsWith('.rw3')).sort()
  : [];

function createRealApp() {
  const data = new Data();
  const calculation = new Calculation({ derivatePoints: 3, derivateEdges: true, angleUnit: 'rad' });
  let editorValue = '';
  const editor = {
    getValue: () => editorValue,
    setValue: (v) => { editorValue = String(v ?? ''); }
  };
  const spreadsheet = {
    build: () => {},
    addCurve: (t, u, s, f, l, m, ty) => data.addCurve(t, u, s, f, l, m, ty),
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
    setXCurve(t) { this.currentXCurve = t; },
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
      for (const s of chartSeries) s.visible = wanted.has(s.name);
    },
    reorderLegendByVisibility: () => {},
    resetZoom: () => {},
    deleteAllCurves() { chartSeries.length = 0; this.currentXCurve = null; },
    deleteCurve() {},
    updateModelVisibility: () => {},
    clearAnnotations: () => {}
  };
  const uiManager = {
    calculationUI: { updateAngleUnitUI: () => {} },
    updateCalculationUI: () => {},
    updateSortUI: () => {},
    updateXAxisSelector: () => {},
    setCalculationsStale: () => {},
    clearModelPanels: () => {},
    updateModelToolVisibility: () => {},
    updateRecalculateButtonVisibility: () => {},
    updateClearAnnotationsButtonVisibility: () => {}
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
  return { app, data, calculation, grapher };
}

describe('Corpus local de fichiers Regressi (.rw3) réels (tests/fixtures/rw3_corpus/)', () => {
  if (corpusFiles.length === 0) {
    it('ignore si aucun fichier local n\'est présent dans tests/fixtures/rw3_corpus/', (t) => {
      t.skip('Dossier local tests/fixtures/rw3_corpus/ absent (ignoré par Git en CI).');
    });
    return;
  }

  for (const filename of corpusFiles) {
    it(`importe, calcule et effectue un round-trip binaire fidèle sur ${filename}`, async () => {
      const buf = fs.readFileSync(path.join(CORPUS_DIR, filename));
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

      const parsed = parseRW3Buffer(ab);
      assert.ok(parsed.columns.length > 0, 'Doit contenir au moins une colonne');
      assert.ok(parsed.pages.length >= 1, 'Doit contenir au moins une page');

      // Vérifie le chargement de toutes les pages du fichier
      for (let pageIndex = 0; pageIndex < parsed.pages.length; pageIndex++) {
        const env = createRealApp();
        await env.app.ioManager.loadRW3File(
          { name: filename, arrayBuffer: async () => ab },
          { pageIndex }
        );
        assert.ok(env.data.curves.length >= parsed.columns.length);

        for (const c of env.data.curves) {
          assert.equal(/^var\d*$/.test(c.title), false, `Nom de repli inattendu "${c.title}"`);
          assert.equal(/[\uFFFD\x00-\x1F\x7F-\x9F]/.test(c.title), false, `Caractère invalide dans "${c.title}"`);
          assert.equal(/[\uFFFD\x00-\x1F\x7F-\x9F]/.test(c.unit || ''), false, `Caractère invalide dans l'unité "${c.unit}"`);
        }

        // Round-trip binaire sur la page 1
        if (pageIndex === 0) {
          const exportedText = env.app.ioManager.generateRW3();
          const exportedBytes = encodeRW3Bytes(exportedText);

          // Vérifie l'absence de séquence UTF-8 0xC2 0xA3
          for (let k = 0; k < exportedBytes.length - 1; k++) {
            assert.notEqual(exportedBytes[k] === 0xC2 && exportedBytes[k + 1] === 0xA3, true);
          }

          const rtAb = exportedBytes.buffer.slice(
            exportedBytes.byteOffset,
            exportedBytes.byteOffset + exportedBytes.byteLength
          );
          const rtEnv = createRealApp();
          await rtEnv.app.ioManager.loadRW3File({ name: `rt_${filename}`, arrayBuffer: async () => rtAb });

          assert.equal(rtEnv.data.curves.length, env.data.curves.length);
          for (let c = 0; c < env.data.curves.length; c++) {
            const origC = env.data.curves[c];
            const rtC = rtEnv.data.curves[c];
            for (let r = 0; r < origC.length; r++) {
              const a = origC[r];
              const b = rtC[r];
              if (a === null || a === undefined || Number.isNaN(a)) {
                assert.equal(b, null);
              } else {
                assert.ok(
                  Math.abs(a - b) <= Math.max(1e-9, Math.abs(a) * 1e-9),
                  `Écart numérique sur ${origC.title}[${r}]: ${a} vs ${b}`
                );
              }
            }
          }
        }
      }
    });
  }
});
