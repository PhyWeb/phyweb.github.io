const CACHE_NAME = 'phyweb-v0.5.1';
const VIDEO_CACHE_NAME = 'phyweb-videos-v1';

// Ressources cœur pré-cachées à l'installation pour un fonctionnement hors-ligne complet.
// Liste générée automatiquement par `scripts/sync-sw-assets.js` (exécuté lors de `npm version` ou `npm run sync:sw`).
const CORE_ASSETS = [
  './',
  './activites/',
  './activites/index.html',
  './applets/chromatographie/',
  './applets/chromatographie/index.html',
  './applets/electricite/',
  './applets/electricite/catalog.js',
  './applets/electricite/export.js',
  './applets/electricite/geometry.js',
  './applets/electricite/index.html',
  './applets/electricite/main.js',
  './applets/electricite/modules/drawer.js',
  './applets/electricite/modules/exportModal.js',
  './applets/electricite/modules/inspector.js',
  './applets/electricite/modules/interactions.js',
  './applets/electricite/modules/io.js',
  './applets/electricite/modules/templatesModal.js',
  './applets/electricite/state.js',
  './applets/electricite/style.css',
  './applets/electricite/templates.js',
  './applets/electricite/typography.js',
  './applets/force/',
  './applets/force/data.js',
  './applets/force/game.js',
  './applets/force/index.html',
  './applets/force/style.css',
  './applets/optique/',
  './applets/optique/index.html',
  './applets/schemas/',
  './applets/schemas/catalog.js',
  './applets/schemas/export.js',
  './applets/schemas/index.html',
  './applets/schemas/main.js',
  './applets/schemas/modules/drawer.js',
  './applets/schemas/modules/exportModal.js',
  './applets/schemas/modules/inspector.js',
  './applets/schemas/modules/interactions.js',
  './applets/schemas/modules/io.js',
  './applets/schemas/modules/templatesModal.js',
  './applets/schemas/sgh.js',
  './applets/schemas/snapping.js',
  './applets/schemas/state.js',
  './applets/schemas/style.css',
  './applets/schemas/templates.js',
  './applets/spectres/',
  './applets/spectres/data.js',
  './applets/spectres/index.html',
  './applets/spectres/main.js',
  './applets/spectres/style.css',
  './applets/tableau/',
  './applets/tableau/assets/cartes.pdf',
  './applets/tableau/assets/portrait.jpg',
  './applets/tableau/assets/tableau_simplifie.pdf',
  './applets/tableau/assets/tableau.png',
  './applets/tableau/cartes.html',
  './applets/tableau/data.js',
  './applets/tableau/game.js',
  './applets/tableau/index.html',
  './applets/tableau/style.css',
  './applets/tableau/tableau_simplifie.html',
  './assets/favicons/audio.ico',
  './assets/favicons/grapher.ico',
  './assets/favicons/phyweb.ico',
  './assets/favicons/tracker.ico',
  './assets/icons/phyweb.png',
  './assets/notices/tracker/',
  './assets/notices/tracker/1.png',
  './assets/notices/tracker/2.png',
  './assets/notices/tracker/3.png',
  './assets/notices/tracker/4.png',
  './assets/notices/tracker/5.png',
  './assets/notices/tracker/6.png',
  './assets/notices/tracker/7.png',
  './assets/notices/tracker/8.png',
  './assets/notices/tracker/download2.png',
  './assets/notices/tracker/export.png',
  './assets/notices/tracker/fileformat.png',
  './assets/notices/tracker/index.html',
  './assets/notices/tracker/loupe.png',
  './assets/notices/tracker/mesures.png',
  './assets/notices/tracker/notice.css',
  './assets/notices/tracker/sauvegarder.png',
  './assets/notices/tracker/scale.png',
  './assets/notices/tracker/tablecontrols.png',
  './audio/',
  './audio/index.html',
  './audio/lib/audio.css',
  './audio/lib/highcharts_old/boost.js',
  './audio/lib/highcharts_old/highcharts-heatmap.js',
  './audio/lib/highcharts_old/highcharts.js',
  './audio/main.js',
  './audio/modules/audio.js',
  './audio/modules/fourier.js',
  './audio/modules/processor-node.js',
  './common/activityApplet.css',
  './common/assets/fonts/InterVariable-Italic.woff2',
  './common/assets/fonts/InterVariable.woff2',
  './common/assets/row.svg',
  './common/assets/table.svg',
  './common/bulma/bulma-checkbox.min.css',
  './common/bulma/bulma-slider.min.css',
  './common/bulma/bulma-switch.min.css',
  './common/bulma/bulma.min.css',
  './common/canvasApplet.css',
  './common/canvasUtils.js',
  './common/codemirror/codemirror.min.css',
  './common/codemirror/codemirror.min.js',
  './common/codemirror/overlay.min.js',
  './common/common.css',
  './common/common.js',
  './common/diagram/BaseDiagramStore.js',
  './common/diagram/drawerMetrics.js',
  './common/diagram/drawerShell.js',
  './common/diagram/editor.css',
  './common/diagram/editorBootstrap.js',
  './common/diagram/exportModal.js',
  './common/diagram/interactionsShell.js',
  './common/diagram/io.js',
  './common/diagram/templatesModal.js',
  './common/diagram/uiHelpers.js',
  './common/diagram/utils.js',
  './common/diagram/viewport.js',
  './common/fontawesome/css/all.min.css',
  './common/fontawesome/webfonts/fa-brands-400.woff2',
  './common/fontawesome/webfonts/fa-regular-400.woff2',
  './common/fontawesome/webfonts/fa-solid-900.woff2',
  './common/fontawesome/webfonts/fa-v4compatibility.woff2',
  './common/formatter.js',
  './common/handsontable/handsontable.full.min.js',
  './common/handsontable/handsontable.min.css',
  './common/handsontable/ht-theme-horizon.css',
  './common/Highcharts/highcharts.js',
  './common/Highcharts/modules/boost.js',
  './common/Highcharts/modules/exporting.js',
  './common/Highcharts/modules/offline-exporting.js',
  './common/licenses.json',
  './common/math.js/math.min.js',
  './common/modules/csv.js',
  './common/modules/ExchangeManager.js',
  './common/modules/rw3.js',
  './common/mp4box/mp4box.all.2.1.2.js',
  './common/noUIslider/nouislider.min.css',
  './common/noUIslider/nouislider.min.js',
  './common/noUIslider/nouislider.min.mjs',
  './common/papaparse/papaparse.esm.js',
  './common/web-demuxer/wasm-files/web-demuxer.wasm',
  './common/web-demuxer/web-demuxer.js',
  './grapher/',
  './grapher/index.html',
  './grapher/lib/grapher.css',
  './grapher/main.js',
  './grapher/modules/app.js',
  './grapher/modules/calculation.js',
  './grapher/modules/calculation/expressionPreprocessor.js',
  './grapher/modules/calculation/mathErrorTranslator.js',
  './grapher/modules/calculation/numericalAnalysis.js',
  './grapher/modules/data.js',
  './grapher/modules/export/printTemplates.js',
  './grapher/modules/exportManager.js',
  './grapher/modules/fitter.worker.js',
  './grapher/modules/grapher.js',
  './grapher/modules/grapher/annotationInteractionUI.js',
  './grapher/modules/grapher/annotationsRenderer.js',
  './grapher/modules/grapher/axisFormatting.js',
  './grapher/modules/grapher/highchartsSetup.js',
  './grapher/modules/grapher/toolsController.js',
  './grapher/modules/io/csvCodec.js',
  './grapher/modules/io/formulaUtils.js',
  './grapher/modules/io/pwCodec.js',
  './grapher/modules/io/rw3Codec.js',
  './grapher/modules/ioManager.js',
  './grapher/modules/models/customModel.js',
  './grapher/modules/models/model.js',
  './grapher/modules/models/modelDefinitions.js',
  './grapher/modules/models/modelInitialGuess.js',
  './grapher/modules/models/parseCellValue.js',
  './grapher/modules/settingsManager.js',
  './grapher/modules/spreadsheet.js',
  './grapher/modules/symbolValidator.js',
  './grapher/modules/ui.js',
  './grapher/modules/ui/calculationUI.js',
  './grapher/modules/ui/colorPicker.js',
  './grapher/modules/ui/curveModalsUI.js',
  './grapher/modules/ui/grapherControlsUI.js',
  './grapher/modules/ui/modelUI.js',
  './grapher/modules/ui/sessionUI.js',
  './home.css',
  './home.js',
  './index.html',
  './manifest.webmanifest',
  './tracker/',
  './tracker/assets/list.json',
  './tracker/index.html',
  './tracker/lib/cursors/downleft.svg',
  './tracker/lib/cursors/downright.svg',
  './tracker/lib/cursors/upleft.svg',
  './tracker/lib/cursors/upright.svg',
  './tracker/lib/tracker.css',
  './tracker/main.js',
  './tracker/modules/extractor.js',
  './tracker/modules/layoutResizer.js',
  './tracker/modules/measurement.js',
  './tracker/modules/player.js',
  './tracker/modules/videolist.js',
  './tracker/modules/videoValidator.js',
];

/**
 * Extrait récursivement toutes les URLs de vidéos et miniatures depuis tracker/assets/list.json.
 */
function collectVideoAssetUrls(node, urls = []) {
  if (!node || typeof node !== 'object') return urls;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoAssetUrls(item, urls);
    return urls;
  }
  if (typeof node.path === 'string' && node.path) {
    urls.push(`./tracker/assets/${node.path}`);
  }
  if (typeof node.thumb === 'string' && node.thumb) {
    urls.push(`./tracker/assets/${node.thumb}`);
  }
  if (Array.isArray(node.videos)) collectVideoAssetUrls(node.videos, urls);
  if (Array.isArray(node.elements)) collectVideoAssetUrls(node.elements, urls);
  return urls;
}

/**
 * Met en cache les vidéos de démo Tracker et leurs miniatures une par une dans un cache dédié
 * (conservé d'une version de PhyWeb à l'autre pour éviter de tout re-télécharger).
 */
async function cacheDemoVideos() {
  try {
    const listResponse = await fetch('./tracker/assets/list.json');
    if (!listResponse || !listResponse.ok) return;
    const listData = await listResponse.json();
    const assetUrls = [...new Set(collectVideoAssetUrls(listData))];

    const videoCache = await caches.open(VIDEO_CACHE_NAME);
    for (const url of assetUrls) {
      const existing = await videoCache.match(url);
      if (existing) continue;
      try {
        const res = await fetch(url);
        if (res && res.status === 200) {
          await videoCache.put(url, res);
        }
      } catch (_) {
        // Ignore silencieusement si hors-ligne ou erreur ponctuelle
      }
    }
  } catch (_) {
    // Hors-ligne ou list.json indisponible
  }
}

/**
 * Construit une réponse HTTP 206 Partial Content depuis un fichier vidéo complet en cache
 * (nécessaire pour la lecture <video> hors-ligne avec en-tête Range).
 */
async function buildRangeResponse(cachedResponse, rangeHeader) {
  const buffer = await cachedResponse.arrayBuffer();
  const total = buffer.byteLength;
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  if (!match) return cachedResponse;

  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  const chunk = buffer.slice(start, end + 1);
  const headers = new Headers(cachedResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(chunk.byteLength));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

const PRECACHE_CONCURRENCY = 8;

/**
 * Pré-cache les ressources cœur par lots afin d'éviter de saturer les connexions
 * simultanées (proxies d'établissement, GitHub Pages) lors de l'installation PWA.
 */
async function precacheCoreAssets(cache) {
  for (let i = 0; i < CORE_ASSETS.length; i += PRECACHE_CONCURRENCY) {
    const batch = CORE_ASSETS.slice(i, i + PRECACHE_CONCURRENCY);
    await Promise.allSettled(
      batch.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
      )
    );
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => precacheCoreAssets(cache))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('phyweb-') && key !== CACHE_NAME && key !== VIDEO_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
      .then(() => cacheDemoVideos())
  );
});

// Stratégie :
// - Vidéos/miniatures Tracker (/tracker/assets/) : Cache-First dans phyweb-videos-v1 + support Range (206).
// - Reste de l'app : Network-First (toujours à jour en ligne + mise à jour du cache, repli cache hors-ligne).
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isTrackerMedia = url.pathname.includes('/tracker/assets/') && !url.pathname.endsWith('.json');
  if (isTrackerMedia) {
    event.respondWith(
      (async () => {
        const videoCache = await caches.open(VIDEO_CACHE_NAME);
        const rangeHeader = request.headers.get('range');
        const cacheKey = new Request(url.href);
        const cached = await videoCache.match(cacheKey);

        if (cached) {
          return rangeHeader ? buildRangeResponse(cached, rangeHeader) : cached;
        }

        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            videoCache.put(cacheKey, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch (_) {
          return new Response('Vidéo indisponible hors-ligne.', { status: 503 });
        }
      })()
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        // Ne met en cache que les réponses complètes (évite les HTTP 206)
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache)).catch(() => {});
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;

        // Repli si l'URL demandée est /dossier, /dossier/ ou /dossier/index.html
        if (request.mode === 'navigate') {
          const cleanPath = url.pathname.replace(/\/index\.html$/i, '/');
          const withSlash = cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`;
          const fallback = await caches.match(cleanPath, { ignoreSearch: true })
            || await caches.match(withSlash, { ignoreSearch: true })
            || await caches.match('./', { ignoreSearch: true });
          if (fallback) return fallback;
        }

        return new Response('Hors-ligne : cette ressource n\'est pas encore en cache.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })
  );
});
