const CACHE_NAME = 'phyweb-v0.5.0';
const VIDEO_CACHE_NAME = 'phyweb-videos-v1';

// Ressources cœur pré-cachées à l'installation pour un fonctionnement hors-ligne immédiat
const CORE_ASSETS = [
  './',
  './index.html',
  './activites/',
  './home.css',
  './home.js',
  './manifest.webmanifest',
  './assets/icons/phyweb.png',
  './common/common.css',
  './common/common.js',
  './common/modules/csv.js',
  './common/modules/rw3.js',
  './common/papaparse/papaparse.esm.js',
  './common/canvasApplet.css',
  './common/canvasUtils.js',
  './common/formatter.js',
  './common/licenses.json',
  './common/bulma/bulma.min.css',
  './common/bulma/bulma-switch.min.css',
  './common/bulma/bulma-checkbox.min.css',
  './common/bulma/bulma-slider.min.css',
  './common/fontawesome/css/all.min.css',
  './common/fontawesome/webfonts/fa-solid-900.woff2',
  './common/assets/fonts/InterVariable.woff2',
  './common/assets/fonts/InterVariable-Italic.woff2',
  './common/Highcharts/highcharts.js',
  './common/Highcharts/modules/boost.js',
  './common/Highcharts/modules/exporting.js',
  './common/Highcharts/modules/offline-exporting.js',
  './common/handsontable/handsontable.full.min.js',
  './common/handsontable/handsontable.min.css',
  './common/handsontable/ht-theme-horizon.css',
  './common/codemirror/codemirror.min.css',
  './common/codemirror/codemirror.min.js',
  './common/codemirror/overlay.min.js',
  './common/math.js/math.min.js',
  './common/noUIslider/nouislider.min.css',
  './common/noUIslider/nouislider.min.js',
  './common/web-demuxer/web-demuxer.js',
  './common/web-demuxer/wasm-files/web-demuxer.wasm',
  './tracker/assets/list.json',
  './grapher/',
  './tracker/',
  './audio/',
  './applets/chromatographie/',
  './applets/electricite/',
  './applets/force/',
  './applets/optique/',
  './applets/schemas/',
  './applets/spectres/',
  './applets/tableau/'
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      );
    })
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

        // Repli si l'URL demandée est /dossier/index.html ou /dossier/
        if (request.mode === 'navigate') {
          const cleanPath = url.pathname.replace(/\/index\.html$/i, '/');
          const fallback = await caches.match(cleanPath, { ignoreSearch: true })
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
