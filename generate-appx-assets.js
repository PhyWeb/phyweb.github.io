const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const svgInputFile = './assets/icons/phyweb2.svg';
const mainPngFile = './assets/icons/phyweb.png';
const faviconIcoFile = './assets/favicons/phyweb.ico';
const appxOutputDir = './assets/appx';

const SVG_DENSITY = 600;
const MAIN_PNG_SIZE = 512;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const TARGET_SIZES = [16, 24, 32, 48, 256];

const appxSizes = [
  // --- 1. Les bases obligatoires de l'AppX ---
  { name: 'StoreLogo.png', width: 50, height: 50 },
  { name: 'Square71x71Logo.png', width: 71, height: 71 },
  { name: 'Square150x150Logo.png', width: 150, height: 150 },
  { name: 'Wide310x150Logo.png', width: 310, height: 150 },
  { name: 'Square310x310Logo.png', width: 310, height: 310 },
  { name: 'SplashScreen.png', width: 620, height: 300 },
  { name: 'BadgeLogo.png', width: 24, height: 24 },
  { name: 'Square44x44Logo.png', width: 44, height: 44 },

  // --- 2. Variantes targetsize (standard, unplated et lightunplated) ---
  ...TARGET_SIZES.flatMap(size => [
    { name: `Square44x44Logo.targetsize-${size}.png`, width: size, height: size },
    { name: `Square44x44Logo.targetsize-${size}_altform-unplated.png`, width: size, height: size },
    { name: `Square44x44Logo.targetsize-${size}_altform-lightunplated.png`, width: size, height: size }
  ])
];

function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const count = entries.length;
  const header = Buffer.alloc(headerSize + dirEntrySize * count);

  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  entries.forEach(({ size, buffer }, index) => {
    const pos = headerSize + index * dirEntrySize;
    header.writeUInt8(size >= 256 ? 0 : size, pos);
    header.writeUInt8(size >= 256 ? 0 : size, pos + 1);
    header.writeUInt8(0, pos + 2); // Color palette
    header.writeUInt8(0, pos + 3); // Reserved
    header.writeUInt16LE(1, pos + 4); // Color planes
    header.writeUInt16LE(32, pos + 6); // Bits per pixel
    header.writeUInt32LE(buffer.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += buffer.length;
  });

  return Buffer.concat([header, ...entries.map(e => e.buffer)]);
}

function renderSvg(width, height) {
  return sharp(svgInputFile, { density: SVG_DENSITY })
    .resize({
      width,
      height,
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png();
}

async function main() {
  for (const dir of [path.dirname(mainPngFile), path.dirname(faviconIcoFile), appxOutputDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  console.log(`Génération des icônes depuis ${svgInputFile}...`);

  // 1. Icône principale PNG
  await renderSvg(MAIN_PNG_SIZE, MAIN_PNG_SIZE).toFile(mainPngFile);
  console.log(`✅ Généré : ${mainPngFile} (${MAIN_PNG_SIZE}x${MAIN_PNG_SIZE})`);

  // 2. Favicon multi-résolutions ICO
  const icoEntries = await Promise.all(
    ICO_SIZES.map(async size => ({
      size,
      buffer: await renderSvg(size, size).toBuffer()
    }))
  );
  fs.writeFileSync(faviconIcoFile, buildIcoBuffer(icoEntries));
  console.log(`✅ Généré : ${faviconIcoFile} (${ICO_SIZES.join(', ')} px)`);

  // 3. Tous les assets AppX (23 fichiers)
  await Promise.all(
    appxSizes.map(async size => {
      await renderSvg(size.width, size.height).toFile(path.join(appxOutputDir, size.name));
      console.log(`✅ Généré : ${path.join(appxOutputDir, size.name)} (${size.width}x${size.height})`);
    })
  );

  console.log('Fin de la génération de toutes les icônes.');
}

main().catch(err => {
  console.error('❌ Erreur lors de la génération des icônes :', err);
  process.exit(1);
});
