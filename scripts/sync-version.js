const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');
const manifestPath = path.join(rootDir, 'appxmanifest.xml');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
const match = String(pkg.version || '').match(/^(\d+)\.(\d+)\.(\d+)/);

if (!match) {
  console.error(`Version invalide dans package.json : "${pkg.version}"`);
  process.exit(1);
}

const appxVersion = `${match[1]}.${match[2]}.${match[3]}.0`;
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
