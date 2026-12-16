const fs = require('node:fs');
const path = require('node:path');
const { updateServiceWorkerAssets } = require('./sync-sw-assets.js');

const rootDir = path.resolve(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');
const manifestPath = path.join(rootDir, 'appxmanifest.xml');
const swPath = path.join(rootDir, 'sw.js');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
const match = String(pkg.version || '').match(/^(\d+)\.(\d+)\.(\d+)/);

if (!match) {
  console.error(`Version invalide dans package.json : "${pkg.version}"`);
  process.exit(1);
}

const semver = `${match[1]}.${match[2]}.${match[3]}`;
const appxVersion = `${semver}.0`;
const manifest = fs.readFileSync(manifestPath, 'utf-8');
const updatedManifest = manifest.replace(
  /(<Identity\b[^>]*\bVersion=")[^"]+(")/,
  `$1${appxVersion}$2`
);

if (updatedManifest === manifest) {
  console.log(`appxmanifest.xml est déjà à la version ${appxVersion}.`);
} else {
  fs.writeFileSync(manifestPath, updatedManifest, 'utf-8');
  console.log(`appxmanifest.xml mis à jour vers la version ${appxVersion}.`);
}

if (fs.existsSync(swPath)) {
  const swContent = fs.readFileSync(swPath, 'utf-8');
  const updatedSw = swContent.replace(
    /(const CACHE_NAME = 'phyweb-v)[^']+(')/,
    `$1${semver}$2`
  );
  if (updatedSw === swContent) {
    console.log(`sw.js est déjà à la version v${semver}.`);
  } else {
    fs.writeFileSync(swPath, updatedSw, 'utf-8');
    console.log(`sw.js mis à jour vers la version v${semver}.`);
  }

  const { changed, count } = updateServiceWorkerAssets(rootDir);
  if (changed) {
    console.log(`sw.js : CORE_ASSETS mis à jour (${count} ressources).`);
  } else {
    console.log(`sw.js : CORE_ASSETS est déjà à jour (${count} ressources).`);
  }
}
