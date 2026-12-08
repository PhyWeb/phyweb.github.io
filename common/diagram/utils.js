// Utilitaires partagés pour les éditeurs de schémas PhyWeb (export image/PDF, téléchargement, nommage, distribution)

export function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Transforme un titre de schéma en nom de fichier sûr (sans extension).
 */
export function sanitizeFilename(title, fallback = 'schema-phyweb') {
    const raw = String(title ?? '').trim();
    if (!raw) return fallback;
    const cleaned = raw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^[-.]+|[-.]+$/g, '');
    return cleaned || fallback;
}

/**
 * Ramène un angle dans l'intervalle ]-180, 180].
 */
export function normalizeAngle(deg) {
    let a = ((Number(deg) || 0) % 360 + 360) % 360;
    if (a > 180) a -= 360;
    if (Math.abs(a + 180) < 1e-6) a = 180;
    return Math.abs(a) < 1e-6 ? 0 : Math.round(a * 100) / 100;
}

/**
 * Transforme un point local (lx, ly) d'un élément (x, y, rotation, scale, flipX, flipY) vers la scène.
 */
export function localToWorld(item, lx, ly, { round = false } = {}) {
    const scale = item.scale ?? 1;
    const fx = item.flipX ? -1 : 1;
    const fy = item.flipY ? -1 : 1;
    const rad = ((item.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const sx = lx * scale * fx;
    const sy = ly * scale * fy;

    const wx = item.x + sx * cos - sy * sin;
    const wy = item.y + sx * sin + sy * cos;

    if (!round) return { x: wx, y: wy };
    const clean = (v) => {
        const out = Math.abs(v - Math.round(v)) < 1e-4 ? Math.round(v) : Math.round(v * 100) / 100;
        return Object.is(out, -0) ? 0 : out;
    };
    return { x: clean(wx), y: clean(wy) };
}

/**
 * Teste l'intersection de deux boîtes englobantes { minX, minY, maxX, maxY }.
 */
export function rectsIntersect(a, b) {
    return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/**
 * Calcule les décalages { dx, dy } pour aligner >= 2 boîtes englobantes selon `mode`
 * ('left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom').
 */
export function computeAlignmentDeltas(entries, mode) {
    const result = new Map();
    if (!Array.isArray(entries) || entries.length < 2) return result;

    const minX = Math.min(...entries.map(e => e.b.minX));
    const maxX = Math.max(...entries.map(e => e.b.maxX));
    const minY = Math.min(...entries.map(e => e.b.minY));
    const maxY = Math.max(...entries.map(e => e.b.maxY));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    for (const { id, b } of entries) {
        let dx = 0;
        let dy = 0;
        if (mode === 'left') dx = minX - b.minX;
        else if (mode === 'centerX') dx = midX - (b.minX + b.maxX) / 2;
        else if (mode === 'right') dx = maxX - b.maxX;
        else if (mode === 'top') dy = minY - b.minY;
        else if (mode === 'centerY') dy = midY - (b.minY + b.maxY) / 2;
        else if (mode === 'bottom') dy = maxY - b.maxY;
        result.set(id, { dx, dy });
    }
    return result;
}

/**
 * Calcule les décalages (dx ou dy) pour distribuer régulièrement >= 3 boîtes englobantes
 * entre les deux éléments extrêmes sur l'axe horizontal ('horizontal') ou vertical ('vertical').
 */
export function computeDistributionDeltas(entries, axis = 'horizontal') {
    const result = new Map();
    if (!Array.isArray(entries) || entries.length < 3) return result;

    const isHoriz = axis === 'horizontal';
    const sorted = [...entries].sort((a, b) => {
        const ca = isHoriz ? (a.b.minX + a.b.maxX) / 2 : (a.b.minY + a.b.maxY) / 2;
        const cb = isHoriz ? (b.b.minX + b.b.maxX) / 2 : (b.b.minY + b.b.maxY) / 2;
        return ca - cb;
    });

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalSpan = isHoriz ? (last.b.maxX - first.b.minX) : (last.b.maxY - first.b.minY);
    const sumSizes = sorted.reduce(
        (acc, e) => acc + (isHoriz ? (e.b.maxX - e.b.minX) : (e.b.maxY - e.b.minY)),
        0
    );
    const gap = (totalSpan - sumSizes) / (sorted.length - 1);

    let cursor = (isHoriz ? first.b.maxX : first.b.maxY) + gap;
    for (let i = 1; i < sorted.length - 1; i++) {
        const cur = sorted[i];
        const size = isHoriz ? (cur.b.maxX - cur.b.minX) : (cur.b.maxY - cur.b.minY);
        if (isHoriz) {
            result.set(cur.id, { dx: cursor - cur.b.minX, dy: 0 });
        } else {
            result.set(cur.id, { dx: 0, dy: cursor - cur.b.minY });
        }
        cursor += size + gap;
    }
    return result;
}

/**
 * Rasterise une chaîne SVG autonome en image PNG ou JPEG HD (Blob).
 */
export function renderSVGToImageBlob(svgStr, bounds, options = {}) {
    const {
        format = 'image/png',
        scale = 3,
        transparent = false,
        quality = 0.94
    } = options;
    const isJpeg = format === 'image/jpeg';
    const useTransparent = !isJpeg && Boolean(transparent);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(bounds.width * scale));
                canvas.height = Math.max(1, Math.round(bounds.height * scale));
                const ctx = canvas.getContext('2d');
                if (!useTransparent) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                ctx.scale(scale, scale);
                ctx.drawImage(img, 0, 0, bounds.width, bounds.height);
                URL.revokeObjectURL(url);
                canvas.toBlob(blob => {
                    if (blob) resolve(blob);
                    else reject(new Error("Échec de la génération de l'image."));
                }, isJpeg ? 'image/jpeg' : 'image/png', isJpeg ? quality : undefined);
            } catch (err) {
                URL.revokeObjectURL(url);
                reject(err);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("Impossible de charger le SVG pour l'export image."));
        };
        img.src = url;
    });
}

/**
 * Génère une page HTML autonome prête pour l'aperçu et l'impression / export PDF A4.
 */
export function buildPrintDocumentHTMLFromSVG(svg, options = {}) {
    const {
        title = '',
        defaultTitle = 'Schéma PhyWeb',
        margin = '1.5cm',
        orientation = 'portrait'
    } = options;
    const isLandscape = orientation === 'landscape';
    const pageW = isLandscape ? '297mm' : '210mm';
    const pageH = isLandscape ? '210mm' : '297mm';
    const safeTitle = escHtml(String(title || '').trim());

    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle || escHtml(defaultTitle)}</title>
  <style>
    @page {
      size: A4 ${isLandscape ? 'landscape' : 'portrait'};
      margin: ${escHtml(margin)};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .page-sheet {
      width: ${pageW};
      min-height: ${pageH};
      margin: 18px auto;
      padding: ${escHtml(margin)};
      background: #ffffff;
      box-shadow: 0 8px 28px rgba(15, 23, 42, 0.16);
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    #preview-title {
      width: 100%;
      margin: 0 0 14px 0;
      padding-bottom: 8px;
      border-bottom: 1.5px solid #e2e8f0;
      text-align: center;
      font-size: 20px;
      font-weight: 700;
      color: #0f172a;
      display: ${safeTitle ? 'block' : 'none'};
    }
    .schema-wrap {
      width: 100%;
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .schema-wrap svg {
      max-width: 100%;
      max-height: calc(${pageH} - 2 * ${escHtml(margin)} - 60px);
      width: auto;
      height: auto;
      display: block;
    }
    @media print {
      html, body { background: #ffffff; }
      .page-sheet {
        width: auto;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
      .schema-wrap svg {
        max-height: 92vh;
      }
    }
  </style>
</head>
<body>
  <div class="page-sheet">
    <h1 id="preview-title">${safeTitle}</h1>
    <div class="schema-wrap">${svg}</div>
  </div>
</body>
</html>`;
}

/**
 * Génère une page HTML d'aperçu centré pour l'export image (PNG / JPEG / SVG).
 */
export function buildImagePreviewHTMLFromSVG(svg, { transparent = false } = {}) {
    const bgCss = transparent
        ? 'background-color: #ffffff; background-image: linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0;'
        : 'background: #ffffff;';

    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 16px;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f1f5f9;
    }
    .frame {
      max-width: 100%;
      max-height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
      overflow: hidden;
      ${bgCss}
    }
    .frame svg {
      max-width: calc(100vw - 40px);
      max-height: calc(100vh - 40px);
      width: auto;
      height: auto;
      display: block;
    }
  </style>
</head>
<body>
  <div class="frame">${svg}</div>
</body>
</html>`;
}

/**
 * Fabrique les 4 fonctions d'export standards (image Blob, PNG Blob, aperçu image HTML, document A4 impression/PDF)
 * à partir des fonctions spécifiques d'un éditeur (`buildStandaloneSVG`, `computeSceneBounds`).
 */
export function createSceneExportHelpers({
    buildStandaloneSVG,
    computeSceneBounds,
    defaultDocTitle = 'Schéma PhyWeb',
    defaultPadding = 32
}) {
    function renderSceneToImageBlob(scene, options = {}) {
        const format = options.format || 'image/png';
        const scale = Number(options.scale) || 3;
        const transparent = format === 'image/jpeg' ? false : Boolean(options.transparent);
        const padding = options.padding ?? defaultPadding;
        const quality = options.quality ?? 0.94;
        const blankLabels = Boolean(options.blankLabels);

        const bounds = computeSceneBounds(scene, padding, { blankLabels });
        const svgStr = buildStandaloneSVG(scene, { transparent, padding, blankLabels });
        return renderSVGToImageBlob(svgStr, bounds, { format, scale, transparent, quality });
    }

    function renderSceneToPNGBlob(scene, options = {}) {
        return renderSceneToImageBlob(scene, { ...options, format: 'image/png' });
    }

    function buildImagePreviewHTML(scene, options = {}) {
        const transparent = Boolean(options.transparent);
        const padding = options.padding ?? defaultPadding;
        const blankLabels = Boolean(options.blankLabels);
        const svg = buildStandaloneSVG(scene, { transparent, padding, blankLabels });
        return buildImagePreviewHTMLFromSVG(svg, { transparent });
    }

    function buildPrintDocumentHTML(scene, options = {}) {
        const title = String(options.title || '').trim();
        const orientation = options.orientation === 'landscape' ? 'landscape' : 'portrait';
        const margin = options.margin || '1.5cm';
        const padding = options.padding ?? 24;
        const blankLabels = Boolean(options.blankLabels);
        const svg = buildStandaloneSVG(scene, { transparent: false, padding, blankLabels });
        return buildPrintDocumentHTMLFromSVG(svg, {
            title,
            defaultTitle: defaultDocTitle,
            margin,
            orientation
        });
    }

    return {
        renderSceneToImageBlob,
        renderSceneToPNGBlob,
        buildImagePreviewHTML,
        buildPrintDocumentHTML
    };
}
