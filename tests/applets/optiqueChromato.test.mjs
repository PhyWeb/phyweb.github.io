import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  drawLineOnContext,
  createDeferredTextRenderer,
  createCanvasExporter
} from '../../common/canvasUtils.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('Utilitaires Canvas partagés (common/canvasUtils.js)', () => {
  it('drawLineOnContext trace le segment et réinitialise le dash', () => {
    const calls = [];
    const ctx = {
      beginPath: () => calls.push('beginPath'),
      setLineDash: (d) => calls.push(['dash', [...d]]),
      moveTo: (x, y) => calls.push(['moveTo', x, y]),
      lineTo: (x, y) => calls.push(['lineTo', x, y]),
      stroke: () => calls.push('stroke')
    };
    drawLineOnContext(ctx, 10, 20, 30, 40, '#ff0000', 2, [5, 5]);
    assert.equal(ctx.strokeStyle, '#ff0000');
    assert.equal(ctx.lineWidth, 2);
    assert.deepEqual(calls, [
      'beginPath',
      ['dash', [5, 5]],
      ['moveTo', 10, 20],
      ['lineTo', 30, 40],
      'stroke',
      ['dash', []]
    ]);
  });

  it('createDeferredTextRenderer empile les textes et les dessine dans l’ordre puis vide la file', () => {
    const drawn = [];
    const ctx = {
      strokeText: (t, x, y) => drawn.push(['stroke', t, x, y]),
      fillText: (t, x, y) => drawn.push(['fill', t, x, y])
    };
    const { drawText, flushTexts } = createDeferredTextRenderer(ctx, { defaultFont: '14px Arial' });
    drawText('A', 10, 20, '#000');
    drawText('B', 30, 40, '#f00', 'bold 12px Arial', 'center', 'middle', false);

    assert.equal(drawn.length, 0);
    flushTexts();
    assert.deepEqual(drawn, [
      ['stroke', 'A', 10, 20],
      ['fill', 'A', 10, 20],
      ['fill', 'B', 30, 40]
    ]);
    // Un second flush ne redessine rien
    flushTexts();
    assert.equal(drawn.length, 3);
  });

  it('createCanvasExporter restaure l’échelle et l’état emptyGrid même si l’export échoue', () => {
    let scale = 1;
    let emptyGrid = false;
    let exportingHD = false;
    let afterEmptyCalls = 0;
    const notifications = [];

    const canvas = {
      toDataURL: () => { throw new Error('Simulated canvas error'); }
    };

    const exporter = createCanvasExporter({
      canvas,
      getScale: () => scale,
      setScale: (s) => { scale = s; },
      exportScale: 3,
      prepareRender: () => {},
      renderAfterEmpty: () => { afterEmptyCalls++; },
      setEmptyGrid: (v) => { emptyGrid = v; },
      setExportingHD: (v) => { exportingHD = v; },
      downloadFilename: 'test.png',
      emptyDownloadFilename: 'empty.png',
      notify: (msg, type) => notifications.push({ msg, type })
    });

    assert.throws(() => exporter.downloadEmptyGrid(), /Simulated canvas error/);
    assert.equal(scale, 1, 'L’échelle écran doit être restaurée dans finally');
    assert.equal(exportingHD, false, 'isExportingHD doit être restauré dans finally');
    assert.equal(emptyGrid, false, 'isExportingEmptyGrid doit être restauré dans finally');
    assert.equal(afterEmptyCalls, 1, 'renderAfterEmpty doit être appelé dans finally');
  });
});

describe('Outil enseignant : Optique géométrique (applets/optique/index.html)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'applets', 'optique', 'index.html'), 'utf8');

  // Extraire calculateImage depuis le script de optique/index.html pour le tester directement
  function loadCalculateImage() {
    const match = html.match(/function calculateImage\(obj, lens\) \{[\s\S]*?\n    \}/);
    assert.ok(match, 'calculateImage doit exister dans applets/optique/index.html');
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(`${match[0]}\nthis.calculateImage = calculateImage;`, ctx);
    return ctx.calculateImage;
  }

  const calculateImage = loadCalculateImage();

  it('applique la relation de conjugaison de Descartes pour une lentille convergente (objet réel)', () => {
    // OA = -6 cm, f' = +2 cm => 1/OA' = 1/2 - 1/6 = 1/3 => OA' = +3 cm, gamma = -0.5
    const img = calculateImage({ x: -6, y: 2, isInfObject: false }, { x: 0, f: 2 });
    assert.equal(img.isInf, false);
    assert.ok(Math.abs(img.x - 3) < 1e-6);
    assert.ok(Math.abs(img.y - (-1)) < 1e-6);
  });

  it('gère une image virtuelle (objet entre F et O, loupe)', () => {
    // OA = -1 cm, f' = +2 cm => OA' = -2 cm, gamma = +2
    const img = calculateImage({ x: -1, y: 1.5, isInfObject: false }, { x: 0, f: 2 });
    assert.equal(img.isInf, false);
    assert.ok(Math.abs(img.x - (-2)) < 1e-6);
    assert.ok(Math.abs(img.y - 3) < 1e-6);
  });

  it('gère une lentille divergente (f’ < 0)', () => {
    // OA = -6 cm, f' = -3 cm => OA' = -2 cm, gamma = +1/3
    const img = calculateImage({ x: -6, y: 3, isInfObject: false }, { x: 0, f: -3 });
    assert.equal(img.isInf, false);
    assert.ok(Math.abs(img.x - (-2)) < 1e-6);
    assert.ok(Math.abs(img.y - 1) < 1e-6);
  });

  it('gère un objet placé au foyer objet F (image à l’infini)', () => {
    const img = calculateImage({ x: -3, y: 1.5, isInfObject: false }, { x: 0, f: 3 });
    assert.equal(img.isInf, true);
    assert.ok(Math.abs(img.slope - (-0.5)) < 1e-6);
  });

  it('ne produit pas NaN lorsque l’objet est exactement sur le centre optique (p === 0)', () => {
    const img = calculateImage({ x: 0, y: 2, isInfObject: false }, { x: 0, f: 3 });
    assert.equal(img.isInf, false);
    assert.equal(img.x, 0);
    assert.equal(img.y, 2);
    assert.ok(Number.isFinite(img.x) && Number.isFinite(img.y));
  });

  it('gère un objet à l’infini sous incidence θ', () => {
    const img = calculateImage({ isInfObject: true, angle: 45 }, { x: 2, f: 3 });
    assert.equal(img.isInf, false);
    assert.ok(Math.abs(img.x - 5) < 1e-6);
    assert.ok(Math.abs(img.y - 3) < 1e-6);
  });

  it('gère un système à 2 lentilles (L1 -> L2) y compris lorsque A1B1 est un objet virtuel pour L2', () => {
    const l1 = { x: 0, f: 3 };
    const l2 = { x: 4, f: 2 };
    // Objet à -6 => img1 à +6 (donc après L2 à x=4 : objet virtuel p2 = +2)
    const img1 = calculateImage({ x: -6, y: 2, isInfObject: false }, l1);
    assert.ok(Math.abs(img1.x - 6) < 1e-6);
    const img2 = calculateImage(img1, l2);
    // p2 = +2, f2 = +2 => p2' = (2*2)/(2+2) = +1 => img2.x = 5, gamma2 = 0.5, img2.y = (-2) * 0.5 = -1
    assert.ok(Math.abs(img2.x - 5) < 1e-6);
    assert.ok(Math.abs(img2.y - (-1)) < 1e-6);
  });

  it('vérifie les correctifs de rendu 2 lentilles, focale au drag et réinitialisation du format', () => {
    // Classification réelle de A1B1 : doit être entre L1 et L2
    assert.match(html, /img1\.x > state\.l1\.x && img1\.x < state\.l2\.x/);
    // Rayon arrêté à L2 si img1 est au-delà de L2
    assert.match(html, /if \(pxImgX > endX\)/);
    // Drag de F/F' protégé par safeFocal
    assert.match(html, /draggedElement === 'l1_F'\) \{ state\.l1\.f = safeFocal\(/);
    // resetApplet réinitialise le format du canevas
    assert.match(html, /canvasSizeSelect\.value = '18x14'/);
  });
});

describe('Outil enseignant : Chromatographie CCM (applets/chromatographie/index.html)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'applets', 'chromatographie', 'index.html'), 'utf8');

  it('borne les entrées Rf [0, 1], taille [2, 30] et solventH >= 1 pour éviter tout crash canvas', () => {
    assert.match(html, /Math\.max\(0,\s*Math\.min\(1,\s*parsedRf\)\)/);
    assert.match(html, /Math\.max\(2,\s*Math\.min\(30,\s*parsedSize\)\)/);
    assert.match(html, /if\(!isNaN\(val\) && val >= 1\)/);
  });

  it('échappe les noms de pistes dans les attributs HTML et supprime le halo de survol lors d’un export HD', () => {
    assert.match(html, /function escapeAttr\(str\)/);
    assert.match(html, /value="\$\{escapeAttr\(lane\.name\)\}"/);
    assert.match(html, /setExportingHD:\s*\(v\) => \{\s*isExportingHD = v;\s*\}/);
    assert.match(html, /const isHighlighted = !isExportingHD &&/);
  });
});
