const fs = require('node:fs');
const path = require('node:path');

const ROOT_FILES = [
  'index.html',
  'home.css',
  'home.js',
  'manifest.webmanifest',
  'assets/icons/phyweb.png',
];

const WEB_DIRECTORIES = [
  'activites',
  'applets',
  'assets/favicons',
  'assets/notices',
  'audio',
  'common',
  'grapher',
  'tracker',
];

const ALLOWED_EXTENSIONS = new Set([
  '.html',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.wasm',
  '.woff2',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.ico',
  '.pdf',
]);

// Exclusions : médias Tracker (gérés dans VIDEO_CACHE_NAME) et fichiers non servis au runtime
const EXCLUDED_PATH_PATTERNS = [
  /^tracker\/assets\/(?!list\.json$)/i,
  /^common\/assets\/fonts\/OFL\.txt$/i,
];

function toPosixRelative(rootDir, absPath) {
  return path.relative(rootDir, absPath).split(path.sep).join('/');
}

function isExcluded(relPosixPath) {
  return EXCLUDED_PATH_PATTERNS.some((pattern) => pattern.test(relPosixPath));
}

function walkWebDirectory(rootDir, dirPath, assets) {
  if (!fs.existsSync(dirPath)) return;

  const entries = fs.readdirSync(dirPath, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));

  let hasIndexHtml = false;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, entry.name);
    const relPosix = toPosixRelative(rootDir, fullPath);

    if (entry.isDirectory()) {
      walkWebDirectory(rootDir, fullPath, assets);
    } else if (entry.isFile()) {
      if (isExcluded(relPosix)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      if (entry.name.toLowerCase() === 'index.html') {
        hasIndexHtml = true;
      }
      assets.add(`./${relPosix}`);
    }
  }

  if (hasIndexHtml) {
    const dirRel = toPosixRelative(rootDir, dirPath);
    assets.add(dirRel ? `./${dirRel}/` : './');
  }
}

/**
 * Collecte de manière déterministe toutes les ressources web à pré-cacher dans sw.js
 * pour garantir un fonctionnement hors-ligne complet dès la première installation PWA.
 */
function collectCoreAssets(rootDir = path.resolve(__dirname, '..')) {
  const assets = new Set(['./']);

  for (const relFile of ROOT_FILES) {
    const absPath = path.join(rootDir, relFile);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      assets.add(`./${relFile}`);
    }
  }

  for (const relDir of WEB_DIRECTORIES) {
    walkWebDirectory(rootDir, path.join(rootDir, relDir), assets);
  }

  return Array.from(assets).sort((a, b) => {
    if (a === './') return -1;
    if (b === './') return 1;
    return a.localeCompare(b, 'en');
  });
}

function formatCoreAssetsBlock(assets) {
  const lines = assets.map((asset) => `  '${asset}',`);
  return `const CORE_ASSETS = [\n${lines.join('\n')}\n];`;
}

function updateServiceWorkerAssets(rootDir = path.resolve(__dirname, '..')) {
  const swPath = path.join(rootDir, 'sw.js');
  if (!fs.existsSync(swPath)) {
    throw new Error(`sw.js introuvable : ${swPath}`);
  }

  const assets = collectCoreAssets(rootDir);
  const swContent = fs.readFileSync(swPath, 'utf-8');
  const eol = swContent.includes('\r\n') ? '\r\n' : '\n';
  const replacement = formatCoreAssetsBlock(assets).replace(/\n/g, eol);

  const blockRegex = /const CORE_ASSETS\s*=\s*\[[\s\S]*?\];/;
  if (!blockRegex.test(swContent)) {
    throw new Error('Déclaration CORE_ASSETS introuvable dans sw.js');
  }

  const updatedSw = swContent.replace(blockRegex, replacement);
  const changed = updatedSw !== swContent;

  if (changed) {
    fs.writeFileSync(swPath, updatedSw, 'utf-8');
  }

  return { changed, count: assets.length, assets };
}

if (require.main === module) {
  const { changed, count } = updateServiceWorkerAssets();
  if (changed) {
    console.log(`sw.js mis à jour : ${count} ressources pré-cachées dans CORE_ASSETS.`);
  } else {
    console.log(`sw.js est déjà à jour (${count} ressources dans CORE_ASSETS).`);
  }
}

module.exports = {
  collectCoreAssets,
  formatCoreAssetsBlock,
  updateServiceWorkerAssets,
};
