import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const { collectCoreAssets } = require('../../scripts/sync-sw-assets.js');

function readSwCoreAssets() {
  const swContent = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf-8');
  const blockMatch = swContent.match(/const CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(blockMatch, 'CORE_ASSETS introuvable dans sw.js');
  return Array.from(blockMatch[1].matchAll(/['"]([^'"]+)['"]/g), (m) => m[1]);
}

describe('Service Worker (sw.js) — Pré-cache hors-ligne PWA', () => {
  it('CORE_ASSETS dans sw.js est synchronisé avec les fichiers web du projet', () => {
    const actual = readSwCoreAssets();
    const expected = collectCoreAssets(rootDir);
    assert.deepEqual(
      actual,
      expected,
      'CORE_ASSETS dans sw.js n\'est pas à jour. Exécutez : node scripts/sync-sw-assets.js'
    );
  });

  it('ne contient aucun doublon ni vidéo de démo Tracker (gérées dans VIDEO_CACHE_NAME)', () => {
    const assets = readSwCoreAssets();
    assert.equal(new Set(assets).size, assets.length, 'Doublon détecté dans CORE_ASSETS');
    const leakedVideos = assets.filter((a) => /^(\.\/)?tracker\/assets\/(?!list\.json$)/i.test(a));
    assert.deepEqual(leakedVideos, [], `Médias Tracker présents dans CORE_ASSETS : ${leakedVideos.join(', ')}`);
  });

  it('pré-cache les scripts, workers, notices et dépendances critiques de chaque application', () => {
    const assets = new Set(readSwCoreAssets());
    const required = [
      './',
      './index.html',
      './home.js',
      './activites/',
      './grapher/',
      './grapher/main.js',
      './grapher/modules/fitter.worker.js',
      './tracker/',
      './tracker/main.js',
      './tracker/assets/list.json',
      './audio/',
      './audio/main.js',
      './audio/modules/processor-node.js',
      './audio/lib/highcharts_old/highcharts.js',
      './assets/notices/tracker/',
      './assets/notices/tracker/index.html',
      './common/papaparse/papaparse.esm.js',
      './common/modules/ExchangeManager.js',
      './common/diagram/editorBootstrap.js',
      './applets/chromatographie/index.html',
      './applets/electricite/main.js',
      './applets/force/game.js',
      './applets/optique/index.html',
      './applets/schemas/main.js',
      './applets/spectres/main.js',
      './applets/tableau/game.js',
    ];
    const missing = required.filter((item) => !assets.has(item));
    assert.deepEqual(missing, [], `Ressources critiques absentes de CORE_ASSETS : ${missing.join(', ')}`);
  });

  it('pré-cache par lots bornés pour éviter la saturation des connexions', () => {
    const swContent = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf-8');
    assert.match(swContent, /const PRECACHE_CONCURRENCY\s*=\s*\d+/);
    assert.match(swContent, /async function precacheCoreAssets\(cache\)/);
  });
});
